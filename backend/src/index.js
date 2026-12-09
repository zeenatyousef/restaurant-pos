import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { pool } from './db.js';
import routes from './routes/index.js';
import { startPrintWorker } from './printing/worker.js';
import { startBackupScheduler } from './backup.js';
import { createHealthHandler } from './utils/health.js';
import { getKarachiToday } from './utils/helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '../logs');
const DIST_DIR = path.resolve(__dirname, '../../frontend/dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');

if (
  config.nodeEnv === 'production' &&
  (!config.jwtSecret || config.jwtSecret === 'dev-secret-change-me' || config.jwtSecret.length < 32)
) {
  console.error(
    'FATAL: In production (NODE_ENV=production), JWT_SECRET must be set to a strong random string of at least 32 characters.'
  );
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
});

app.use(cors());
app.use(express.json({ limit: '1mb' }));

fs.mkdirSync(LOGS_DIR, { recursive: true });
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    const day = getKarachiToday();
    const line = `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms ${req.ip}\n`;
    fsp.appendFile(path.join(LOGS_DIR, `${day}.log`), line).catch(() => {});
  });
  next();
});

app.get('/api/health', createHealthHandler({ queryPool: pool, cfg: config }));

app.use('/api', routes);
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

if (fs.existsSync(INDEX_HTML)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res) => {
    res.sendFile(INDEX_HTML);
  });
} else {
  console.log(
    `[frontend] Built frontend not found at ${DIST_DIR}. Run "npm run build" in frontend/ to serve the UI from Express.`
  );
}

app.listen(config.port, '0.0.0.0', () => {
  console.log(`API running on http://0.0.0.0:${config.port} (local: http://localhost:${config.port})`);
  startPrintWorker();
  startBackupScheduler();
});
