import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createOrdersRouter } from '../src/routes/orders.js';
import { loadFullOrders } from '../src/services/orders.js';

function createManualPrintHarness() {
  const orders = new Map();
  const printJobs = [];
  let nextOrderId = 1;
  let nextJobId = 1;
  let autoPrintSetting = 'true';
  let wakeCount = 0;

  const client = {
    async query(sql, params = []) {
      const text = String(sql).trim();
      if (text.includes('FROM menu_item_variants')) {
        return {
          rows: [{ id: 10, price: '500.00', variant_available: true, item_available: true, is_archived: false }],
        };
      }
      if (text.includes('SELECT next_order_no')) {
        return { rows: [{ order_no: nextOrderId }] };
      }
      if (text.startsWith('INSERT INTO orders')) {
        const id = nextOrderId++;
        orders.set(id, {
          id,
          order_date: '2026-12-12',
          order_no: id,
          serial_no: 100 + id,
          order_type: params[0],
          table_no: params[1],
          customer_id: null,
          customer_name: params[4],
          customer_phone: params[5],
          delivery_address: params[6],
          status: 'placed',
          subtotal: params[7],
          discount: params[8],
          tax_percent: params[9],
          tax_amount: params[10],
          service_charge: params[11],
          delivery_charge: params[12],
          total: params[13],
          payment_method: params[14],
          payment_status: params[15],
          amount_received: params[18],
          shift_id: params[19],
          notes: params[21],
          cancellation_reason: null,
          cancelled_at: null,
          cancelled_shift_id: null,
          created_by: params[20],
          cashier_name: 'Cashier',
          created_at: new Date().toISOString(),
        });
        return { rows: [{ id }] };
      }
      if (text.startsWith('INSERT INTO order_items')) return { rowCount: 1 };
      if (text.startsWith('INSERT INTO print_jobs') && text.includes("VALUES ($1, 'cashier', 'pending'), ($1, 'kitchen', 'pending')")) {
        printJobs.push(
          { id: nextJobId++, order_id: params[0], printer: 'cashier', job_type: 'order', is_reprint: false, status: 'pending', retries: 0, last_error: null, created_at: new Date().toISOString(), printed_at: null },
          { id: nextJobId++, order_id: params[0], printer: 'kitchen', job_type: 'order', is_reprint: false, status: 'pending', retries: 0, last_error: null, created_at: new Date().toISOString(), printed_at: null }
        );
        return { rowCount: 2 };
      }
      if (text.startsWith('INSERT INTO print_jobs') && text.includes("'order', $3, 'pending'")) {
        const job = {
          id: nextJobId++,
          order_id: params[0],
          printer: params[1],
          job_type: 'order',
          is_reprint: params[2],
          status: 'pending',
          retries: 0,
          last_error: null,
          created_at: new Date().toISOString(),
          printed_at: null,
        };
        printJobs.push(job);
        return { rows: [job] };
      }
      if (text.startsWith('INSERT INTO print_jobs') && text.includes("'kitchen', 'cancel', 'pending'")) {
        const job = {
          id: nextJobId++,
          order_id: params[0],
          printer: 'kitchen',
          job_type: 'cancel',
          is_reprint: false,
          status: 'pending',
          retries: 0,
          last_error: null,
          created_at: new Date().toISOString(),
          printed_at: null,
        };
        printJobs.push(job);
        return { rows: [job] };
      }
      if (text.includes('SELECT id, order_no, status FROM orders WHERE id = $1')) {
        const o = orders.get(params[0]);
        return { rows: o ? [{ id: o.id, order_no: o.order_no, status: o.status }] : [] };
      }
      if (text.includes('FROM orders WHERE id = $1 FOR UPDATE')) {
        const o = orders.get(params[0]);
        return { rows: o ? [{ ...o }] : [] };
      }
      if (text.includes("status IN ('pending', 'printing')")) {
        const active = printJobs
          .filter((j) => j.order_id === params[0] && j.printer === params[1] && j.job_type === 'order' && ['pending', 'printing'].includes(j.status))
          .sort((a, b) => b.id - a.id);
        return { rows: active.slice(0, 1) };
      }
      if (text.includes("status = 'printed'")) {
        const printed = printJobs.filter((j) => j.order_id === params[0] && j.printer === params[1] && j.job_type === 'order' && j.status === 'printed');
        return { rows: printed.length > 0 ? [{ '?column?': 1 }] : [] };
      }
      if (text.includes("printer = 'kitchen' AND job_type = 'order' AND status IN ('printed', 'printing')")) {
        const printed = printJobs.filter((j) => j.order_id === params[0] && j.printer === 'kitchen' && j.job_type === 'order' && ['printed', 'printing'].includes(j.status));
        return { rows: printed.length > 0 ? [{ '?column?': 1 }] : [] };
      }
      if (text.startsWith('UPDATE print_jobs')) {
        for (const j of printJobs) {
          if (j.order_id === params[0] && j.job_type === 'order' && ['pending', 'failed'].includes(j.status)) {
            j.status = 'cancelled';
            j.last_error = 'order cancelled';
          }
        }
        return { rowCount: 1 };
      }
      if (text.startsWith('UPDATE orders') && text.includes('cancelled_at = now()')) {
        const o = orders.get(params[3]);
        o.status = params[0];
        o.cancelled_shift_id = params[1];
        o.cancellation_reason = params[2];
        return { rowCount: 1 };
      }
      if (text.includes('FROM orders o')) {
        const ids = params[0];
        return { rows: ids.map((id) => orders.get(id)).filter(Boolean) };
      }
      if (text.includes('FROM order_items')) return { rows: [] };
      if (text.includes('FROM print_jobs')) {
        const ids = params[0];
        return { rows: printJobs.filter((j) => ids.includes(j.order_id)).sort((a, b) => b.id - a.id) };
      }
      return { rows: [] };
    },
  };

  const router = createOrdersRouter({
    queryFn: async (sql, params = []) => {
      if (String(sql).includes('FROM orders') && !String(sql).includes('ANY($1::int[])')) {
        return { rows: Array.from(orders.values()).sort((a, b) => b.id - a.id).map((o) => ({ id: o.id })) };
      }
      return client.query(sql, params);
    },
    withTransactionFn: async (fn) => fn(client),
    getOrCreateOpenShiftFn: async () => 1,
    getSettingsFn: async () => ({
      tax_percent: '0',
      service_charge_percent: '0',
      delivery_charge: '0',
      auto_print: autoPrintSetting,
    }),
    loadFullOrderFn: async (c, id) => {
      const list = await loadFullOrders(c, [id]);
      return list[0] || null;
    },
    loadFullOrdersFn: (_c, ids) => loadFullOrders(client, ids),
    wakePrintWorkerFn: () => { wakeCount += 1; },
    writeAuditLogFn: async () => {},
    requireAuthMw: (req, _res, next) => {
      req.user = { id: req.headers['x-role'] === 'admin' ? 1 : 2, role: req.headers['x-role'] || 'cashier' };
      next();
    },
    requireRoleMw: (...roles) => (req, res, next) => {
      if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
      return next();
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api', router);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        printJobs,
        setAutoPrint: (v) => { autoPrintSetting = v; },
        getWakeCount: () => wakeCount,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('auto_print OFF/ON, POST /orders/:id/print, cancel slip guard, and print_status', async () => {
  const srv = await createManualPrintHarness();
  try {
    // 1. auto_print=false -> creates order with 0 print jobs, printing='manual', print_status='not_printed'
    srv.setAutoPrint('false');
    let res = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({ order_type: 'dine_in', payment_method: 'cash', items: [{ variant_id: 10, qty: 1 }] }),
    });
    assert.equal(res.status, 201);
    const o1 = await res.json();
    assert.equal(o1.printing, 'manual');
    assert.equal(o1.print_jobs.length, 0);
    assert.deepEqual(o1.print_status, { receipt: 'not_printed', kitchen: 'not_printed' });
    assert.equal(srv.getWakeCount(), 0);

    // 2. Manual print receipt first time -> 201, is_reprint=false
    res = await fetch(`${srv.baseUrl}/api/orders/${o1.id}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({ target: 'receipt' }),
    });
    assert.equal(res.status, 201);
    const j1 = await res.json();
    assert.equal(j1.printer, 'cashier');
    assert.equal(j1.is_reprint, false);

    // 3. Duplicate click while pending -> 200 "already queued", no duplicate
    res = await fetch(`${srv.baseUrl}/api/orders/${o1.id}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({ target: 'receipt' }),
    });
    assert.equal(res.status, 200);
    const j1Dup = await res.json();
    assert.equal(j1Dup.id, j1.id);
    assert.equal(j1Dup.message, 'already queued');

    // 4. Mark receipt printed -> next manual print has is_reprint=true; kitchen still is_reprint=false
    srv.printJobs.find((j) => j.id === j1.id).status = 'printed';
    res = await fetch(`${srv.baseUrl}/api/orders/${o1.id}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'admin' },
      body: JSON.stringify({ target: 'receipt' }),
    });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).is_reprint, true);

    // 5. Cancel o1 when kitchen was NEVER printed -> kitchen_cancel_slip_queued=false
    res = await fetch(`${srv.baseUrl}/api/orders/${o1.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-role': 'admin' },
      body: JSON.stringify({ status: 'cancelled', reason: 'Customer left' }),
    });
    assert.equal(res.status, 200);
    const c1 = await res.json();
    assert.equal(c1.kitchen_cancel_slip_queued, false);
    assert.equal(srv.printJobs.some((j) => j.order_id === o1.id && j.job_type === 'cancel'), false);

    // 6. Printing a cancelled order -> 400
    res = await fetch(`${srv.baseUrl}/api/orders/${o1.id}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({ target: 'kitchen' }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'Cancelled orders cannot be printed');

    // 7. Invalid target -> 400; unknown order -> 404
    res = await fetch(`${srv.baseUrl}/api/orders/${o1.id}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({ target: 'label' }),
    });
    assert.equal(res.status, 400);

    res = await fetch(`${srv.baseUrl}/api/orders/9999/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({ target: 'receipt' }),
    });
    assert.equal(res.status, 404);

    // 8. auto_print=true -> creates 2 jobs; when kitchen is printed and cancelled -> cancel slip queued
    srv.setAutoPrint('true');
    res = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({ order_type: 'dine_in', payment_method: 'cash', items: [{ variant_id: 10, qty: 1 }] }),
    });
    assert.equal(res.status, 201);
    const o2 = await res.json();
    assert.equal(o2.printing, 'auto');
    assert.deepEqual(o2.print_status, { receipt: 'queued', kitchen: 'queued' });

    srv.printJobs.find((j) => j.order_id === o2.id && j.printer === 'kitchen').status = 'printed';
    res = await fetch(`${srv.baseUrl}/api/orders/${o2.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-role': 'admin' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).kitchen_cancel_slip_queued, true);
    assert.equal(srv.printJobs.some((j) => j.order_id === o2.id && j.job_type === 'cancel'), true);

    // 9. GET /api/orders list includes print_status
    res = await fetch(`${srv.baseUrl}/api/orders`, { headers: { 'x-role': 'cashier' } });
    assert.equal(res.status, 200);
    const list = await res.json();
    assert.equal(list.length, 2);
    assert.ok(list[0].print_status && list[1].print_status);
  } finally {
    await srv.close();
  }
});
