import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import express from 'express';
import { createAuthRouter } from '../src/routes/auth.js';
import { createLoginRateLimiter } from '../src/utils/loginRateLimiter.js';

async function startLoginServer({ nodeEnv = 'production', rateLimiter, nowState }) {
  const passwordHash = await bcrypt.hash('CorrectPass123', 4);
  const users = new Map([
    ['cashier1', { id: 2, name: 'Cashier', username: 'cashier1', password_hash: passwordHash, role: 'cashier', is_active: true, token_version: 1 }],
    ['cashier2', { id: 3, name: 'Cashier 2', username: 'cashier2', password_hash: passwordHash, role: 'cashier', is_active: true, token_version: 1 }],
  ]);

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createAuthRouter({
      cfg: { nodeEnv, allowSignup: false, jwtSecret: 'test-secret-012345678901234567890123456' },
      rateLimiter: rateLimiter ?? createLoginRateLimiter({ nowFn: () => nowState.now }),
      queryFn: async (_sql, params) => {
        const u = users.get(String(params[0]).toLowerCase());
        return { rows: u ? [u] : [] };
      },
    })
  );

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((r) => server.close(r)),
  };
}

async function login(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return { status: res.status, headers: res.headers, body: await res.json() };
}

test('POST /api/auth/login locks after 10 failed attempts for 5 minutes, resets on success, and is disabled under NODE_ENV=test', async () => {
  const nowState = { now: 1_000_000 };
  const srv = await startLoginServer({ nodeEnv: 'production', nowState });

  try {
    // 9 failures followed by a successful login resets counter
    for (let i = 0; i < 9; i += 1) {
      const fail = await login(srv.baseUrl, 'cashier1', 'wrong');
      assert.equal(fail.status, 401);
    }
    const ok = await login(srv.baseUrl, 'cashier1', 'CorrectPass123');
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);

    // 10 failed attempts lock the (ip, username) pair for 5 minutes -> 429 even with correct password
    for (let i = 0; i < 10; i += 1) {
      const fail = await login(srv.baseUrl, 'cashier1', 'wrong');
      assert.equal(fail.status, 401);
    }
    const locked = await login(srv.baseUrl, 'cashier1', 'CorrectPass123');
    assert.equal(locked.status, 429);
    assert.match(locked.body.error, /5 minutes/i);
    assert.ok(Number(locked.headers.get('retry-after')) > 0);

    // Different username from same IP is NOT locked
    const otherUser = await login(srv.baseUrl, 'cashier2', 'CorrectPass123');
    assert.equal(otherUser.status, 200);

    // Still locked at 4m 59s; unlocked after 5m
    nowState.now += 4 * 60 * 1000 + 59 * 1000;
    const stillLocked = await login(srv.baseUrl, 'cashier1', 'CorrectPass123');
    assert.equal(stillLocked.status, 429);

    nowState.now += 2000;
    const unlocked = await login(srv.baseUrl, 'cashier1', 'CorrectPass123');
    assert.equal(unlocked.status, 200);
  } finally {
    await srv.close();
  }

  // Disabled under NODE_ENV=test
  const testSrv = await startLoginServer({ nodeEnv: 'test', nowState });
  try {
    for (let i = 0; i < 12; i += 1) {
      const fail = await login(testSrv.baseUrl, 'cashier1', 'wrong');
      assert.equal(fail.status, 401);
    }
  } finally {
    await testSrv.close();
  }
});
