const { app, BrowserWindow, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

let mainWindow = null;
let backendProc = null;
let startedByUs = false;

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

const isPackaged = app.isPackaged;

const backendDir = isPackaged
  ? path.join(process.resourcesPath, 'backend')
  : path.resolve(__dirname, '..', 'backend');

const envPath = isPackaged
  ? path.join(app.getPath('userData'), '.env')
  : path.join(backendDir, '.env');

let PORT = 4000;
let HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;

function parseEnv(filePath) {
  const result = {};
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

function healthCheck() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, (res) => {
      resolve(res.statusCode === 200);
      res.resume();
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function waitForHealth(timeoutMs) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const timer = setInterval(async () => {
      if (await healthCheck()) {
        clearInterval(timer);
        resolve(true);
        return;
      }
      if (Date.now() - startedAt >= timeoutMs) {
        clearInterval(timer);
        resolve(false);
      }
    }, 500);
  });
}

async function ensureBackend() {
  // If something is already serving, don't spawn.
  if (await healthCheck()) {
    return true;
  }

  if (!fs.existsSync(envPath)) {
    dialog.showErrorBox(
      'backend/.env nahi mila',
      `Is jagah rakho: ${envPath}`
    );
    return false;
  }

  let envVars = {};
  try {
    envVars = parseEnv(envPath);
  } catch (err) {
    dialog.showErrorBox('backend/.env nahi mila', `Is jagah rakho: ${envPath}`);
    return false;
  }

  PORT = Number(envVars.PORT || process.env.PORT || 4000);
  if (!PORT || Number.isNaN(PORT)) PORT = 4000;
  HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;

  const env = {
    ...process.env,
    ...envVars,
    ELECTRON_RUN_AS_NODE: '1',
    PORT: String(PORT),
    NODE_ENV: envVars.NODE_ENV || process.env.NODE_ENV || 'production',
  };
  delete env.NODE_OPTIONS;

  try {
    backendProc = spawn(process.execPath, ['src/index.js'], {
      cwd: backendDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    startedByUs = true;
    backendProc.stdout.on('data', (d) => process.stdout.write(`[backend] ${d}`));
    backendProc.stderr.on('data', (d) => process.stderr.write(`[backend] ${d}`));
    backendProc.on('exit', () => {
      backendProc = null;
    });
  } catch (err) {
    dialog.showErrorBox(
      'Backend start nahi hua',
      'PostgreSQL chal raha hai? .env theek hai?'
    );
    return false;
  }

  const ready = await waitForHealth(30000);
  if (!ready) {
    dialog.showErrorBox(
      'Backend start nahi hua',
      'PostgreSQL chal raha hai? .env theek hai?'
    );
    return false;
  }
  return true;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      // Non-persistent session: login is required on every fresh launch,
      // so a fresh install / reopen always shows the login page.
      partition: 'restaurant-pos',
    },
  });
  mainWindow.loadURL(`http://127.0.0.1:${PORT}/login`);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  const ok = await ensureBackend();
  if (!ok) {
    app.quit();
    return;
  }
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (startedByUs && backendProc) {
    try {
      backendProc.kill();
    } catch (_) {}
    backendProc = null;
  }
});