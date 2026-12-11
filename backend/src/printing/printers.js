import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { getSettings } from '../utils/helpers.js';
import { buildEscPosBuffer } from './escpos.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW_PRINT_SCRIPT = path.join(__dirname, 'rawPrint.ps1');
const DEFAULT_PRINTER_PLACEHOLDER = 'CASHIER_PRINTER_WINDOWS_NAME';

const NETWORK_TIMEOUT_MS = 5000;
const WINDOWS_TIMEOUT_MS = 15000;

export function resolvePrintMode(printer) {
  if (printer === 'cashier') return config.cashierPrintMode || config.printMode;
  if (printer === 'kitchen') return config.kitchenPrintMode || config.printMode;
  return config.printMode;
}

async function resolveSettings(providedSettings) {
  if (providedSettings) return providedSettings;
  try {
    return await getSettings();
  } catch {
    return {};
  }
}

export function resolveCashierPrinterName(settings, cfg = config) {
  const fromSettings = settings?.cashier_printer?.trim();
  if (fromSettings && (fromSettings !== DEFAULT_PRINTER_PLACEHOLDER || !cfg.cashierPrinter)) {
    return fromSettings;
  }
  return cfg.cashierPrinter;
}

export function resolveKitchenPrinterName(settings, cfg = config) {
  const fromSettings = settings?.kitchen_printer_name?.trim() || settings?.kitchen_printer?.trim();
  if (fromSettings) {
    return fromSettings;
  }
  const fromEnv = cfg.kitchenPrinter?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  warnKitchenFallbackOnce();
  return resolveCashierPrinterName(settings, cfg);
}

let warnedKitchenFallback = false;
function warnKitchenFallbackOnce() {
  if (warnedKitchenFallback) return;
  warnedKitchenFallback = true;
  console.warn(
    '[printing] No kitchen printer configured (settings.kitchen_printer_name / KITCHEN_PRINTER); falling back to cashier printer'
  );
}

export function evaluatePrinterStatus(printerInfo, enabled = config.printerStatusCheck) {
  if (!enabled || !printerInfo) {
    return { ok: true, reason: null };
  }
  const workOffline = printerInfo.workOffline === true;
  const statusText = String(printerInfo.printerStatus ?? '').trim();
  const isOfflineStatus = /\bOffline\b/i.test(statusText);
  if (workOffline || isOfflineStatus) {
    return {
      ok: false,
      reason: `Printer is offline (WorkOffline=${workOffline}, PrinterStatus=${statusText || 'unknown'})`,
    };
  }
  return { ok: true, reason: null };
}

export function resolveWindowsPrinterName(printer, settings, cfg = config) {
  return printer === 'kitchen'
    ? resolveKitchenPrinterName(settings, cfg)
    : resolveCashierPrinterName(settings, cfg);
}

export function shouldOpenDrawer(printer, cfg = config) {
  return printer === 'cashier' && Boolean(cfg.openDrawer);
}

function resolveKitchenPrinterIp(settings) {
  const fromSettings = settings?.kitchen_printer_ip?.trim();
  return fromSettings || config.kitchenPrinterIp;
}

/**
 * Sends one slip to a printer.
 * @param {'cashier'|'kitchen'} printer
 * @param {string[]} lines  slip text, max 42 characters per line (80mm paper)
 * @param {Record<string, string>|null} settings  optional settings map
 * Throws on failure, so the print worker can mark the job 'failed' and retry.
 */
