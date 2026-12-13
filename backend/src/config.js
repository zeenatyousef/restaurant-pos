import 'dotenv/config';
import path from 'node:path';

function parseBoundedInt(raw, fallback, min, max, envName) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  const n = Number(String(raw).trim());
  if (!Number.isInteger(n) || n < min || n > max) {
    const fallbackLabel = fallback === null ? 'unset' : fallback;
    console.warn(`[config] Invalid ${envName}="${raw}" (expected integer ${min}..${max}); using default ${fallbackLabel}`);
    return fallback;
  }
  return n;
}

function parseCutMode(raw, fallback = 'partial') {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'partial' || normalized === 'full' || normalized === 'none') {
    return normalized;
  }
  console.warn(`[config] Invalid CUT_MODE="${raw}" (expected "partial", "full", or "none"); using default "${fallback}"`);
  return fallback;
}

export function buildConfig(env = process.env) {
  return {
    port: Number(env.PORT || 4000),
    nodeEnv: env.NODE_ENV || 'development',
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET || 'dev-secret-change-me',
    printMode: env.PRINT_MODE || 'file',
    cashierPrintMode: env.CASHIER_PRINT_MODE || '',
    kitchenPrintMode: env.KITCHEN_PRINT_MODE || '',
    cashierPrinter: String(env.CASHIER_PRINTER || '').trim(),
    kitchenPrinter: String(env.KITCHEN_PRINTER || '').trim(),
    kitchenPrinterIp: env.KITCHEN_PRINTER_IP || '',
    kitchenPrinterPort: Number(env.KITCHEN_PRINTER_PORT || 9100),
    openDrawer: env.OPEN_DRAWER === 'true',
    drawerPin: parseBoundedInt(env.DRAWER_PIN, 0, 0, 1, 'DRAWER_PIN'),
    drawerPulseOn: parseBoundedInt(env.DRAWER_PULSE_ON, 25, 0, 255, 'DRAWER_PULSE_ON'),
    drawerPulseOff: parseBoundedInt(env.DRAWER_PULSE_OFF, 250, 0, 255, 'DRAWER_PULSE_OFF'),
    cutMode: parseCutMode(env.CUT_MODE, 'partial'),
    cutFeedLines: parseBoundedInt(env.CUT_FEED_LINES, 0, 0, 10, 'CUT_FEED_LINES'),
    printWidthDots: parseBoundedInt(env.PRINT_WIDTH_DOTS, null, 200, 832, 'PRINT_WIDTH_DOTS'),
    slipWidth: parseBoundedInt(env.SLIP_WIDTH, 42, 24, 64, 'SLIP_WIDTH'),
    printerStatusCheck: env.PRINTER_STATUS_CHECK === 'true',
    allowSignup: env.ALLOW_SIGNUP === 'true',
    pgBin: env.PG_BIN || 'C:\\Program Files\\PostgreSQL\\18\\bin',
    backupDir: env.BACKUP_DIR || path.join(process.env.APPDATA || env.HOME || '.', 'restaurant-pos-backups'),
    backupHour: Number(env.BACKUP_HOUR ?? 3),
  };
}

export const config = buildConfig(process.env);
