const MAX_BCRYPT_PASSWORD_BYTES = 72;

function isBcryptPasswordLengthValid(value) {
  return typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= MAX_BCRYPT_PASSWORD_BYTES;
}

function assertBcryptPasswordLength(value) {
  if (!isBcryptPasswordLengthValid(value)) {
    throw new Error('Use a shorter password. The limit is 72 bytes, and some characters use more than one byte.');
  }
  return true;
}

module.exports = { isBcryptPasswordLengthValid, assertBcryptPasswordLength };
