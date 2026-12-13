const test = require('node:test');
const assert = require('node:assert/strict');
const { body, validationResult } = require('express-validator');
const { isBcryptPasswordLengthValid, assertBcryptPasswordLength } = require('../config/utils/passwordPolicy');

test('new passwords enforce the bcrypt limit in UTF-8 bytes', () => {
  for (const password of ['a'.repeat(72), 'é'.repeat(36), '🟢'.repeat(18)]) {
    assert.equal(isBcryptPasswordLengthValid(password), true);
    assert.equal(isBcryptPasswordLengthValid(password + 'x'), false);
  }
  assert.equal(isBcryptPasswordLengthValid(12345), false);
});

test('a password validation error does not return the submitted password', async () => {
  const password = 'Aa1!'.repeat(19);
  const req = { body: { password } };
  await body('password').hide().custom(assertBcryptPasswordLength).bail().run(req);
  const [error] = validationResult(req).array();
  assert.match(error.msg, /72 bytes/);
  assert.equal(Object.hasOwn(error, 'value'), false);
  assert.equal(JSON.stringify(error).includes(password), false);
});
