import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createHealthHandler } from '../src/utils/health.js';

async function hitHealth(nodeEnv, queryFn) {
  const app = express();
  app.get(
    '/api/health',
    createHealthHandler({
      queryPool: { query: queryFn },
      cfg: { nodeEnv, printMode: 'file' },
    })
  );
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    return { status: res.status, body: await res.json() };
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('GET /api/health returns generic DB error in production and detailed error in development', async () => {
  const okRes = await hitHealth('production', async () => ({ rows: [{ '?column?': 1 }] }));
  assert.equal(okRes.status, 200);
  assert.deepEqual(okRes.body, { ok: true, db: 'connected', printMode: 'file' });

  const prodFail = await hitHealth('production', async () => {
    throw new Error('password authentication failed for user "postgres" at 127.0.0.1:5432');
  });
  assert.equal(prodFail.status, 500);
  assert.equal(prodFail.body.ok, false);
  assert.equal(prodFail.body.db, 'not connected');
  assert.equal(prodFail.body.error, 'Database connection failed');
  assert.equal(prodFail.body.error.includes('password'), false);

  const devFail = await hitHealth('development', async () => {
    throw new Error('ECONNREFUSED 127.0.0.1:5432');
  });
  assert.equal(devFail.status, 500);
  assert.equal(devFail.body.error, 'ECONNREFUSED 127.0.0.1:5432');
});
