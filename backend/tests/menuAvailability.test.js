import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { requireRole } from '../src/middleware/auth.js';
import { createMenuRouter } from '../src/routes/menu.js';
import { createOrdersRouter } from '../src/routes/orders.js';

function startServer() {
  const menuItem = {
    id: 10,
    category_id: 1,
    name_en: 'Chicken Karahi',
    name_ur: null,
    name_print: 'Ch Karahi',
    is_available: true,
    is_archived: false,
  };
  const variant = {
    id: 101,
    menu_item_id: 10,
    variant_name: 'Full',
    price: '1200.00',
    is_available: true,
  };

  const fakeClient = {
    async query(sql, params) {
      if (sql.includes('FROM menu_items WHERE id = $1 AND is_archived = FALSE')) {
        return { rows: params[0] === menuItem.id ? [{ ...menuItem }] : [] };
      }
      if (sql.startsWith('UPDATE menu_items SET is_available = $1 WHERE id = $2')) {
        menuItem.is_available = params[0];
        return { rowCount: 1 };
      }
      if (sql.includes('FROM menu_items') && sql.includes('WHERE id = $1')) {
        return { rows: params[0] === menuItem.id ? [{ ...menuItem }] : [] };
      }
      if (sql.includes('FROM menu_item_variants') && sql.includes('WHERE menu_item_id = $1')) {
        return { rows: [{ ...variant }] };
      }
      if (sql.includes('FROM menu_item_variants v')) {
        return {
          rows:
            params[0] === variant.id
              ? [
                  {
                    id: variant.id,
                    variant_name: variant.variant_name,
                    price: variant.price,
                    variant_available: variant.is_available,
                    name_en: menuItem.name_en,
                    item_available: menuItem.is_available,
                    is_archived: menuItem.is_archived,
                  },
                ]
              : [],
        };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const injectUser = (req, _res, next) => {
    const role = req.headers['x-role'] || 'cashier';
    req.user = { id: role === 'admin' ? 1 : 2, role };
    next();
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createMenuRouter({
      withTransactionFn: (fn) => fn(fakeClient),
      requireAuthMw: injectUser,
      requireRoleMw: requireRole,
      writeAuditLogFn: async () => {},
    })
  );
  app.use(
    '/api',
    createOrdersRouter({
      withTransactionFn: (fn) => fn(fakeClient),
      requireAuthMw: injectUser,
      requireRoleMw: requireRole,
      writeAuditLogFn: async () => {},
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

test('PATCH /api/menu-items/:id/availability is admin-only and sold-out items are rejected by POST /api/orders', async () => {
  const srv = await startServer();
  try {
    // Cashier cannot toggle sold-out availability -> 403
    const cashierRes = await fetch(`${srv.baseUrl}/api/menu-items/10/availability`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({ is_available: false }),
    });
    assert.equal(cashierRes.status, 403);

    // Admin marks item sold out -> 200
    const adminRes = await fetch(`${srv.baseUrl}/api/menu-items/10/availability`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-role': 'admin' },
      body: JSON.stringify({ is_available: false }),
    });
    assert.equal(adminRes.status, 200);
    const adminBody = await adminRes.json();
    assert.equal(adminBody.is_available, false);

    // Ordering the sold-out item -> 400
    const orderRes = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'cashier' },
      body: JSON.stringify({
        order_type: 'takeaway',
        items: [{ variant_id: 101, qty: 1 }],
      }),
    });
    assert.equal(orderRes.status, 400);
    const orderBody = await orderRes.json();
    assert.match(orderBody.error, /unavailable/i);
  } finally {
    await srv.close();
  }
});
