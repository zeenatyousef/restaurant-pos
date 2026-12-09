import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createOrdersRouter } from '../src/routes/orders.js';

function createValidationServer() {
  let savedPayload = null;

  const fakeClient = {
    async query(sql, params) {
      if (sql.includes('FROM menu_item_variants v')) {
        return {
          rows: [
            {
              id: params[0],
              variant_name: 'Regular',
              price: '100.00',
              variant_available: true,
              name_en: 'Karahi',
              item_available: true,
              is_archived: false,
            },
          ],
        };
      }
      if (sql.includes('next_order_no')) {
        return { rows: [{ order_no: 1 }] };
      }
      if (sql.startsWith('INSERT INTO orders')) {
        savedPayload = {
          table_no: params[2],
          customer_name: params[3],
          customer_phone: params[4],
          delivery_address: params[5],
          notes: params[15],
          amount_received: params[17],
          items: [],
        };
        return { rows: [{ id: 99 }] };
      }
      if (sql.startsWith('INSERT INTO order_items')) {
        savedPayload.items.push({ qty: params[5], notes: params[7] });
        return { rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO print_jobs')) {
        return { rowCount: 2 };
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
      getOrCreateOpenShiftFn: async () => 1,
      requireAuthMw: (req, _res, next) => {
        req.user = { id: 2, role: 'cashier' };
        next();
      },
      requireRoleMw: () => (_req, _res, next) => next(),
      wakePrintWorkerFn: () => {},
      loadFullOrderFn: async () => ({ id: 99, ...savedPayload }),
      getSettingsFn: async () => ({ tax_percent: '0', service_charge_percent: '0', delivery_charge: '0' }),
    })
  );

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

async function postOrder(baseUrl, body) {
  const res = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('POST /api/orders enforces qty, amount_received, notes, customer_name, delivery_address, and table_no bounds while preserving Urdu notes', async () => {
  const srv = await createValidationServer();
  try {
    const baseItem = { variant_id: 1, qty: 1 };

    // qty bounds: 0, 1001, 1.5 -> 400; 1000 -> 201
    let r = await postOrder(srv.baseUrl, { order_type: 'takeaway', items: [{ variant_id: 1, qty: 0 }] });
    assert.equal(r.status, 400);
    r = await postOrder(srv.baseUrl, { order_type: 'takeaway', items: [{ variant_id: 1, qty: 1001 }] });
    assert.equal(r.status, 400);
    r = await postOrder(srv.baseUrl, { order_type: 'takeaway', items: [{ variant_id: 1, qty: 1.5 }] });
    assert.equal(r.status, 400);
    r = await postOrder(srv.baseUrl, { order_type: 'takeaway', items: [{ variant_id: 1, qty: 1000 }] });
    assert.equal(r.status, 201);

    // amount_received max 10000000 (10000001 -> 400 on POST & PATCH, 10000000 -> 201)
    r = await postOrder(srv.baseUrl, {
      order_type: 'takeaway',
      payment_method: 'cash',
      amount_received: 10000001,
      items: [baseItem],
    });
    assert.equal(r.status, 400);

    const patchRes = await fetch(`${srv.baseUrl}/api/orders/1/payment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_method: 'cash', payment_status: 'paid', amount_received: 10000001 }),
    });
    assert.equal(patchRes.status, 400);

    r = await postOrder(srv.baseUrl, {
      order_type: 'takeaway',
      payment_method: 'cash',
      amount_received: 10000000,
      items: [baseItem],
    });
    assert.equal(r.status, 201);

    // notes <= 500 (both order-level and item-level)
    r = await postOrder(srv.baseUrl, {
      order_type: 'takeaway',
      notes: 'a'.repeat(501),
      items: [baseItem],
    });
    assert.equal(r.status, 400);
    r = await postOrder(srv.baseUrl, {
      order_type: 'takeaway',
      items: [{ variant_id: 1, qty: 1, notes: 'b'.repeat(501) }],
    });
    assert.equal(r.status, 400);

    // customer_name <= 120
    r = await postOrder(srv.baseUrl, {
      order_type: 'takeaway',
      customer_name: 'c'.repeat(121),
      items: [baseItem],
    });
    assert.equal(r.status, 400);

    // delivery_address <= 300
    r = await postOrder(srv.baseUrl, {
      order_type: 'delivery',
      customer_phone: '03001234567',
      delivery_address: 'd'.repeat(301),
      items: [baseItem],
    });
    assert.equal(r.status, 400);

    // table_no <= 20
    r = await postOrder(srv.baseUrl, {
      order_type: 'dine_in',
      table_no: 't'.repeat(21),
      items: [baseItem],
    });
    assert.equal(r.status, 400);

    // Exact max boundaries + Urdu text save cleanly
    const urduNote = 'کم مصالحہ اور گرم نان ساتھ بھیجیں';
    r = await postOrder(srv.baseUrl, {
      order_type: 'delivery',
      table_no: 'T'.repeat(20),
      customer_name: 'N'.repeat(120),
      customer_phone: '03001234567',
      delivery_address: 'A'.repeat(300),
      notes: 'X'.repeat(500),
      items: [{ variant_id: 1, qty: 2, notes: urduNote }],
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.items[0].notes, urduNote);
  } finally {
    await srv.close();
  }
});
