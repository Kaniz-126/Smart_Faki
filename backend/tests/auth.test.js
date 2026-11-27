// Runs without MongoDB: checks the token gate before any DB lookup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { requireAuth, requireRole } from '../middleware/auth.js';

process.env.JWT_SECRET = 'test-secret';

function fakeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('rejects request without token', async () => {
  const res = fakeRes();
  await requireAuth({ headers: {} }, res, () => assert.fail('next() must not run'));
  assert.equal(res.statusCode, 401);
});

test('rejects token signed with another secret', async () => {
  const res = fakeRes();
  const token = jwt.sign({ sub: 'x' }, 'wrong-secret');
  await requireAuth({ headers: { authorization: `Bearer ${token}` } }, res, () => assert.fail('next() must not run'));
  assert.equal(res.statusCode, 401);
});

test('rejects expired token', async () => {
  const res = fakeRes();
  const token = jwt.sign({ sub: 'x', exp: Math.floor(Date.now() / 1000) - 10 }, 'test-secret');
  await requireAuth({ headers: { authorization: `Bearer ${token}` } }, res, () => assert.fail('next() must not run'));
  assert.equal(res.statusCode, 401);
});

test('requireRole blocks wrong role and allows right role', () => {
  const res = fakeRes();
  requireRole('superadmin')({ admin: { role: 'admin' } }, res, () => assert.fail('next() must not run'));
  assert.equal(res.statusCode, 403);

  let passed = false;
  requireRole('superadmin', 'admin')({ admin: { role: 'admin' } }, fakeRes(), () => { passed = true; });
  assert.ok(passed);
});
