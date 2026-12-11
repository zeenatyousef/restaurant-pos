import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { requireRole } from '../src/middleware/auth.js';
import { createReportsRouter } from '../src/routes/reports.js';

function createReportsTestServer() {
  const capturedQueries = [];

  const app = express();
  app.use(
    '/api',
    createReportsRouter({
      queryFn: async (sql, params) => {
        capturedQueries.push({ sql, params });
        if (sql.includes('FROM orders') && sql.includes('payment_method = $3')) {
          return { rows: [{ day: '2026-12-11', orders: 2, sales: '1500.00' }] };
        }
        if (sql.includes('FROM order_items oi') && sql.includes('o.payment_method = $3')) {
          return { rows: [{ item_name: 'Karahi', variant_name: 'Full', qty: 2, amount: '1500.00' }] };
        }
        if (sql.includes('FROM v_daily_purchases')) {
          return { rows: [] };
        }
        if (sql.includes('FROM customers c') && sql.includes('HAVING') === false && sql.includes('balance DESC')) {
          return {
            rows: [
              {
                id: 1,
                name: 'Tariq Mahmood',
                phone: '03001234567',
                credit_limit: '5000.00',
                is_active: true,
                credit_orders_total: '2000.00',
                payments_total: '500.00',
                balance: '1500.00',
                oldest_credit_order_date: '2026-12-01',
                last_payment_date: '2026-12-10',
              },
            ],
          };
        }
        if (sql.includes("AS entry_type") && sql.includes("FROM customer_payments p")) {
          return {
            rows: [
              {
                entry_date: '2026-12-01',
                entry_type: 'credit_order',
                reference_id: 11,
                order_no: 4,
                customer_id: 1,
                customer_name: 'Tariq Mahmood',
                customer_phone: '03001234567',
                method: 'credit',
                amount: '2000.00',
                status: 'placed',
                note: null,
                created_by: 'Cashier',
              },
              {
                entry_date: '2026-12-10',
                entry_type: 'payment',
                reference_id: 7,
                order_no: null,
                customer_id: 1,
                customer_name: 'Tariq Mahmood',
                customer_phone: '03001234567',
                method: 'cash',
                amount: '500.00',
                status: 'posted',
                note: 'Cash recovery',
                created_by: 'Admin',
              },
            ],
          };
        }
        return { rows: [] };
      },
      requireAuthMw: (req, _res, next) => {
        const role = req.headers['x-role'] || 'admin';
        req.user = { id: 1, role };
        next();
      },
      requireRoleMw: requireRole,
    })
  );

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        capturedQueries,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('GET /reports/sales?payment_method=credit, GET /reports/credit, and /reports/export?type=credit_ledger work and enforce admin RBAC', async () => {
  const srv = await createReportsTestServer();
  try {
    // Cashier rejected -> 403
    const cashierRes = await fetch(`${srv.baseUrl}/api/reports/credit`, {
      headers: { 'x-role': 'cashier' },
    });
    assert.equal(cashierRes.status, 403);

    // Invalid as_of -> 400
    const badDate = await fetch(`${srv.baseUrl}/api/reports/credit?as_of=2026-13-45`, {
      headers: { 'x-role': 'admin' },
    });
    assert.equal(badDate.status, 400);

    // GET /reports/credit with as_of -> 200
    const credRes = await fetch(`${srv.baseUrl}/api/reports/credit?as_of=2026-12-11`, {
      headers: { 'x-role': 'admin' },
    });
    assert.equal(credRes.status, 200);
    const credBody = await credRes.json();
    assert.equal(credBody.as_of, '2026-12-11');
    assert.equal(credBody.outstanding_total, 1500);
    assert.equal(credBody.customers_count, 1);
    assert.equal(credBody.customers[0].balance, 1500);
    assert.equal(credBody.customers[0].oldest_credit_order_date, '2026-12-01');
    assert.equal(credBody.customers[0].last_payment_date, '2026-12-10');

    // GET /reports/sales?payment_method=credit -> 200
    const salesCred = await fetch(`${srv.baseUrl}/api/reports/sales?from=2026-12-01&to=2026-12-11&payment_method=credit`, {
      headers: { 'x-role': 'admin' },
    });
    assert.equal(salesCred.status, 200);
    const salesBody = await salesCred.json();
    assert.equal(salesBody.daily_sales[0].sales, 1500);

    // GET /reports/export?type=credit_ledger -> UTF-8 BOM CSV
    const csvRes = await fetch(`${srv.baseUrl}/api/reports/export?type=credit_ledger&from=2026-12-01&to=2026-12-11`, {
      headers: { 'x-role': 'admin' },
    });
    assert.equal(csvRes.status, 200);
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    assert.equal(csvBuf[0], 0xef);
    assert.equal(csvBuf[1], 0xbb);
    assert.equal(csvBuf[2], 0xbf);
    const csvText = csvBuf.toString('utf8');
    assert.ok(csvText.includes('credit_order'));
    assert.ok(csvText.includes('Tariq Mahmood'));
    assert.ok(csvText.includes('Cash recovery'));
  } finally {
    await srv.close();
  }
});
