import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createOrdersRouter } from '../src/routes/orders.js';

function createTestServer(initialOrders) {
  const orders = new Map(initialOrders.map((o) => [o.id, { ...o }]));

  const fakeClient = {
    async query(sql, params) {
      if (sql.includes('FROM orders WHERE id = $1 FOR UPDATE')) {
        const row = orders.get(params[0]);
        return { rows: row ? [{ ...row }] : [] };
      }
      if (sql.startsWith('UPDATE orders SET payment_method')) {
        const [method, status, amountReceived, id] = params;
        const row = orders.get(id);
        row.payment_method = method;
        row.payment_status = status;
        row.amount_received = amountReceived;
        return { rowCount: 1, rows: [{ ...row }] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createOrdersRouter({
      withTransactionFn: (fn) => fn(fakeClient),
      requireAuthMw: (req, _res, next) => {
        const role = req.headers['x-role'] || 'cashier';
        req.user = { id: role === 'admin' ? 1 : 2, role };
        next();
      },
      requireRoleMw: (...roles) => (req, res, next) =>
        roles.includes(req.user?.role) ? next() : res.status(403).json({ error: 'Not allowed' }),
      loadFullOrderFn: async (_c, id) => ({ ...orders.get(id) }),
      writeAuditLogFn: async () => {},
    })
  );

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        orders,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

async function patchPayment(baseUrl, orderId, role, body) {
  const res = await fetch(`${baseUrl}/api/orders/${orderId}/payment`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'x-role': role },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('PATCH /api/orders/:id/payment enforces cashier/admin rules and rejects refunded', async () => {
  const srv = await createTestServer([
    {
      id: 1,
      status: 'placed',
      payment_method: null,
      payment_status: 'unpaid',
      total: '500.00',
      amount_received: null,
    },
    {
      id: 2,
      status: 'placed',
      payment_method: 'cash',
      payment_status: 'paid',
      total: '500.00',
      amount_received: '600.00',
    },
    {
      id: 3,
      status: 'placed',
      payment_method: null,
      payment_status: 'unpaid',
      total: '350.00',
      amount_received: null,
    },
    {
      id: 4,
      status: 'placed',
      payment_method: null,
      payment_status: 'unpaid',
      total: '450.00',
      amount_received: null,
    },
  ]);

  try {
    // Cashier cannot modify an already-paid order (paid -> unpaid or method change)
    let r = await patchPayment(srv.baseUrl, 2, 'cashier', { payment_status: 'unpaid' });
    assert.equal(r.status, 403);

    r = await patchPayment(srv.baseUrl, 2, 'cashier', { payment_method: 'card', payment_status: 'paid' });
    assert.equal(r.status, 403);

    // Nobody may set payment_status 'refunded' via this endpoint -> 400 with exact accepted statuses
    r = await patchPayment(srv.baseUrl, 2, 'cashier', { payment_status: 'refunded' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'payment_status must be one of: paid, unpaid');

    r = await patchPayment(srv.baseUrl, 2, 'admin', { payment_status: 'refunded' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'payment_status must be one of: paid, unpaid');

    // Cashier cannot keep an unpaid order unpaid
    r = await patchPayment(srv.baseUrl, 1, 'cashier', { payment_method: 'cash', payment_status: 'unpaid' });
    assert.equal(r.status, 403);

    // Cashier unpaid -> paid cash requires amount_received >= total when sent
    r = await patchPayment(srv.baseUrl, 1, 'cashier', {
      payment_method: 'cash',
      payment_status: 'paid',
      amount_received: 400,
    });
    assert.equal(r.status, 400);

    r = await patchPayment(srv.baseUrl, 1, 'cashier', {
      payment_method: 'cash',
      payment_status: 'paid',
      amount_received: 1000,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.payment_status, 'paid');
    assert.equal(r.body.payment_method, 'cash');
    assert.equal(r.body.amount_received, 1000);

    // Cashier unpaid -> paid card & online (amount_received cleared to null)
    r = await patchPayment(srv.baseUrl, 3, 'cashier', {
      payment_method: 'card',
      payment_status: 'paid',
      amount_received: 500,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.payment_status, 'paid');
    assert.equal(r.body.payment_method, 'card');
    assert.equal(r.body.amount_received, null);

    r = await patchPayment(srv.baseUrl, 4, 'cashier', {
      payment_method: 'online',
      payment_status: 'paid',
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.payment_status, 'paid');
    assert.equal(r.body.payment_method, 'online');
    assert.equal(r.body.amount_received, null);

    // Admin can correct paid order's method and switch paid <-> unpaid
    r = await patchPayment(srv.baseUrl, 2, 'admin', { payment_method: 'online' });
    assert.equal(r.status, 200);
    assert.equal(r.body.payment_method, 'online');
    assert.equal(r.body.amount_received, null);

    r = await patchPayment(srv.baseUrl, 2, 'admin', { payment_status: 'unpaid' });
    assert.equal(r.status, 200);
    assert.equal(r.body.payment_status, 'unpaid');

    r = await patchPayment(srv.baseUrl, 2, 'admin', {
      payment_method: 'cash',
      payment_status: 'paid',
      amount_received: 500,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.payment_status, 'paid');
    assert.equal(r.body.payment_method, 'cash');
    assert.equal(r.body.amount_received, 500);
  } finally {
    await srv.close();
  }
});
