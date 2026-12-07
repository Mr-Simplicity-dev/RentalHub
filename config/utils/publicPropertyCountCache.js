const crypto = require('node:crypto');

function createPublicPropertyCountCache({ ttlMs = 10000, maxEntries = 256, now = Date.now } = {}) {
  const entries = new Map();
  const inFlight = new Map();
  const keyFor = (sql, params) => crypto.createHash('sha256').update(JSON.stringify([sql, params])).digest('hex');

  async function get({ sql, params, anonymous, load }) {
    if (!anonymous || ttlMs <= 0) return load();
    const key = keyFor(sql, params);
    const entry = entries.get(key);
    if (entry && entry.expires > now()) {
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    }
    entries.delete(key);
    if (inFlight.has(key)) return inFlight.get(key);
    if (inFlight.size >= maxEntries) return load();
    const work = Promise.resolve().then(load).then(value => {
      const count = Number(value?.rows?.[0]?.count);
      if (Number.isSafeInteger(count) && count >= 0) {
        entries.set(key, { value, expires: now() + ttlMs });
        while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
      }
      return value;
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, work);
    return work;
  }

  return { get, clear: () => entries.clear() };
}

const configuredTtl = process.env.PROPERTY_COUNT_CACHE_TTL_MS;
const ttlMs = configuredTtl === undefined || configuredTtl === '' ? 10000 : Math.max(0, Math.min(30000, Number(configuredTtl) || 0));
const cache = createPublicPropertyCountCache({ ttlMs });
module.exports = { getPublicPropertyCount: cache.get, createPublicPropertyCountCache };