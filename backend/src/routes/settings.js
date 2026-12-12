import { Router } from 'express';
import { withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getSettings,
  handleRouteError,
  HttpError,
  parseNonNegativeNumber,
  roundMoney,
  toNumber,
  writeAuditLog,
} from '../utils/helpers.js';

const router = Router();

const STRING_KEYS = new Set([
  'restaurant_name',
  'address',
  'phone',
  'receipt_footer',
  'cashier_printer',
  'kitchen_printer_ip',
]);

const PERCENT_KEYS = new Set(['tax_percent', 'service_charge_percent']);
const NUMBER_KEYS = new Set(['delivery_charge']);
const BOOLEAN_KEYS = new Set(['allow_credit', 'auto_print']);

function sanitizeSettings(settings) {
  const result = { ...settings };
  delete result.admin_pin_hash;
  result.allow_credit = result.allow_credit === 'true';
  result.auto_print = result.auto_print !== 'false';
  return result;
}

function parsePublicRate(value) {
  const num = toNumber(value);
  if (num === null || !Number.isFinite(num) || num < 0) return 0;
  return num;
}

router.get('/settings/public', requireAuth, async (req, res) => {
  try {
    const settings = await getSettings();
    return res.json({
      allow_credit: settings.allow_credit === 'true',
      tax_percent: parsePublicRate(settings.tax_percent),
      service_charge_percent: parsePublicRate(settings.service_charge_percent),
      delivery_charge: parsePublicRate(settings.delivery_charge),
      auto_print: settings.auto_print !== 'false',
    });
  } catch (err) {
    return handleRouteError(res, err, 'GET /settings/public');
  }
});

router.get('/settings', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const settings = await getSettings();
    return res.json(sanitizeSettings(settings));
  } catch (err) {
    return handleRouteError(res, err, 'GET /settings');
  }
});

router.put('/settings', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new HttpError(400, 'Request body must be a JSON object');
    }

    const entries = Object.entries(body);
    if (entries.length === 0) {
      throw new HttpError(400, 'At least one setting key is required');
    }

    const validated = {};
    for (const [key, rawValue] of entries) {
      if (STRING_KEYS.has(key)) {
        if (typeof rawValue !== 'string') {
          throw new HttpError(400, `${key} must be a string`);
        }
        validated[key] = rawValue.trim();
      } else if (PERCENT_KEYS.has(key)) {
        const num = parseNonNegativeNumber(rawValue, key);
        if (num > 100) {
          throw new HttpError(400, `${key} cannot exceed 100`);
        }
        validated[key] = String(roundMoney(num));
      } else if (NUMBER_KEYS.has(key)) {
        const num = parseNonNegativeNumber(rawValue, key);
        validated[key] = String(roundMoney(num));
      } else if (BOOLEAN_KEYS.has(key)) {
        if (typeof rawValue !== 'boolean') {
          throw new HttpError(400, `${key} must be a boolean`);
        }
        validated[key] = rawValue ? 'true' : 'false';
      } else {
        throw new HttpError(400, `Unknown setting: ${key}`);
      }
    }

    const updated = await withTransaction(async (client) => {
      const beforeAll = sanitizeSettings(await getSettings(client));
      const oldSubset = {};

      for (const [key, value] of Object.entries(validated)) {
        oldSubset[key] = beforeAll[key] ?? null;
        await client.query(
          `INSERT INTO settings (key, value)
           VALUES ($1, $2)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [key, value]
        );
      }

      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'settings.update',
        entity: 'settings',
        details: { old: oldSubset, new: validated },
      });

      return sanitizeSettings(await getSettings(client));
    });

    return res.json(updated);
  } catch (err) {
    return handleRouteError(res, err, 'PUT /settings');
  }
});

export default router;
