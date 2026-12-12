import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createOrdersRouter } from '../src/routes/orders.js';

function createServiceChargeTestApp() {
  const insertedOrders = [];
  let nextId = 1;

  const client = {
    async query(sql, params = []) {
      const text = String(sql).trim();
      if (text.includes('FROM menu_item_variants')) {
        return {
          rows: [{ id: 10, price: '333.33', variant_available: true, item_available: true, is_archived: false }],
        };
      }
      if (text.includes('SELECT next_order_no')) {
        return { rows: [{ order_no: nextId }] };
      }
      if (text.startsWith('INSERT INTO orders')) {
        const id = nextId++;
        const row = {
          id,
          order_type: params[0],
          subtotal: Number(params[7]),
          tax_amount: Number(params[10]),
          service_charge: Number(params[11]),
          delivery_charge: Number(params[12]),
          total: Number(params[13]),
          payment_method: params[14],
          amount_received: params[18] === null ? null : Number(params[18]),
        };
        insertedOrders.push(row);
        return { rows: [{ id }] };
      }
      if (text.startsWith('INSERT INTO order_items') || text.startsWith('INSERT INTO print_jobs')) {
        return { rowCount: 1 };
      }
      return { rows: [] };
    },
  };

  const router = createOrdersRouter({
    withTransactionFn: async (fn) => fn(client),
    getOrCreateOpenShiftFn: async () => 1,
    getSettingsFn: async () => ({
      tax_percent: '10',
      service_charge_percent: '5',
      delivery_charge: '150',
      auto_print: 'false',
    }),
    loadFullOrderFn: async (_c, id) => insertedOrders.find((o) => o.id === id),
    wakePrintWorkerFn: () => {},
    writeAuditLogFn: async () => {},
    requireAuthMw: (req, _res, next) => {
      req.user = { id: 2, role: 'cashier' };
      next();
    },
    requireRoleMw: () => (_req, _res, next) => next(),
  });

  const app = express();
  app.use(express.json());
  app.use('/api', router);
  return { app, insertedOrders };
}

test('service_charge applies only to dine_in while tax applies to all types and delivery_charge only to delivery', async () => {
  const { app } = createServiceChargeTestApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // dine_in: subtotal 333.33, tax 10% = 33.33, service 5% = 16.67, delivery = 0 -> total = 383.33
    let res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_type: 'dine_in',
        table_no: 'T1',
        payment_method: 'cash',
        amount_received: 400,
        items: [{ variant_id: 10, qty: 1 }],
      }),
    });
    assert.equal(res.status, 201);
    const dineIn = await res.json();
    assert.equal(dineIn.tax_amount, 33.33);
    assert.equal(dineIn.service_charge, 16.67);
    assert.equal(dineIn.delivery_charge, 0);
    assert.equal(dineIn.total, 383.33);
    assert.equal(dineIn.amount_received, 400);

    // takeaway: subtotal 333.33, tax 10% = 33.33, service = 0, delivery = 0 -> total = 366.66
    res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_type: 'takeaway',
        payment_method: 'cash',
        items: [{ variant_id: 10, qty: 1 }],
      }),
    });
    assert.equal(res.status, 201);
    const takeaway = await res.json();
    assert.equal(takeaway.tax_amount, 33.33);
    assert.equal(takeaway.service_charge, 0);
    assert.equal(takeaway.delivery_charge, 0);
    assert.equal(takeaway.total, 366.66);

    // delivery: subtotal 333.33, tax 10% = 33.33, service = 0, delivery = 150 -> total = 516.66
    res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_type: 'delivery',
        customer_name: 'Test',
        customer_phone: '03001234567',
        delivery_address: 'Street 1',
        payment_method: 'online',
        items: [{ variant_id: 10, qty: 1 }],
      }),
    });
    assert.equal(res.status, 201);
    const delivery = await res.json();
    assert.equal(delivery.tax_amount, 33.33);
    assert.equal(delivery.service_charge, 0);
    assert.equal(delivery.delivery_charge, 150);
    assert.equal(delivery.total, 516.66);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
