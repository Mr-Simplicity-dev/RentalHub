const { isIP } = require('node:net');
const { createHash } = require('node:crypto');

const validIp = value => {
  const ip = String(value || '').trim().replace(/^::ffff:/i, '');
  return isIP(ip) ? ip : null;
};

const requestIp = req => {
  const peer = validIp(req?.socket?.remoteAddress);
  const localProxy = peer === '127.0.0.1' || peer === '::1';
  return (localProxy && validIp(req?.headers?.['x-rentalhub-device-ip'])) || validIp(req?.ip) || peer;
};

const browserDeviceFingerprint = req => {
  const id = req?.headers?.['x-rentalhub-device-id'];
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return null;
  return createHash('sha256').update('browser-device:' + id).digest('hex');
};

module.exports = { requestIp, browserDeviceFingerprint };
