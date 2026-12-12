import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createOrdersRouter } from '../src/routes/orders.js';
import { calculateShiftZReport } from '../src/utils/zReportMath.js';

function createPartialCreditHarness() {
  const customers = new Map([[1, { id: 1, name: 'عمر فاروق', phone: '03001234567', credit_limit: '1000.00', is_active: true }]]);
  const orders = new Map();
  const customerPayments = [];
  let nextOrderId = 1;
  let nextPayId = 1;
  let openShiftId = 10;

  const computeBalance = (customerId) => {
    let ordTotal = 0;
    for (const o of orders.values()) {
      if (o.customer_id === customerId && o.payment_method === 'credit' && o.status !== 'cancelled') {
        ordTotal += Number(o.total);
      }
    }
    let payTotal = 0;
    for (const p of customerPayments) {
      if (p.customer_id === customerId && p.voided_at === null) {
        payTotal += Number(p.amount);
      }
    }
    return Math.round((ordTotal - payTotal) * 100) / 100;
  };

  const client = {
    async query(sql, params = []) {
      const text = String(sql).trim();
      if (text.includes('FROM menu_item_variants')) {
        return { rows: [{ id: 10, price: '500.00', variant_available: true, item_available: true, is_archived: false }] };
      }
      if (text.includes('FROM customers') && text.includes('FOR UPDATE')) {
        const c = customers.get(params[0]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (text.includes('SELECT next_order_no')) return { rows: [{ order_no: nextOrderId }] };
      if (text.startsWith('INSERT INTO orders')) {
        const id = nextOrderId++;
        orders.set(id, {
          id,
          order_no: id,
          customer_id: params[3],
          total: Number(params[13]),
          payment_method: params[14],
          payment_status: params[15],
          shift_id: params[19],
          customer_balance_after: params[20],
          status: 'placed',
        });
        return { rows: [{ id }] };
      }
      if (text.startsWith('INSERT INTO customer_payments')) {
        const pay = {
          id: nextPayId++,
          customer_id: params[0],
          amount: Number(params[1]),
          method: params[2],
          note: params[3],
          shift_id: params[4],
          created_by: params[5],
          order_id: params[6],
          voided_at: null,
          voided_by: null,
        };
        customerPayments.push(pay);
        return { rows: [pay] };
      }
      if (text.startsWith('INSERT INTO order_items') || text.startsWith('INSERT INTO print_jobs')) {
        return { rowCount: 1 };
      }
      if (text.includes('FROM orders WHERE id = $1 FOR UPDATE')) {
        const o = orders.get(params[0]);
        return { rows: o ? [{ ...o }] : [] };
      }
      if (text.includes('FROM customer_payments') && text.includes('WHERE order_id = $1 AND voided_at IS NULL')) {
        return { rows: customerPayments.filter((p) => p.order_id === params[0] && p.voided_at === null) };
      }
      if (text.startsWith('UPDATE customer_payments') && text.includes('SET voided_at = now()')) {
        for (const p of customerPayments) {
          if (p.order_id === params[1] && p.voided_at === null) {
            p.voided_at = new Date().toISOString();
            p.voided_by = params[0];
          }
        }
        return { rowCount: 1 };
      }
      if (text.includes('FROM print_jobs')) return { rows: [] };
      if (text.startsWith('UPDATE print_jobs')) return { rowCount: 1 };
      if (text.startsWith('UPDATE orders') && text.includes('cancelled_at = now()')) {
        const o = orders.get(params[3]);
        o.status = params[0];
        o.cancelled_shift_id = params[1];
        return { rowCount: 1 };
      }
      return { rows: [] };
    },
  };

  const router = createOrdersRouter({
    withTransactionFn: async (fn) => fn(client),
    getOrCreateOpenShiftFn: async () => openShiftId,
    getCustomerBalanceSummaryFn: async (_c, id) => ({ balance: computeBalance(id) }),
    getSettingsFn: async () => ({ tax_percent: '0', service_charge_percent: '0', delivery_charge: '0', allow_credit: 'true', auto_print: 'false' }),
    loadFullOrderFn: async (_c, id) => {
      const o = orders.get(id);
      const paidNow = customerPayments
        .filter((p) => p.order_id === id && p.voided_at === null)
        .reduce((s, p) => s + p.amount, 0);
      return {
        ...o,
        credit_paid_now: paidNow,
        credit_balance_due: Math.round((o.total - paidNow) * 100) / 100,
        customer_balance_current: o.payment_method === 'credit' ? computeBalance(o.customer_id) : null,
      };
    },
    wakePrintWorkerFn: () => {},
    writeAuditLogFn: async () => {},
    requireAuthMw: (req, _res, next) => {
      req.user = { id: req.headers['x-role'] === 'admin' ? 1 : 2, role: req.headers['x-role'] || 'cashier' };
      next();
    },
    requireRoleMw: () => (_req, _res, next) => next(),
  });

  const app = express();
  app.use(express.json());
  app.use('/api', router);
  return { app, customerPayments, computeBalance, setShift: (s) => { openShiftId = s; } };
}

test('paid_now partial Udhar validation, limit math, balance snapshot vs live, and cancel advance voiding', async () => {
  const { app, customerPayments, computeBalance, setShift } = createPartialCreditHarness();
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // paid_now on non-credit -> 400
    let res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_type: 'dine_in', payment_method: 'cash', paid_now: 100, paid_now_method: 'cash', items: [{ variant_id: 10, qty: 1 }] }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'paid_now is only allowed for credit orders');

    // paid_now without paid_now_method -> 400
    res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_type: 'dine_in', payment_method: 'credit', customer_id: 1, paid_now: 100, items: [{ variant_id: 10, qty: 1 }] }),
    });
    assert.equal(res.status, 400);

    // paid_now >= total -> 400
    res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_type: 'dine_in', payment_method: 'credit', customer_id: 1, paid_now: 500, paid_now_method: 'cash', items: [{ variant_id: 10, qty: 1 }] }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'paid_now must be less than the order total; use a normal paid order');

    // Order 1: total 1000, paid_now 300 cash -> balance_after = 700 (within 1000 limit!)
    res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_type: 'dine_in', payment_method: 'credit', customer_id: 1, paid_now: 300, paid_now_method: 'cash', items: [{ variant_id: 10, qty: 2 }] }),
    });
    assert.equal(res.status, 201);
    const o1 = await res.json();
    assert.equal(o1.credit_paid_now, 300);
    assert.equal(o1.credit_balance_due, 700);
    assert.equal(o1.customer_balance_after, 700);
    assert.equal(o1.customer_balance_current, 700);
    assert.equal(customerPayments.length, 1);
    assert.equal(customerPayments[0].order_id, o1.id);
    assert.equal(customerPayments[0].shift_id, 10);

    // Order 2: total 500, paid_now 200 online -> balance_after = 700 + 500 - 200 = 1000 (exact limit!)
    res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_type: 'dine_in', payment_method: 'credit', customer_id: 1, paid_now: 200, paid_now_method: 'online', items: [{ variant_id: 10, qty: 1 }] }),
    });
    assert.equal(res.status, 201);
    const o2 = await res.json();
    assert.equal(o2.customer_balance_after, 1000);
    assert.equal(o1.customer_balance_after, 700); // snapshot unchanged

    // Cancel o2 in shift 11 (cross-shift) -> voids linked payment, returns credit_advance_refunded: 200
    setShift(11);
    res = await fetch(`${baseUrl}/api/orders/${o2.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-role': 'admin' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(res.status, 200);
    const c2 = await res.json();
    assert.equal(c2.was_paid, false);
    assert.equal(c2.credit_advance_refunded, 200);
    assert.equal(computeBalance(1), 700);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Z-report math counts cross-shift voided credit advance in cancelling shift refunds without double-deducting same-shift void', () => {
  const z = calculateShiftZReport({
    openingCash: 1000,
    shiftOrders: [{ status: 'placed', payment_method: 'cash', payment_status: 'paid', total: 500 }],
    shiftPayments: [],
    voidedCrossShiftCreditPayments: [
      { amount: 300, method: 'cash' },
      { amount: 200, method: 'online' },
    ],
  });
  assert.equal(z.cashRefunds, 300);
  assert.equal(z.onlineRefunds, 200);
  assert.equal(z.expectedCash, 1200); // 1000 + 500 - 300
});
