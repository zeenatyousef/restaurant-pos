const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

let mainWindow = null;
let setupWindow = null;
let backendProc = null;
let startedByUs = false;

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = mainWindow || setupWindow;
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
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
let appEnv = {};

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

function buildBackendEnv(envVars) {
  const env = {
    ...process.env,
    ...envVars,
    ELECTRON_RUN_AS_NODE: '1',
    PORT: String(PORT),
    NODE_ENV: envVars.NODE_ENV || process.env.NODE_ENV || 'production',
  };
  delete env.NODE_OPTIONS;
  return env;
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
  appEnv = envVars;

  PORT = Number(envVars.PORT || process.env.PORT || 4000);
  if (!PORT || Number.isNaN(PORT)) PORT = 4000;
  HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;

  const env = buildBackendEnv(envVars);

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

async function hasAdmin() {
  const { Client } = require('pg');
  const connectionString = appEnv.DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL missing in .env');
  const client = new Client({ connectionString });
  try {
    await client.connect();
    const { rows } = await client.query(
      "SELECT COUNT(*)::int AS n FROM users WHERE role = 'admin'"
    );
    return rows[0].n > 0;
  } finally {
    await client.end().catch(() => {});
  }
}

function runCreateUser({ name, username, password }) {
  return new Promise((resolve) => {
    const script = path.join(backendDir, 'scripts', 'create-user.js');
    if (!fs.existsSync(script)) {
      resolve({ ok: false, error: 'Backend create-user script not found.' });
      return;
    }
    const child = spawn(process.execPath, [script, name, username, password, 'admin'], {
      cwd: backendDir,
      env: buildBackendEnv(appEnv),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => resolve({ ok: false, error: e.message }));
    child.on('exit', (code) => {
      if (code === 0) resolve({ ok: true });
      else resolve({ ok: false, error: (err || out || 'Failed to create admin user').trim() });
    });
  });
}

function createSetupWindow() {
  setupWindow = new BrowserWindow({
    width: 560,
    height: 700,
    resizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'setup-preload.js'),
    },
  });
  setupWindow.loadFile(path.join(__dirname, 'setup.html'));
  setupWindow.on('closed', () => {
    setupWindow = null;
  });
}

ipcMain.handle('setup:create-admin', async (_event, payload) => {
  const cleanName = typeof payload?.name === 'string' ? payload.name.trim() : '';
  const cleanUsername = typeof payload?.username === 'string' ? payload.username.trim().toLowerCase() : '';
  const password = typeof payload?.password === 'string' ? payload.password : '';
  const confirmPassword = typeof payload?.confirmPassword === 'string' ? payload.confirmPassword : '';

  if (!cleanName) return { ok: false, error: 'Full name is required.' };
  if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUsername)) {
    return { ok: false, error: 'Username must be 3-32 characters (letters, numbers, dot, underscore, hyphen).' };
  }
  if (password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters.' };
  }
  if (password !== confirmPassword) {
    return { ok: false, error: 'Passwords do not match.' };
  }

  const result = await runCreateUser({ name: cleanName, username: cleanUsername, password });
  if (!result.ok) return result;

  console.log(`[setup] admin "${cleanUsername}" created`);
  createWindow();
  if (setupWindow) {
    setupWindow.close();
    setupWindow = null;
  }
  return { ok: true };
});

app.whenReady().then(async () => {
  const ok = await ensureBackend();
  if (!ok) {
    app.quit();
    return;
  }

  let needSetup = false;
  try {
    needSetup = !(await hasAdmin());
  } catch (err) {
    console.error('[setup] admin check failed:', err.message);
    dialog.showErrorBox(
      'Database check nahi hua',
      `Users table check failed: ${err.message}`
    );
    app.quit();
    return;
  }

  if (needSetup) {
    console.log('[setup] no admin found, showing first-run setup');
    createSetupWindow();
  } else {
    console.log('[setup] admin exists, opening login');
    createWindow();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createSetupWindow();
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