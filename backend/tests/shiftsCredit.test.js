import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { calculateShiftZReport } from '../src/utils/zReportMath.js';
import { createShiftsRouter } from '../src/routes/shifts.js';

test('Z-report math handles credit sales only, cash/card/online recoveries, mixed shift, voided payments, and cross-shift recovery', () => {
  // Credit sale only: salesTotal includes it, drawer (expectedCash) unchanged
  const creditOnly = calculateShiftZReport({
    shiftOrders: [
      { id: 1, status: 'placed', payment_method: 'credit', payment_status: 'unpaid', total: '800.00', discount: '0.00' },
    ],
    cancelledOrdersInShift: [],
    shiftPayments: [],
    openingCash: 1000,
  });
  assert.equal(creditOnly.salesTotal, 800);
  assert.equal(creditOnly.creditSales, 800);
  assert.equal(creditOnly.cashSalesGross, 0);
  assert.equal(creditOnly.expectedCash, 1000);

  // Mixed shift: cash order (500) + credit order (800) + cash recovery (300) + card recovery (200) + online recovery (150) + voided cash recovery (999)
  const mixed = calculateShiftZReport({
    shiftOrders: [
      { id: 1, status: 'completed', payment_method: 'cash', payment_status: 'paid', total: '500.00', discount: '0.00' },
      { id: 2, status: 'placed', payment_method: 'credit', payment_status: 'unpaid', total: '800.00', discount: '0.00' },
      { id: 3, status: 'cancelled', payment_method: 'credit', payment_status: 'unpaid', total: '400.00', discount: '0.00' },
    ],
    cancelledOrdersInShift: [],
    shiftPayments: [
      { id: 1, amount: '300.00', method: 'cash', voided_at: null },
      { id: 2, amount: '200.00', method: 'card', voided_at: null },
      { id: 3, amount: '150.00', method: 'online', voided_at: null },
      { id: 4, amount: '999.00', method: 'cash', voided_at: '2026-12-11T10:00:00Z' },
    ],
    openingCash: 1000,
  });
  assert.equal(mixed.salesTotal, 1300);
  assert.equal(mixed.creditSales, 800);
  assert.equal(mixed.cashSalesGross, 500);
  assert.equal(mixed.creditRecoveriesCash, 300);
  assert.equal(mixed.creditRecoveriesCard, 200);
  assert.equal(mixed.creditRecoveriesOnline, 150);
  assert.equal(mixed.creditRecoveriesTotal, 650);
  assert.equal(mixed.expectedCash, 1800); // 1000 + 500 + 300

  // Cross-shift recovery: no new credit sales in Shift 2, but Rs 500 collected in Shift 2
  const crossShift = calculateShiftZReport({
    shiftOrders: [],
    cancelledOrdersInShift: [],
    shiftPayments: [{ id: 5, amount: '500.00', method: 'cash', voided_at: null }],
    openingCash: 2000,
  });
  assert.equal(crossShift.salesTotal, 0);
  assert.equal(crossShift.creditSales, 0);
  assert.equal(crossShift.creditRecoveriesCash, 500);
  assert.equal(crossShift.expectedCash, 2500);
});

test('GET /shifts/preview matches POST /shifts/close and GET /shifts defaults new Udhar fields to 0 on old shifts', async () => {
  const openShift = {
    id: 20,
    opened_at: '2026-12-11T09:00:00Z',
    closed_at: null,
    opened_by: 1,
    opening_cash: '1000.00',
    status: 'open',
    notes: null,
  };
  const oldClosedShift = {
    id: 10,
    opened_at: '2026-12-01T09:00:00Z',
    closed_at: '2026-12-01T23:00:00Z',
    opening_cash: '500.00',
    closing_cash: '1500.00',
    status: 'closed',
    sales_total: '1000.00',
    cash_sales: '1000.00',
    card_sales: '0.00',
    online_sales: '0.00',
    refunds_total: '0.00',
    discounts_total: '0.00',
    orders_count: 2,
    cancelled_count: 0,
    expected_cash: '1500.00',
    variance: '0.00',
    summary: { salesTotal: 1000, cashSalesGross: 1000, expectedCash: 1500 },
  };

  const fakeClient = {
    async query(sql) {
      if (sql.includes("FROM shifts WHERE status = 'open'")) {
        return { rows: openShift.status === 'open' ? [{ ...openShift }] : [] };
      }
      if (sql.includes('FROM orders') && sql.includes('WHERE shift_id = $1')) {
        return {
          rows: [
            { id: 1, status: 'placed', payment_method: 'credit', payment_status: 'unpaid', total: '700.00', discount: '0.00' },
          ],
        };
      }
      if (sql.includes('FROM orders') && sql.includes("status = 'cancelled'")) {
        return { rows: [] };
      }
      if (sql.includes('JOIN orders o ON o.id = p.order_id')) {
        return { rows: [] };
      }
      if (sql.includes('FROM customer_payments')) {
        return {
          rows: [
            { id: 1, amount: '250.00', method: 'cash', voided_at: null },
            { id: 2, amount: '100.00', method: 'online', voided_at: null },
          ],
        };
      }
      if (sql.startsWith('UPDATE shifts')) {
        openShift.status = 'closed';
        return {
          rows: [
            {
              ...openShift,
              closing_cash: '1250.00',
              sales_total: '700.00',
              cash_sales: '0.00',
              card_sales: '0.00',
              online_sales: '0.00',
              refunds_total: '0.00',
              discounts_total: '0.00',
              orders_count: 1,
              cancelled_count: 0,
              expected_cash: '1250.00',
              variance: '0.00',
            },
          ],
        };
      }
      if (sql.includes('FROM shifts ORDER BY id DESC')) {
        return { rows: [oldClosedShift] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createShiftsRouter({
      queryFn: (sql, params) => fakeClient.query(sql, params),
      withTransactionFn: (fn) => fn(fakeClient),
      requireAuthMw: (req, _res, next) => {
        req.user = { id: 1, name: 'Admin', role: 'admin' };
        next();
      },
      requireRoleMw: () => (_req, _res, next) => next(),
      getSettingsFn: async () => ({ restaurant_name: 'Khan Dera' }),
      printSlipFn: async () => 'file://z.txt',
      writeAuditLogFn: async () => {},
    })
  );

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}/api`;

    const prev = await (await fetch(`${base}/shifts/preview`)).json();
    assert.equal(prev.openShift.credit_sales, 700);
    assert.equal(prev.openShift.credit_recoveries_cash, 250);
    assert.equal(prev.openShift.credit_recoveries_online, 100);
    assert.equal(prev.openShift.expected_cash, 1250);

    const closed = await (
      await fetch(`${base}/shifts/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ closing_cash: 1250 }),
      })
    ).json();
    assert.equal(closed.shift.credit_sales, prev.summary.creditSales);
    assert.equal(closed.shift.credit_recoveries_cash, prev.summary.creditRecoveriesCash);
    assert.equal(closed.shift.credit_recoveries_online, prev.summary.creditRecoveriesOnline);
    assert.equal(closed.summary.expectedCash, prev.summary.expectedCash);

    const list = await (await fetch(`${base}/shifts`)).json();
    assert.equal(list[0].credit_sales, 0);
    assert.equal(list[0].credit_recoveries_cash, 0);
    assert.equal(list[0].credit_recoveries_card, 0);
    assert.equal(list[0].credit_recoveries_online, 0);
    assert.equal(list[0].credit_recoveries_total, 0);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
