const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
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

const docsDir = isPackaged
  ? path.join(process.resourcesPath, 'docs')
  : path.resolve(__dirname, '..', 'docs');

const envPath = isPackaged
  ? path.join(app.getPath('userData'), '.env')
  : path.join(backendDir, '.env');

let PORT = 4000;
let HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;
let appEnv = {};
let setupState = {
  step: 'db',
  envPath,
  initialDb: {
    host: '127.0.0.1',
    port: '5432',
    user: 'postgres',
    password: '',
    database: 'restaurant_pos',
  },
  initialError: '',
};

function parseEnvContent(content) {
  const result = {};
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

function parseEnv(filePath) {
  return parseEnvContent(fs.readFileSync(filePath, 'utf8'));
}

function writeEnvFile(filePath, envVars) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const lines = [];
  for (const [key, val] of Object.entries(envVars)) {
    if (val === undefined || val === null) continue;
    const str = String(val).replace(/\r?\n/g, '');
    lines.push(`${key}=${str}`);
  }
  fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf8');
}

function generateJwtSecret() {
  return crypto.randomBytes(32).toString('hex');
}

function isWeakJwtSecret(secret) {
  if (!secret || typeof secret !== 'string') return true;
  const trimmed = secret.trim();
  if (trimmed.length < 32) return true;
  return (
    trimmed === 'dev-secret-change-me' ||
    trimmed === '__GENERATE__' ||
    trimmed.startsWith('change-this') ||
    trimmed.startsWith('PUT_A_LONG')
  );
}

function detectPgBin() {
  const pgRoot = 'C:\\Program Files\\PostgreSQL';
  try {
    const dirs = fs
      .readdirSync(pgRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => Number(b) - Number(a));
    for (const ver of dirs) {
      const candidate = path.join(pgRoot, ver, 'bin');
      if (fs.existsSync(path.join(candidate, 'pg_dump.exe'))) {
        return candidate;
      }
    }
  } catch (_) {}
  return 'C:\\Program Files\\PostgreSQL\\18\\bin';
}

function loadTemplateEnv() {
  const candidates = [
    path.join(backendDir, '.env.production'),
    path.join(backendDir, '.env.example'),
  ];
  let tpl = {};
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      try {
        tpl = parseEnv(file);
        break;
      } catch (_) {}
    }
  }

  const defaultBackupDir = path.join(app.getPath('appData'), 'restaurant-pos-backups');
  let backupDir = tpl.BACKUP_DIR || defaultBackupDir;
  if (isPackaged) {
    const root = path.parse(backupDir).root;
    if (!root || !fs.existsSync(root) || backupDir === 'C:\\restaurant-pos-backups' || backupDir === 'D:\\restaurant-pos-backups') {
      backupDir = defaultBackupDir;
    }
  }

  return {
    PORT: tpl.PORT || '4000',
    NODE_ENV: isPackaged ? 'production' : tpl.NODE_ENV || 'development',
    DATABASE_URL:
      tpl.DATABASE_URL && !tpl.DATABASE_URL.includes('your_password')
        ? tpl.DATABASE_URL
        : 'postgres://postgres:postgres@127.0.0.1:5432/restaurant_pos',
    JWT_SECRET: isWeakJwtSecret(tpl.JWT_SECRET) ? generateJwtSecret() : tpl.JWT_SECRET,
    PRINT_MODE: tpl.PRINT_MODE || 'file',
    CASHIER_PRINT_MODE: tpl.CASHIER_PRINT_MODE ?? '',
    KITCHEN_PRINT_MODE: tpl.KITCHEN_PRINT_MODE ?? '',
    CASHIER_PRINTER: tpl.CASHIER_PRINTER ?? '',
    KITCHEN_PRINTER: tpl.KITCHEN_PRINTER ?? '',
    KITCHEN_PRINTER_IP: tpl.KITCHEN_PRINTER_IP ?? '',
    KITCHEN_PRINTER_PORT: tpl.KITCHEN_PRINTER_PORT || '9100',
    OPEN_DRAWER: tpl.OPEN_DRAWER || 'false',
    CUT_FEED_LINES: tpl.CUT_FEED_LINES ?? '0',
    PRINT_WIDTH_DOTS: tpl.PRINT_WIDTH_DOTS ?? '',
    SLIP_WIDTH: tpl.SLIP_WIDTH ?? '',
    PG_BIN: tpl.PG_BIN && fs.existsSync(tpl.PG_BIN) ? tpl.PG_BIN : detectPgBin(),
    BACKUP_DIR: backupDir,
    BACKUP_HOUR: tpl.BACKUP_HOUR || '3',
  };
}

