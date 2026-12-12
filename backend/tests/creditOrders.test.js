import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { requireRole } from '../src/middleware/auth.js';
import { createOrdersRouter } from '../src/routes/orders.js';

function createCreditOrderTestServer() {
  const customers = new Map([
    [1, { id: 1, name: 'Tariq Mahmood', phone: '03001234567', credit_limit: '1000.00', is_active: true }],
    [2, { id: 2, name: 'Inactive Customer', phone: '03009998877', credit_limit: null, is_active: false }],
    [3, { id: 3, name: 'Unlimited Customer', phone: '03005554433', credit_limit: '0.00', is_active: true }],
  ]);
  const orders = new Map();
  const auditLogs = [];
  let nextOrderId = 1;

  function computeBalance(custId) {
    let sum = 0;
    for (const o of orders.values()) {
      if (o.customer_id === custId && o.payment_method === 'credit' && o.status !== 'cancelled') {
        sum += Number(o.total);
      }
    }
    return {
      credit_orders_total: Math.round(sum * 100) / 100,
      payments_total: 0,
      balance: Math.round(sum * 100) / 100,
    };
  }

  const fakeClient = {
    async query(sql, params = []) {
      if (sql.includes('FROM menu_item_variants v')) {
        return {
          rows: [
            {
              id: params[0],
              variant_name: 'Regular',
              price: '600.00',
              variant_available: true,
              name_en: 'Karahi',
              item_available: true,
              is_archived: false,
            },
          ],
        };
      }
      if (sql.includes('next_order_no')) {
        return { rows: [{ order_no: nextOrderId }] };
      }
      if (sql.includes('FROM customers') && sql.includes('WHERE id = $1')) {
        const c = customers.get(params[0]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (sql.startsWith('INSERT INTO orders')) {
        const id = nextOrderId++;
        const row = {
          id,
          order_no: params[0],
          order_type: params[1],
          table_no: params[2],
          customer_id: params[3],
          customer_name: params[4],
          customer_phone: params[5],
          delivery_address: params[6],
          subtotal: params[7],
          total: params[13],
          payment_method: params[14],
          payment_status: params[15],
          amount_received: params[18],
          shift_id: params[19],
          status: 'placed',
          items: [],
        };
        orders.set(id, row);
        return { rows: [{ id }] };
      }
      if (sql.startsWith('INSERT INTO order_items')) {
        orders.get(params[0]).items.push({ qty: params[5], unit_price: params[6] });
        return { rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO print_jobs')) {
        return { rowCount: 2 };
      }
      if (sql.includes('FROM orders WHERE id = $1 FOR UPDATE')) {
        const o = orders.get(params[0]);
        return { rows: o ? [{ ...o }] : [] };
      }
      if (sql.startsWith('UPDATE orders') && sql.includes('cancelled_at = now()')) {
        const [nextStatus, cancelledShiftId, cancelReason, id] = params;
        const o = orders.get(id);
        o.status = nextStatus;
        o.cancelled_shift_id = cancelledShiftId;
        o.cancellation_reason = cancelReason;
        return { rowCount: 1 };
      }
      if (sql.includes('FROM print_jobs') || sql.includes('FROM customer_payments')) {
        return { rows: [] };
      }
      if (sql.startsWith('UPDATE print_jobs') || sql.startsWith('INSERT INTO print_jobs')) {
        return { rowCount: 1 };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createOrdersRouter({
      withTransactionFn: (fn) => fn(fakeClient),
      getOrCreateOpenShiftFn: async () => 5,
      getCustomerBalanceSummaryFn: async (_c, custId) => computeBalance(custId),
      requireAuthMw: (req, _res, next) => {
        const role = req.headers['x-role'] || 'cashier';
        req.user = { id: role === 'admin' ? 1 : 2, role };
        next();
      },
      requireRoleMw: requireRole,
      wakePrintWorkerFn: () => {},
      loadFullOrderFn: async (_c, id) => {
        const o = orders.get(id);
        const cust = o.customer_id ? customers.get(o.customer_id) : null;
        return {
          ...o,
          customer_name: cust ? cust.name : o.customer_name,
        };
      },
      getSettingsFn: async () => ({
        tax_percent: '0',
        service_charge_percent: '0',
        delivery_charge: '0',
        allow_credit: 'true',
      }),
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
        customers,
        auditLogs,
        computeBalance,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

async function req(baseUrl, path, { method = 'POST', role = 'cashier', body } = {}) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-role': role },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('Credit orders enforce customer validation, credit limit, payment PATCH rules, cancel balance drop, and audit logs', async () => {
  const srv = await createCreditOrderTestServer();
  try {
    // Missing, unknown, inactive customer_id -> 400
    let r = await req(srv.baseUrl, '/orders', {
      body: { order_type: 'takeaway', payment_method: 'credit', items: [{ variant_id: 1, qty: 1 }] },
    });
    assert.equal(r.status, 400);

    r = await req(srv.baseUrl, '/orders', {
      body: { order_type: 'takeaway', payment_method: 'credit', customer_id: 999, items: [{ variant_id: 1, qty: 1 }] },
    });
    assert.equal(r.status, 400);

    r = await req(srv.baseUrl, '/orders', {
      body: { order_type: 'takeaway', payment_method: 'credit', customer_id: 2, items: [{ variant_id: 1, qty: 1 }] },
    });
    assert.equal(r.status, 400);

    // Non-credit order cannot send customer_id -> 400
    r = await req(srv.baseUrl, '/orders', {
      body: { order_type: 'takeaway', payment_method: 'cash', customer_id: 1, items: [{ variant_id: 1, qty: 1 }] },
    });
    assert.equal(r.status, 400);

    // Valid credit order Rs 600 (within limit 1000), ignoring amount_received -> saved unpaid, amount_received null, customer_name joined
    r = await req(srv.baseUrl, '/orders', {
      body: {
        order_type: 'dine_in',
        table_no: '4',
        payment_method: 'credit',
        customer_id: 1,
        amount_received: 600,
        items: [{ variant_id: 1, qty: 1 }],
      },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.payment_method, 'credit');
    assert.equal(r.body.payment_status, 'unpaid');
    assert.equal(r.body.amount_received, null);
    assert.equal(r.body.customer_id, 1);
    assert.equal(r.body.customer_name, 'Tariq Mahmood');
    assert.equal(srv.computeBalance(1).balance, 600);
    const creditOrderId = r.body.id;

    // Second credit order Rs 600 would push balance to 1200 > 1000 -> 400
    r = await req(srv.baseUrl, '/orders', {
      body: { order_type: 'takeaway', payment_method: 'credit', customer_id: 1, items: [{ variant_id: 1, qty: 1 }] },
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /Credit limit exceeded/i);

    // credit_limit 0 means unlimited
    r = await req(srv.baseUrl, '/orders', {
      body: { order_type: 'takeaway', payment_method: 'credit', customer_id: 3, items: [{ variant_id: 1, qty: 3 }] },
    });
    assert.equal(r.status, 201);

    // PATCH /orders/:id/payment rejected for credit order (admin and cashier) -> 400
    for (const role of ['cashier', 'admin']) {
      r = await req(srv.baseUrl, `/orders/${creditOrderId}/payment`, {
        method: 'PATCH',
        role,
        body: { payment_method: 'cash', payment_status: 'paid' },
      });
      assert.equal(r.status, 400);
      assert.equal(r.body.error, 'Credit orders are settled through customer payments');
    }

    // Cannot switch an unpaid non-credit order to 'credit' via PATCH /orders/:id/payment -> 400
    const unpaidOrd = await req(srv.baseUrl, '/orders', {
      body: { order_type: 'takeaway', items: [{ variant_id: 1, qty: 1 }] },
    });
    assert.equal(unpaidOrd.status, 201);
    r = await req(srv.baseUrl, `/orders/${unpaidOrd.body.id}/payment`, {
      method: 'PATCH',
      role: 'admin',
      body: { payment_method: 'credit', payment_status: 'unpaid' },
    });
    assert.equal(r.status, 400);

    // Cancelling credit order (admin only): was_paid=false, balance drops to 0
    r = await req(srv.baseUrl, `/orders/${creditOrderId}/status`, {
      method: 'PATCH',
      role: 'cashier',
      body: { status: 'cancelled' },
    });
    assert.equal(r.status, 403);

    r = await req(srv.baseUrl, `/orders/${creditOrderId}/status`, {
      method: 'PATCH',
      role: 'admin',
      body: { status: 'cancelled', reason: 'Wrong entry' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.was_paid, false);
    assert.equal(srv.computeBalance(1).balance, 0);

    assert.ok(srv.auditLogs.some((a) => a.action === 'order.credit'));
  } finally {
    await srv.close();
  }
});
