import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createShiftsRouter } from '../src/routes/shifts.js';
import { getOrCreateOpenShift } from '../src/utils/shifts.js';

test('POST /api/shifts/open handles concurrent unique violation (23505) cleanly with 400', async () => {
  let openShift = null;
  let nextId = 1;

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createShiftsRouter({
      withTransactionFn: async (fn) => {
        const client = {
          async query(sql, params) {
            if (sql.includes("FROM shifts WHERE status = 'open'")) {
              // Simulate a TOCTOU race: read happens before competitor inserts
              return { rows: [] };
            }
            if (sql.startsWith('INSERT INTO shifts')) {
              if (openShift) {
                const err = new Error('duplicate key value violates unique constraint "uq_shifts_one_open"');
                err.code = '23505';
                throw err;
              }
              openShift = {
                id: nextId++,
                opened_by: params[0],
                status: 'open',
                opening_cash: params[1],
                notes: params[2],
              };
              return { rows: [openShift] };
            }
            throw new Error(`Unexpected SQL: ${sql}`);
          },
        };
        return fn(client);
      },
      requireAuthMw: (req, _res, next) => {
        req.user = { id: 1, role: 'cashier' };
        next();
      },
      requireRoleMw: () => (_req, _res, next) => next(),
      writeAuditLogFn: async () => {},
    })
  );

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const url = `http://127.0.0.1:${port}/api/shifts/open`;
    const sendOpen = (cash) =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opening_cash: cash }),
      });

    const [r1, r2] = await Promise.all([sendOpen(1000), sendOpen(2000)]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 400]);

    const failedBody = r1.status === 400 ? await r1.json() : await r2.json();
    assert.equal(failedBody.error, 'A shift is already open');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('getOrCreateOpenShift recovers from 23505 via savepoint and returns winner shift id', async () => {
  let insertAttempts = 0;
  let rolledBack = false;
  const client = {
    async query(sql) {
      if (sql === 'SAVEPOINT auto_open_shift' || sql === 'RELEASE SAVEPOINT auto_open_shift') {
        return { rows: [] };
      }
      if (sql === 'ROLLBACK TO SAVEPOINT auto_open_shift') {
        rolledBack = true;
        return { rows: [] };
      }
      if (sql.includes("FROM shifts WHERE status = 'open'")) {
        return { rows: rolledBack ? [{ id: 42 }] : [] };
      }
      if (sql.startsWith('INSERT INTO shifts')) {
        insertAttempts += 1;
        const err = new Error('duplicate key value violates unique constraint "uq_shifts_one_open"');
        err.code = '23505';
        throw err;
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const shiftId = await getOrCreateOpenShift(client, 7);
  assert.equal(insertAttempts, 1);
  assert.equal(rolledBack, true);
  assert.equal(shiftId, 42);
});
