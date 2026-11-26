const test = require('node:test');
const assert = require('node:assert/strict');
const Auth = require('../js/auth.js');

test('Admin login and per-teacher ECDSA code generation/verification work cleanly', async () => {
  const bundle = await Auth.generateKeyBundle('admin@school.test', 'SecretPass#1');

  const adminOk = await Auth.verifyCredentials('admin@school.test', 'SecretPass#1', bundle);
  assert.equal(adminOk.ok, true);
  assert.equal(adminOk.role, 'admin');

  const adminBad = await Auth.verifyCredentials('admin@school.test', 'WrongPass', bundle);
  assert.equal(adminBad.ok, false);

  const gen = await Auth.generateTeacherCode('Kru.Somchai@school.test', 'SecretPass#1', bundle);
  assert.equal(gen.ok, true);
  assert.equal(gen.email, 'kru.somchai@school.test');
  assert.ok(gen.code.length > 20);

  // Valid for matching email (case-insensitive)
  const teacherOk = await Auth.verifyCredentials('KRU.SOMCHAI@school.test', gen.code, bundle);
  assert.equal(teacherOk.ok, true);
  assert.equal(teacherOk.role, 'teacher');

  // Fails for a different teacher email
  const wrongEmail = await Auth.verifyCredentials('other@school.test', gen.code, bundle);
  assert.equal(wrongEmail.ok, false);

  // Fails for tampered code
  const tampered = await Auth.verifyCredentials('kru.somchai@school.test', gen.code.slice(0, -2) + 'AA', bundle);
  assert.equal(tampered.ok, false);
});
