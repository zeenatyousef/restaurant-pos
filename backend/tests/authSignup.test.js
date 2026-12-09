import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createAuthRouter } from '../src/routes/auth.js';

function startAuthServer(allowSignup) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createAuthRouter({
      cfg: { allowSignup, jwtSecret: 'test-secret-012345678901234567890123456', nodeEnv: 'test' },
      queryFn: async () => ({ rows: [] }),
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

test('POST /api/auth/signup returns 403 when ALLOW_SIGNUP=false even from 127.0.0.1', async () => {
  const srv = await startAuthServer(false);
  try {
    const res = await fetch(`${srv.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test User',
        username: 'attacker',
        password: 'Password123',
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 403);
    assert.equal(body.error, 'Signup is disabled');
  } finally {
    await srv.close();
  }
});