function parseDatabaseUrl(connectionString) {
  const fallback = {
    host: '127.0.0.1',
    port: '5432',
    user: 'postgres',
    password: '',
    database: 'restaurant_pos',
  };
  if (!connectionString) return fallback;
  try {
    const url = new URL(connectionString);
    return {
      host: url.hostname || '127.0.0.1',
      port: url.port || '5432',
      user: decodeURIComponent(url.username || 'postgres'),
      password: decodeURIComponent(url.password || ''),
      database: url.pathname.replace(/^\//, '') || 'restaurant_pos',
    };
  } catch (_) {
    return fallback;
  }
}

function buildDatabaseUrl({ host, port, user, password, database }) {
  const url = new URL('postgres://127.0.0.1:5432/restaurant_pos');
  url.hostname = host || '127.0.0.1';
  url.port = String(port || '5432');
  url.username = user || 'postgres';
  url.password = password || '';
  url.pathname = `/${database || 'restaurant_pos'}`;
  return url.toString();
}

function healthCheckDetailed() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk.toString(); });
      res.on('end', () => {
        if (res.statusCode === 200) {
          resolve({ ok: true });
          return;
        }
        let parsedError = '';
        try {
          const parsed = JSON.parse(body);
          parsedError = parsed.error || parsed.db || '';
        } catch (_) {}
        resolve({
          ok: false,
          dbDown: res.statusCode === 500,
          error: parsedError || `HTTP ${res.statusCode}`,
        });
      });
    });
    req.on('error', () => resolve({ ok: false, dbDown: false, error: '' }));
    req.setTimeout(2000, () => {
      req.destroy();
      resolve({ ok: false, dbDown: false, error: '' });
    });
  });
}

