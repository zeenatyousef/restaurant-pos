import { config } from '../config.js';
import { pool } from '../db.js';

export function createHealthHandler({ queryPool = pool, cfg = config } = {}) {
  return async function healthHandler(_req, res) {
    try {
      await queryPool.query('SELECT 1');
      return res.json({ ok: true, db: 'connected', printMode: cfg.printMode });
    } catch (err) {
      const nodeEnv = cfg.nodeEnv || process.env.NODE_ENV || 'development';
      const detail = err?.message || err?.code || String(err);
      if (nodeEnv === 'production') {
        console.error('GET /api/health DB check failed:', detail);
      }
      return res.status(500).json({
        ok: false,
        db: 'not connected',
        error: nodeEnv === 'production' ? 'Database connection failed' : detail,
      });
    }
  };
}
