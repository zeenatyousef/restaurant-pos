import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import settingsRouter from '../src/routes/settings.js';
import { createOrdersRouter } from '../src/routes/orders.js';

function startApp(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function makeToken(user) {
  return jwt.sign(
    { id: user.id, userId: user.id, role: user.role, token_version: 0 },
    config.jwtSecret,
    { expiresIn: '1h' }
  );
}

test('allow_credit setting defaults false, validates boolean, exposes /settings/public, and blocks credit orders when OFF', async () => {
  const settingsMap = {
    restaurant_name: 'Khan Dera',
    tax_percent: '0',
    service_charge_percent: '0',
    delivery_charge: '0',
    admin_pin_hash: 'secret-hash',
    cashier_printer: 'BIXOLON',
  };
  const auditLogs = [];

  const origQuery = pool.query.bind(pool);
  const origConnect = pool.connect.bind(pool);

  pool.query = async (sql, params = []) => {
    const text = String(sql);
    if (text.includes('FROM users')) {
      const uid = Number(params[0]);
      if (uid === 1) return { rows: [{ id: 1, username: 'admin', name: 'Admin', role: 'admin', is_active: true, token_version: 0 }] };
      if (uid === 2) return { rows: [{ id: 2, username: 'cashier', name: 'Cashier', role: 'cashier', is_active: true, token_version: 0 }] };
      return { rows: [] };
    }
    if (text.includes('SELECT key, value FROM settings')) {
      return { rows: Object.entries(settingsMap).map(([key, value]) => ({ key, value })) };
    }
    return { rows: [] };
  };

  pool.connect = async () => ({
    query: async (sql, params = []) => {
      const text = String(sql);
      if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [] };
      if (text.includes('SELECT key, value FROM settings')) {
        return { rows: Object.entries(settingsMap).map(([key, value]) => ({ key, value })) };
      }
      if (text.includes('INSERT INTO settings')) {
        settingsMap[params[0]] = params[1];
        return { rows: [] };
      }
      if (text.includes('INSERT INTO audit_log')) {
        auditLogs.push(params);
        return { rows: [] };
      }
      return { rows: [] };
    },
    release() {},
  });

  const ordersRouter = createOrdersRouter({
    withTransactionFn: async (fn) =>
      fn({
        query: async (sql) => {
          const text = String(sql);
          if (text.includes('FROM menu_item_variants')) {
            return {
              rows: [{ id: 10, price: '500.00', variant_available: true, item_available: true, is_archived: false }],
            };
          }
          return { rows: [] };
        },
      }),
    getSettingsFn: async () => ({ ...settingsMap }),
  });

  const app = express();
  app.use(express.json());
  app.use('/api', settingsRouter);
  app.use('/api', ordersRouter);

  const { server, baseUrl } = await startApp(app);
  const adminToken = makeToken({ id: 1, role: 'admin' });
  const cashierToken = makeToken({ id: 2, role: 'cashier' });

  try {
    // 1. Unauthenticated /settings/public -> 401
    const noAuth = await fetch(`${baseUrl}/api/settings/public`);
    assert.equal(noAuth.status, 401);

    // 2. Default allow_credit is false on /settings and /settings/public
    const pubDefault = await fetch(`${baseUrl}/api/settings/public`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(pubDefault.status, 200);
    const pubDefaultBody = await pubDefault.json();
    assert.deepEqual(pubDefaultBody, {
      allow_credit: false,
      tax_percent: 0,
      service_charge_percent: 0,
      delivery_charge: 0,
      auto_print: true,
    });

    const adminGetDefault = await fetch(`${baseUrl}/api/settings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminGetDefault.status, 200);
    const adminDefaultBody = await adminGetDefault.json();
    assert.equal(adminDefaultBody.allow_credit, false);
    assert.equal(adminDefaultBody.admin_pin_hash, undefined);

    // 3. Cashier cannot GET /settings or PUT /settings -> 403
    const cashierGet = await fetch(`${baseUrl}/api/settings`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(cashierGet.status, 403);

    const cashierPut = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${cashierToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ allow_credit: true }),
    });
    assert.equal(cashierPut.status, 403);

    // 4. Invalid allow_credit values -> 400
    for (const bad of ['true', 1, null, 'yes']) {
      const badRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ allow_credit: bad }),
      });
      assert.equal(badRes.status, 400);
      const badJson = await badRes.json();
      assert.equal(badJson.error, 'allow_credit must be a boolean');
    }

    // 5. Credit order rejected with 400 "Udhar (credit) is turned off" when OFF
    const orderOffRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cashierToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_type: 'dine_in',
        payment_method: 'credit',
        customer_id: 1,
        items: [{ variant_id: 10, qty: 1 }],
      }),
    });
    assert.equal(orderOffRes.status, 400);
    assert.equal((await orderOffRes.json()).error, 'Udhar (credit) is turned off');

    // 6. Admin enables allow_credit: true -> 200 + audit log + /settings/public returns true
    const putOn = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ allow_credit: true }),
    });
    assert.equal(putOn.status, 200);
    assert.equal((await putOn.json()).allow_credit, true);
    assert.equal(auditLogs.length, 1);

    const pubOn = await fetch(`${baseUrl}/api/settings/public`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(pubOn.status, 200);
    assert.deepEqual(await pubOn.json(), {
      allow_credit: true,
      tax_percent: 0,
      service_charge_percent: 0,
      delivery_charge: 0,
      auto_print: true,
    });

    // 6b. Admin updates tax/service/delivery -> reflected as numbers on /settings/public
    const putRates = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tax_percent: 5,
        service_charge_percent: 10,
        delivery_charge: 150,
      }),
    });
    assert.equal(putRates.status, 200);

    const pubRates = await fetch(`${baseUrl}/api/settings/public`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(pubRates.status, 200);
    assert.deepEqual(await pubRates.json(), {
      allow_credit: true,
      tax_percent: 5,
      service_charge_percent: 10,
      delivery_charge: 150,
      auto_print: true,
    });

    // 6c. Garbage/negative/missing values in DB fall back to 0 on /settings/public
    settingsMap.tax_percent = 'abc';
    settingsMap.service_charge_percent = '-5';
    settingsMap.delivery_charge = '';
    const pubGarbage = await fetch(`${baseUrl}/api/settings/public`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(pubGarbage.status, 200);
    assert.deepEqual(await pubGarbage.json(), {
      allow_credit: true,
      tax_percent: 0,
      service_charge_percent: 0,
      delivery_charge: 0,
      auto_print: true,
    });

    // 6d. Admin toggles auto_print: false -> reflected on /settings and /settings/public; invalid -> 400
    const badAuto = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_print: 'false' }),
    });
    assert.equal(badAuto.status, 400);

    const putAutoOff = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_print: false }),
    });
    assert.equal(putAutoOff.status, 200);
    assert.equal((await putAutoOff.json()).auto_print, false);

    const pubAutoOff = await fetch(`${baseUrl}/api/settings/public`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal((await pubAutoOff.json()).auto_print, false);

    // 7. Admin disables allow_credit: false -> 200
    const putOff = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ allow_credit: false }),
    });
    assert.equal(putOff.status, 200);
    assert.equal((await putOff.json()).allow_credit, false);
  } finally {
    pool.query = origQuery;
    pool.connect = origConnect;
    await new Promise((resolve) => server.close(resolve));
  }
});