export async function printSlip(printer, lines, settings = null, meta = {}) {
  const mode = resolvePrintMode(printer);
  const resolvedSettings = await resolveSettings(settings);

  switch (mode) {
    case 'file':
      return printToFile(printer, lines, meta.jobId);
    case 'windows': {
      const printerName = resolveWindowsPrinterName(printer, resolvedSettings);
      const buffer = buildEscPosBuffer(lines, {
        openDrawer: shouldOpenDrawer(printer),
        drawerPin: config.drawerPin,
        drawerPulseOn: config.drawerPulseOn,
        drawerPulseOff: config.drawerPulseOff,
        cutMode: config.cutMode,
        cutFeedLines: config.cutFeedLines,
        printWidthDots: config.printWidthDots,
        lineStyles: meta.lineStyles,
      });
      return printToWindowsSpooler(printerName, buffer);
    }
    case 'network': {
      const ip = resolveKitchenPrinterIp(resolvedSettings);
      const port = config.kitchenPrinterPort;
      const buffer = buildEscPosBuffer(lines, {
        openDrawer: false,
        cutMode: config.cutMode,
        cutFeedLines: config.cutFeedLines,
        printWidthDots: config.printWidthDots,
        lineStyles: meta.lineStyles,
      });
      return printToNetwork(ip, port, buffer);
    }
    default:
      throw new Error(`Unknown PRINT_MODE: ${mode}`);
  }
}

// Development mode: no printer needed, slips are saved as text files
async function printToFile(printer, lines, jobId = null) {
  const dir = path.resolve('print-output');
  await fs.mkdir(dir, { recursive: true });
  const jobPart = jobId ? `-job${jobId}` : '';
  const file = path.join(dir, `${Date.now()}${jobPart}-${printer}.txt`);
  await fs.writeFile(file, lines.join('\n') + '\n', 'utf8');
  return file;
}

// Kitchen LAN printer: raw ESC/POS over TCP port 9100
function printToNetwork(ip, port, buffer) {
  if (!ip) {
    return Promise.reject(new Error('Kitchen printer IP is not configured'));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const socket = new net.Socket();

    const fail = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err);
    };

    socket.setTimeout(NETWORK_TIMEOUT_MS);

    socket.on('timeout', () => {
      fail(new Error(`Printer connection timed out after ${NETWORK_TIMEOUT_MS / 1000}s (${ip}:${port})`));
    });

    socket.on('error', (err) => {
      let msg;
      if (err.code === 'ECONNREFUSED') {
        msg = `Printer connection refused (${ip}:${port})`;
      } else if (err.code === 'EHOSTUNREACH' || err.code === 'ENETUNREACH') {
        msg = `Printer host unreachable (${ip}:${port})`;
      } else if (err.code === 'ETIMEDOUT') {
        msg = `Printer connection timed out (${ip}:${port})`;
      } else {
        msg = err.message || err.code || `Network print error (${ip}:${port})`;
      }
      fail(new Error(msg));
    });

    socket.on('close', (hadError) => {
      if (!settled && !hadError) {
        settled = true;
        resolve(`tcp://${ip}:${port}`);
      }
    });

    socket.connect(port, ip, () => {
      socket.end(buffer);
    });
  });
}

// Cashier USB printer: send RAW ESC/POS bytes via Windows Print Spooler
async function printToWindowsSpooler(printerName, buffer) {
  if (!printerName) {
    throw new Error('Cashier printer name is not configured');
  }
  if (process.platform !== 'win32') {
    throw new Error('Windows print mode requires Windows');
  }

  const tempFile = path.join(
    os.tmpdir(),
    `khd-pos-slip-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`
  );

  await fs.writeFile(tempFile, buffer);

  try {
    const psArgs = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      RAW_PRINT_SCRIPT,
      printerName,
      tempFile,
    ];
    if (config.printerStatusCheck) {
      psArgs.push('-CheckStatus');
    }
    await execFileAsync(
      'powershell.exe',
      psArgs,
      { timeout: WINDOWS_TIMEOUT_MS, windowsHide: true }
    );
    return `windows://${printerName}`;
  } catch (err) {
    const detail = err?.stderr?.trim() || err?.stdout?.trim() || err?.message || 'Windows print failed';
    throw new Error(`Windows printer "${printerName}" error: ${detail}`);
  } finally {
    await fs.unlink(tempFile).catch(() => {});
  }
}
