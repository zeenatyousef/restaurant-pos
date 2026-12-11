import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { requireRole } from '../src/middleware/auth.js';
import { createCustomersRouter } from '../src/routes/customers.js';

function createCustomerTestServer() {
  const customers = new Map();
  const orders = [];
  const payments = [];
  const auditLogs = [];
  let nextCustomerId = 1;
  let nextPaymentId = 1;
  let openShiftId = 10;

  function computeBalance(customerId) {
    const ordSum = orders
      .filter((o) => o.customer_id === customerId && o.payment_method === 'credit' && o.status !== 'cancelled')
      .reduce((s, o) => s + Number(o.total), 0);
    const paySum = payments
      .filter((p) => p.customer_id === customerId && p.voided_at === null)
      .reduce((s, p) => s + Number(p.amount), 0);
    return {
      credit_orders_total: Math.round(ordSum * 100) / 100,
      payments_total: Math.round(paySum * 100) / 100,
      balance: Math.round((ordSum - paySum) * 100) / 100,
    };
  }

  const fakeClient = {
    async query(sql, params = []) {
      if (sql.includes('FROM customers c') && sql.includes('ORDER BY balance DESC')) {
        const list = [...customers.values()]
          .filter((c) => {
            if (sql.includes('c.is_active = $')) {
              const activeVal = params.find((p) => typeof p === 'boolean');
              if (c.is_active !== activeVal) return false;
            }
            if (sql.includes('c.name ILIKE')) {
              const qVal = String(params.find((p) => typeof p === 'string' && p.startsWith('%'))).slice(1, -1).toLowerCase();
              if (!c.name.toLowerCase().includes(qVal) && !c.phone.toLowerCase().includes(qVal)) return false;
            }
            return true;
          })
          .map((c) => ({ ...c, ...computeBalance(c.id) }))
          .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name) || a.id - b.id);
        return { rows: list };
      }
      if (sql.startsWith('INSERT INTO customers')) {
        const [name, phone, creditLimit, createdBy] = params;
        for (const c of customers.values()) {
          if (c.is_active && c.phone === phone) {
            const err = new Error('duplicate phone');
            err.code = '23505';
            throw err;
          }
        }
        const row = {
          id: nextCustomerId++,
          name,
          phone,
          credit_limit: creditLimit,
          is_active: true,
          created_at: new Date().toISOString(),
          created_by: createdBy,
        };
        customers.set(row.id, row);
        return { rows: [{ ...row }] };
      }
      if (sql.includes('FROM customers WHERE id = $1')) {
        const row = customers.get(params[0]);
        return { rows: row ? [{ ...row }] : [] };
      }
      if (sql.startsWith('UPDATE customers')) {
        const [name, phone, creditLimit, isActive, id] = params;
        for (const c of customers.values()) {
          if (c.id !== id && isActive && c.is_active && c.phone === phone) {
            const err = new Error('duplicate phone');
            err.code = '23505';
            throw err;
          }
        }
        const existing = customers.get(id);
        Object.assign(existing, { name, phone, credit_limit: creditLimit, is_active: isActive });
        return { rows: [{ ...existing }] };
      }
      if (sql.includes('FROM orders') && sql.includes('payment_method = \'credit\'') && !sql.includes('SUM(total)')) {
        return {
          rows: orders
            .filter((o) => o.customer_id === params[0] && o.payment_method === 'credit')
            .map((o) => ({ ...o })),
        };
      }
      if (sql.includes('FROM customer_payments p')) {
        return {
          rows: payments
            .filter((p) => p.customer_id === params[0])
            .map((p) => ({ ...p, created_by_name: 'Staff', voided_by_name: p.voided_by ? 'Admin' : null })),
        };
      }
      if (sql.startsWith('INSERT INTO customer_payments')) {
        const [customerId, amount, method, note, shiftId, createdBy] = params;
        const p = {
          id: nextPaymentId++,
          customer_id: customerId,
          amount: String(amount.toFixed(2)),
          method,
          note,
          shift_id: shiftId,
          created_by: createdBy,
          created_at: new Date().toISOString(),
          voided_at: null,
          voided_by: null,
        };
        payments.push(p);
        return { rows: [{ ...p }] };
      }
      if (sql.includes('FROM customer_payments') && sql.includes('WHERE id = $1 FOR UPDATE')) {
        const p = payments.find((x) => x.id === params[0]);
        return { rows: p ? [{ ...p }] : [] };
      }
      if (sql.includes("FROM shifts WHERE status = 'open'")) {
        return { rows: openShiftId ? [{ id: openShiftId }] : [] };
      }
      if (sql.startsWith('UPDATE customer_payments')) {
        const [voidedBy, id] = params;
        const p = payments.find((x) => x.id === id);
        p.voided_at = new Date().toISOString();
        p.voided_by = voidedBy;
        return { rows: [{ ...p }] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createCustomersRouter({
      queryFn: (sql, params) => fakeClient.query(sql, params),
      withTransactionFn: (fn) => fn(fakeClient),
      getOrCreateOpenShiftFn: async () => openShiftId,
      getCustomerBalanceSummaryFn: async (_c, id) => computeBalance(id),
      requireAuthMw: (req, _res, next) => {
        const role = req.headers['x-role'] || 'cashier';
        req.user = { id: role === 'admin' ? 1 : 2, role };
        next();
      },
      requireRoleMw: requireRole,
      writeAuditLogFn: async (_c, entry) => {
        auditLogs.push(entry);
      },
    })
  );

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        orders,
        payments,
        auditLogs,
        setOpenShiftId(id) {
          openShiftId = id;
        },
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

async function apiReq(baseUrl, path, { method = 'GET', role = 'cashier', body } = {}) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-role': role },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

test('Customers & Udhar payments enforce RBAC, input bounds, balance math, overpayment 400, Urdu names, and shift void rules', async () => {
  const srv = await createCustomerTestServer();
  try {
    // RBAC: cashier cannot set credit_limit -> 400
    let r = await apiReq(srv.baseUrl, '/customers', {
      method: 'POST',
      role: 'cashier',
      body: { name: 'Ali Khan', phone: '03001112233', credit_limit: 5000 },
    });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Only admin can set a credit limit');

    // RBAC: cashier can create customer with name + phone (credit_limit null) -> 201
    r = await apiReq(srv.baseUrl, '/customers', {
      method: 'POST',
      role: 'cashier',
      body: { name: 'Cashier Walkin', phone: '03009998877' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.credit_limit, null);
    assert.equal(r.body.created_by, 2);

    // Input limits on POST /customers
    r = await apiReq(srv.baseUrl, '/customers', {
      method: 'POST',
      role: 'admin',
      body: { name: 'A'.repeat(121), phone: '03001112233' },
    });
    assert.equal(r.status, 400);

    r = await apiReq(srv.baseUrl, '/customers', {
      method: 'POST',
      role: 'admin',
      body: { name: 'Ali', phone: '123' },
    });
    assert.equal(r.status, 400);

    r = await apiReq(srv.baseUrl, '/customers', {
      method: 'POST',
      role: 'admin',
      body: { name: 'Ali', phone: '0300abc1234' },
    });
    assert.equal(r.status, 400);

    // Admin creates active customer with Urdu name + limit 5000 -> 201
    r = await apiReq(srv.baseUrl, '/customers', {
      method: 'POST',
      role: 'admin',
      body: { name: 'طارق محمود', phone: '+92 300-1112233', credit_limit: 5000 },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.name, 'طارق محمود');
    assert.equal(r.body.balance, 0);
    const custId = r.body.id;

    // Duplicate active phone -> 409
    r = await apiReq(srv.baseUrl, '/customers', {
      method: 'POST',
      role: 'admin',
      body: { name: 'Other', phone: '+92 300-1112233' },
    });
    assert.equal(r.status, 409);

    // Simulate two credit orders (total 1500 + 500 = 2000) and one cancelled (excluded)
    srv.orders.push(
      { id: 1, customer_id: custId, payment_method: 'credit', status: 'placed', total: '1500.00', order_no: 1, order_date: '2026-12-11', created_at: '2026-12-11T10:00:00Z' },
      { id: 2, customer_id: custId, payment_method: 'credit', status: 'completed', total: '500.00', order_no: 2, order_date: '2026-12-11', created_at: '2026-12-11T10:05:00Z' },
      { id: 3, customer_id: custId, payment_method: 'credit', status: 'cancelled', total: '999.00', order_no: 3, order_date: '2026-12-11', created_at: '2026-12-11T10:10:00Z' }
    );

    // Cashier can list and view statement
    r = await apiReq(srv.baseUrl, '/customers?active=true&q=300', { role: 'cashier' });
    assert.equal(r.status, 200);
    assert.equal(r.body.length, 2);
    assert.equal(r.body[0].balance, 2000);

    const stmt = await apiReq(srv.baseUrl, `/customers/${custId}`, { role: 'cashier' });
    assert.equal(stmt.status, 200);
    assert.equal(stmt.body.balance, 2000);
    assert.equal(stmt.body.credit_orders.length, 3);

    // Cashier cannot PATCH customer -> 403
    r = await apiReq(srv.baseUrl, `/customers/${custId}`, {
      method: 'PATCH',
      role: 'cashier',
      body: { credit_limit: 10000 },
    });
    assert.equal(r.status, 403);

    // Payment validation: amount <= 0, > 10000000, note > 200, overpayment -> 400
    r = await apiReq(srv.baseUrl, `/customers/${custId}/payments`, {
      method: 'POST',
      role: 'cashier',
      body: { amount: 0, method: 'cash' },
    });
    assert.equal(r.status, 400);

    r = await apiReq(srv.baseUrl, `/customers/${custId}/payments`, {
      method: 'POST',
      role: 'cashier',
      body: { amount: 500, method: 'cash', note: 'n'.repeat(201) },
    });
    assert.equal(r.status, 400);

    r = await apiReq(srv.baseUrl, `/customers/${custId}/payments`, {
      method: 'POST',
      role: 'cashier',
      body: { amount: 2000.01, method: 'cash' },
    });
    assert.equal(r.status, 400);

    // Partial payments across methods (cash 700 + card 300)
    r = await apiReq(srv.baseUrl, `/customers/${custId}/payments`, {
      method: 'POST',
      role: 'cashier',
      body: { amount: 700, method: 'cash', note: 'Part 1' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.balance_after, 1300);
    const pay1Id = r.body.payment.id;

    r = await apiReq(srv.baseUrl, `/customers/${custId}/payments`, {
      method: 'POST',
      role: 'cashier',
      body: { amount: 300, method: 'card', note: 'Part 2' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.balance_after, 1000);
    const pay2Id = r.body.payment.id;

    // Cashier cannot void -> 403
    r = await apiReq(srv.baseUrl, `/customers/payments/${pay1Id}/void`, {
      method: 'POST',
      role: 'cashier',
    });
    assert.equal(r.status, 403);

    // Admin voids pay1 in same open shift -> 200, balance returns to 1700
    r = await apiReq(srv.baseUrl, `/customers/payments/${pay1Id}/void`, {
      method: 'POST',
      role: 'admin',
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.balance_after, 1700);

    // Deactivate customer with non-zero balance allowed -> 200; remaining balance still collectable
    r = await apiReq(srv.baseUrl, `/customers/${custId}`, {
      method: 'PATCH',
      role: 'admin',
      body: { is_active: false },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.is_active, false);
    assert.equal(r.body.balance, 1700);

    r = await apiReq(srv.baseUrl, `/customers/${custId}/payments`, {
      method: 'POST',
      role: 'cashier',
      body: { amount: 500, method: 'online' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.balance_after, 1200);

    // Shift closes & new shift opens (shift 11): voiding pay2 (shift 10) -> 400 'Payment belongs to a closed shift'
    srv.setOpenShiftId(11);
    r = await apiReq(srv.baseUrl, `/customers/payments/${pay2Id}/void`, {
      method: 'POST',
      role: 'admin',
    });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Payment belongs to a closed shift');

    // Audit rows written for create, update/deactivate, payment, void
    const actions = srv.auditLogs.map((a) => a.action);
    assert.ok(actions.includes('customer.create'));
    assert.ok(actions.includes('customer.deactivate'));
    assert.ok(actions.includes('customer_payment.create'));
    assert.ok(actions.includes('customer_payment.void'));
  } finally {
    await srv.close();
  }
});
