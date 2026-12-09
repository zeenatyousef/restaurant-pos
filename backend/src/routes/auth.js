import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { verifyAdminPin } from '../utils/adminPin.js';
import { defaultLoginRateLimiter } from '../utils/loginRateLimiter.js';
import {
  handleRouteError,
  HttpError,
  validatePasswordForRole,
  writeAuditLog,
} from '../utils/helpers.js';

export function createAuthRouter({
  cfg = config,
  queryFn = query,
  withTransactionFn = withTransaction,
  requireAuthMw = requireAuth,
  verifyAdminPinFn = verifyAdminPin,
  writeAuditLogFn = writeAuditLog,
  rateLimiter = defaultLoginRateLimiter,
} = {}) {
  const router = Router();

  function signAuthToken(user) {
    return jwt.sign(
      { id: user.id, role: user.role, token_version: user.token_version },
      cfg.jwtSecret,
      { expiresIn: '12h' }
    );
  }

router.post('/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const cleanUsername = username.trim();
    const limitStatus = rateLimiter.check(clientIp, cleanUsername, cfg);
    if (limitStatus.blocked) {
      res.setHeader('Retry-After', String(limitStatus.retryAfterSec));
      return res.status(429).json({
        error: 'Too many failed login attempts. Please try again in 5 minutes.',
      });
    }

    const { rows } = await queryFn(
      `SELECT id, name, username, password_hash, role, is_active, token_version
       FROM users
       WHERE lower(username) = lower($1)`,
      [cleanUsername]
    );

    const user = rows[0];
    if (!user) {
      rateLimiter.recordFailure(clientIp, cleanUsername, cfg);
      return res.status(401).json({ error: 'Wrong username or password' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      rateLimiter.recordFailure(clientIp, cleanUsername, cfg);
      return res.status(401).json({ error: 'Wrong username or password' });
    }

    if (!user.is_active) {
      return res.status(403).json({ error: 'Account disabled' });
    }

    rateLimiter.reset(clientIp, cleanUsername);
    const token = signAuthToken(user);

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('POST /auth/login failed:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/auth/me', requireAuthMw, async (req, res) => {
  return res.json({
    id: req.user.id,
    name: req.user.name,
    username: req.user.username,
    role: req.user.role,
  });
});

router.post('/auth/change-password', requireAuthMw, async (req, res) => {
  try {
    const { old_password, new_password } = req.body || {};
    if (typeof old_password !== 'string' || !old_password) {
      throw new HttpError(400, 'old_password is required');
    }
    if (typeof new_password !== 'string' || !new_password) {
      throw new HttpError(400, 'new_password is required');
    }

    const { rows } = await queryFn(
      'SELECT id, password_hash, role FROM users WHERE id = $1',
      [req.user.id]
    );
    const user = rows[0];
    if (!user) {
      throw new HttpError(401, 'Account disabled');
    }

    const validOld = await bcrypt.compare(old_password, user.password_hash);
    if (!validOld) {
      throw new HttpError(400, 'Old password is incorrect');
    }

    validatePasswordForRole(new_password, user.role, 'New password');
    if (new_password === old_password) {
      throw new HttpError(400, 'New password must be different from old password');
    }

    const passwordHash = await bcrypt.hash(new_password, 10);

    const updated = await withTransactionFn(async (client) => {
      const { rows: updatedRows } = await client.query(
        `UPDATE users
         SET password_hash = $1,
             token_version = token_version + 1
         WHERE id = $2
         RETURNING id, role, token_version`,
        [passwordHash, req.user.id]
      );

      await writeAuditLogFn(client, {
        userId: req.user.id,
        action: 'user.change_password',
        entity: 'users',
        entityId: req.user.id,
        details: { token_version: updatedRows[0].token_version },
      });

      return updatedRows[0];
    });

    const token = signAuthToken(updated);
    return res.json({ ok: true, token });
  } catch (err) {
    return handleRouteError(res, err, 'POST /auth/change-password');
  }
});

router.post('/auth/verify-pin', requireAuthMw, async (req, res) => {
  try {
    const { pin } = req.body || {};
    if (pin === undefined || pin === null || String(pin).trim() === '') {
      throw new HttpError(400, 'PIN is required');
    }

    await verifyAdminPinFn(req.user.id, pin);
    return res.json({ ok: true });
  } catch (err) {
    return handleRouteError(res, err, 'POST /auth/verify-pin');
  }
});


router.post('/auth/signup', async (req, res) => {
  try {
    if (!cfg.allowSignup) {
      return res.status(403).json({ error: 'Signup is disabled' });
    }

    const { username, password, name } = req.body || {};
    if (typeof username !== 'string' || !username.trim() ||
        typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const cleanUsername = username.trim();
    const { rows: existing } = await queryFn(
      'SELECT id FROM users WHERE lower(username) = lower($1)',
      [cleanUsername]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Username already taken' });
    }

    validatePasswordForRole(password, 'cashier', 'password');
    const passwordHash = await bcrypt.hash(password, 10);

    const { rows } = await queryFn(
      `INSERT INTO users (name, username, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'cashier', FALSE)
       RETURNING id, name, username, role, is_active`,
      [typeof name === 'string' && name.trim() ? name.trim() : cleanUsername, cleanUsername, passwordHash]
    );

    return res.status(201).json({
      ok: true,
      user: rows[0],
      message: 'Account created. An admin must activate it before login.',
    });
  } catch (err) {
    return handleRouteError(res, err, 'POST /auth/signup');
  }
});

  return router;
}

export default createAuthRouter();