async function healthCheck() {
  const res = await healthCheckDetailed();
  return res.ok;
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

function stopBackendProc() {
  if (startedByUs && backendProc) {
    try {
      backendProc.kill();
    } catch (_) {}
    backendProc = null;
    startedByUs = false;
  }
}

async function waitForBackendReady(timeoutMs, state) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (state.exited) {
      return {
        ok: false,
        error: state.stderr.trim() || `Backend exited with code ${state.exitCode}`,
      };
    }
    const status = await healthCheckDetailed();
    if (status.ok) {
      return { ok: true };
    }
    if (status.dbDown && status.error) {
      return { ok: false, dbDown: true, error: status.error };
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return {
    ok: false,
    error: state.stderr.trim() || 'Backend did not respond in time.',
  };
}

async function ensureBackend(envVars) {
  PORT = Number(envVars.PORT || process.env.PORT || 4000);
  if (!PORT || Number.isNaN(PORT)) PORT = 4000;
  HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;
  appEnv = envVars;

  if (await healthCheck()) {
    return { ok: true };
  }

  stopBackendProc();

  const procState = { exited: false, exitCode: null, stderr: '' };
  try {
    backendProc = spawn(process.execPath, ['src/index.js'], {
      cwd: backendDir,
      env: buildBackendEnv(envVars),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    startedByUs = true;
    backendProc.stdout.on('data', (d) => process.stdout.write(`[backend] ${d}`));
    backendProc.stderr.on('data', (d) => {
      const text = d.toString();
      procState.stderr += text;
      process.stderr.write(`[backend] ${text}`);
    });
    backendProc.on('exit', (code) => {
      procState.exited = true;
      procState.exitCode = code;
      backendProc = null;
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }

  const ready = await waitForBackendReady(30000, procState);
  if (!ready.ok) {
    stopBackendProc();
  }
  return ready;
}

async function runSchemaAndMigrations(client) {
  const schemaPath = path.join(docsDir, 'schema.sql');
  const seedPath = path.join(docsDir, 'seed_menu.sql');
  const migrationsDir = path.join(docsDir, 'migrations');

  if (!fs.existsSync(schemaPath)) {
    throw new Error(`Database schema file not found at ${schemaPath}`);
  }

  await client.query(fs.readFileSync(schemaPath, 'utf8'));

  if (fs.existsSync(seedPath)) {
    await client.query(fs.readFileSync(seedPath, 'utf8'));
  }

  if (fs.existsSync(migrationsDir)) {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      await client.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
  }
}

async function verifyOrInitDatabase({ host, port, user, password, database, autoInit }) {
  const { Client } = require('pg');
  const targetUrl = buildDatabaseUrl({ host, port, user, password, database });
  let client = new Client({ connectionString: targetUrl, connectionTimeoutMillis: 5000 });

  try {
    await client.connect();
  } catch (err) {
    await client.end().catch(() => {});
    if (err.code === '3D000' && autoInit) {
      // Database does not exist yet: create it via the maintenance 'postgres' database.
      const adminUrl = buildDatabaseUrl({ host, port, user, password, database: 'postgres' });
      const adminClient = new Client({ connectionString: adminUrl, connectionTimeoutMillis: 5000 });
      try {
        await adminClient.connect();
        const safeDb = database.replace(/"/g, '""');
        await adminClient.query(`CREATE DATABASE "${safeDb}"`);
      } finally {
        await adminClient.end().catch(() => {});
      }
      client = new Client({ connectionString: targetUrl, connectionTimeoutMillis: 5000 });
      await client.connect();
    } else {
      throw err;
    }
  }

  try {
    const { rows } = await client.query("SELECT to_regclass('public.users') AS tbl");
    if (!rows[0]?.tbl) {
      if (!autoInit) {
        throw new Error('Database tables are not initialized yet.');
      }
      await runSchemaAndMigrations(client);
    }
  } finally {
    await client.end().catch(() => {});
  }

  return targetUrl;
}

async function hasAdmin() {
  const { Client } = require('pg');
  const connectionString = appEnv.DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL missing in .env');
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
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

function createSetupWindow(nextState) {
  setupState = {
    ...setupState,
    ...nextState,
    envPath,
  };

  if (setupWindow) {
    setupWindow.focus();
    return;
  }

  setupWindow = new BrowserWindow({
    width: 580,
    height: 740,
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

ipcMain.handle('setup:get-state', () => setupState);

ipcMain.handle('setup:configure-db', async (_event, payload) => {
  const host = (payload?.host || '127.0.0.1').trim();
  const port = String(payload?.port || '5432').trim();
  const user = (payload?.user || 'postgres').trim();
  const password = typeof payload?.password === 'string' ? payload.password : '';
  const database = (payload?.database || 'restaurant_pos').trim();
  const autoInit = payload?.autoInit !== false;

  if (!host || !user || !database) {
    return { ok: false, error: 'Host, username, and database name are required.' };
  }
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    return { ok: false, error: 'Port must be a valid number (e.g. 5432).' };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(database)) {
    return { ok: false, error: 'Database name can only contain letters, numbers, and underscores.' };
  }

  let databaseUrl;
  try {
    databaseUrl = await verifyOrInitDatabase({
      host,
      port,
      user,
      password,
      database,
      autoInit,
    });
  } catch (err) {
    return { ok: false, error: err?.message || 'Could not connect to PostgreSQL.' };
  }

  let baseEnv = loadTemplateEnv();
  if (fs.existsSync(envPath)) {
    try {
      baseEnv = { ...baseEnv, ...parseEnv(envPath) };
    } catch (_) {}
  }

  const nextEnv = {
    ...baseEnv,
    DATABASE_URL: databaseUrl,
    NODE_ENV: isPackaged ? 'production' : baseEnv.NODE_ENV || 'development',
    JWT_SECRET: isWeakJwtSecret(baseEnv.JWT_SECRET) ? generateJwtSecret() : baseEnv.JWT_SECRET,
  };

  try {
    writeEnvFile(envPath, nextEnv);
  } catch (err) {
    return { ok: false, error: `Failed to save .env: ${err.message}` };
  }

  const backendResult = await ensureBackend(nextEnv);
  if (!backendResult.ok) {
    return { ok: false, error: `Backend could not start: ${backendResult.error}` };
  }

  let needAdmin = false;
  try {
    needAdmin = !(await hasAdmin());
  } catch (err) {
    return { ok: false, error: `Database check failed: ${err.message}` };
  }

  if (needAdmin) {
    return { ok: true, nextStep: 'admin' };
  }

  createWindow();
  if (setupWindow) {
    setupWindow.close();
    setupWindow = null;
  }
  return { ok: true, nextStep: 'done' };
});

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

async function launchAfterEnv(envVars) {
  const backendResult = await ensureBackend(envVars);
  if (!backendResult.ok) {
    createSetupWindow({
      step: 'db',
      initialDb: parseDatabaseUrl(envVars.DATABASE_URL),
      initialError: backendResult.error || 'Could not start backend or connect to PostgreSQL.',
    });
    return;
  }

  let needSetup = false;
  try {
    needSetup = !(await hasAdmin());
  } catch (err) {
    console.error('[setup] admin check failed:', err.message);
    createSetupWindow({
      step: 'db',
      initialDb: parseDatabaseUrl(envVars.DATABASE_URL),
      initialError: `Database check failed: ${err.message}`,
    });
    return;
  }

  if (needSetup) {
    console.log('[setup] no admin found, showing first-run admin setup');
    createSetupWindow({ step: 'admin', initialError: '' });
  } else {
    console.log('[setup] admin exists, opening login');
    createWindow();
  }
}

app.whenReady().then(async () => {
  // If something is already serving on default port, reuse it.
  if (await healthCheck()) {
    if (fs.existsSync(envPath)) {
      try {
        appEnv = parseEnv(envPath);
      } catch (_) {}
    }
    try {
      const needSetup = !(await hasAdmin());
      if (needSetup) createSetupWindow({ step: 'admin', initialError: '' });
      else createWindow();
    } catch (_) {
      createWindow();
    }
    return;
  }

  if (!fs.existsSync(envPath)) {
    const defaultEnv = loadTemplateEnv();
    const defaultDb = parseDatabaseUrl(defaultEnv.DATABASE_URL);
    try {
      // Zero-click path if local PostgreSQL already accepts default credentials and has the schema.
      await verifyOrInitDatabase({ ...defaultDb, autoInit: false });
      writeEnvFile(envPath, defaultEnv);
      await launchAfterEnv(defaultEnv);
      return;
    } catch (err) {
      console.log('[setup] .env missing and default DB probe failed:', err.message);
      createSetupWindow({
        step: 'db',
        initialDb: defaultDb,
        initialError: '',
      });
      return;
    }
  }

  let envVars = {};
  try {
    envVars = parseEnv(envPath);
  } catch (err) {
    const defaultEnv = loadTemplateEnv();
    createSetupWindow({
      step: 'db',
      initialDb: parseDatabaseUrl(defaultEnv.DATABASE_URL),
      initialError: `Could not read .env (${err.message}). Please re-save your database settings.`,
    });
    return;
  }

  if (
    (envVars.NODE_ENV || (isPackaged ? 'production' : 'development')) === 'production' &&
    isWeakJwtSecret(envVars.JWT_SECRET)
  ) {
    envVars = { ...envVars, JWT_SECRET: generateJwtSecret() };
    try {
      writeEnvFile(envPath, envVars);
    } catch (_) {}
  }

  await launchAfterEnv(envVars);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      if (setupState.step === 'db') createSetupWindow(setupState);
      else createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopBackendProc();
});
