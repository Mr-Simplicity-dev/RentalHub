const crypto = require('node:crypto');

// In-process fallback. Entries expire, but this store is not shared across workers.
function createMemoryRedis({now = Date.now} = {}) {
  const values = new Map(), expires = new Map();
  const alive = key => { if(expires.has(key) && expires.get(key)<=now()){values.delete(key);expires.delete(key);} return values.has(key); };
  const remove = key => { const existed=values.delete(key);expires.delete(key);return Number(existed); };
  const ttl = (key,ms) => {if(!alive(key))return 0;if(!Number.isFinite(ms))throw Error('Invalid expiry');if(ms<=0)return remove(key);expires.set(key,now()+ms);return 1;};
  return {
    mode: 'memory',
    shared: false,
    incrementWithExpiry: async (key, windowMs) => {
      if (!Number.isSafeInteger(windowMs) || windowMs <= 0) throw Error('Invalid expiry');
      const value = Number(alive(key) ? values.get(key) : 0) + 1;
      values.set(key, value);
      if (!expires.has(key)) expires.set(key, now() + windowMs);
      return { count: value, ttl: Math.max(0, expires.get(key) - now()) };
    },
    get: async key => alive(key) ? values.get(key) : null,
    set: async (key,value,...args) => {let duration;for(let i=0;i<args.length;i++){const option=String(args[i]).toUpperCase();if(option==='EX')duration=Number(args[++i])*1000;else if(option==='PX')duration=Number(args[++i]);else throw Error('Unsupported memory store option');}if(duration!==undefined&&(!Number.isFinite(duration)||duration<=0))throw Error('Invalid expiry');values.set(key,value);expires.delete(key);if(duration!==undefined)expires.set(key,now()+duration);return 'OK';},
    del: async key => remove(key),
    incr: async key => {const value=Number(alive(key)?values.get(key):0)+1;values.set(key,value);return value;},
    decr: async key => {if(!alive(key))return 0;const value=Math.max(Number(values.get(key))-1,0);values.set(key,value);return value;},
    expire: async (key,seconds) => ttl(key,Number(seconds)*1000),
    pexpire: async (key,milliseconds) => ttl(key,Number(milliseconds)),
    pttl: async key => !alive(key) ? -2 : expires.has(key) ? Math.max(0,expires.get(key)-now()) : -1,
    ping: async () => 'PONG', connect: async()=>{}, quit: async()=>{},
    sweep: () => {for(const key of expires.keys())alive(key);},
  };
}
const INCREMENT_WINDOW = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;
const DECREMENT_EXISTING = `
local value = tonumber(redis.call('GET', KEYS[1]) or '0')
if value <= 0 then return 0 end
return redis.call('DECR', KEYS[1])
`;

function createSharedRedis(url, { Redis = require('ioredis'), prefix = 'rentalhub:shared:', secret = process.env.NIN_ENCRYPTION_KEY } = {}) {
  if (!['redis:', 'rediss:'].includes(new URL(url).protocol)) throw Error('Shared Redis requires a Redis URL');
  if (typeof secret !== 'string' || !/^[0-9a-f]{64}$/i.test(secret)) throw Error('Shared Redis requires the existing 32-byte encryption key');
  const master = Buffer.from(secret, 'hex');
  const keySecret = crypto.createHmac('sha256', master).update('rentalhub-cache-keys-v1').digest();
  const dataSecret = crypto.createHmac('sha256', master).update('rentalhub-cache-values-v1').digest();
  const privateKey = key => crypto.createHmac('sha256', keySecret).update(String(key)).digest('hex');
  const encode = (key, value) => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', dataSecret, iv);
    cipher.setAAD(Buffer.from(privateKey(key)));
    const ciphertext = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
    return 'v1:' + Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
  };
  const decode = (key, value) => {
    if (value === null || /^-?\d+$/.test(value)) return value;
    if (!value.startsWith('v1:')) throw Error('Invalid shared cache value');
    const data = Buffer.from(value.slice(3), 'base64');
    if (data.length < 28) throw Error('Invalid shared cache value');
    const cipher = crypto.createDecipheriv('aes-256-gcm', dataSecret, data.subarray(0, 12));
    cipher.setAAD(Buffer.from(privateKey(key)));
    cipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
  };
  const client = new Redis(url, {
    keyPrefix: prefix,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 3000,
    commandTimeout: 5000,
    retryStrategy: attempt => Math.min(attempt * 200, 2000),
  });
  client.on('error', () => {});
  return {
    shared: true,
    mode: 'redis',
    get: async key => decode(key, await client.get(privateKey(key))),
    set: (key, value, ...args) => client.set(privateKey(key), encode(key, value), ...args),
    del: key => client.del(privateKey(key)),
    incr: key => client.incr(privateKey(key)),
    decr: key => client.eval(DECREMENT_EXISTING, 1, privateKey(key)),
    expire: (key, seconds) => client.expire(privateKey(key), seconds),
    pexpire: (key, milliseconds) => client.pexpire(privateKey(key), milliseconds),
    pttl: key => client.pttl(privateKey(key)),
    ping: () => client.ping(),
    quit: async () => client.disconnect(),
    incrementWithExpiry: async (key, windowMs) => {
      if (!Number.isSafeInteger(windowMs) || windowMs <= 0) throw Error('Invalid expiry');
      const [count, ttl] = await client.eval(INCREMENT_WINDOW, 1, privateKey(key), windowMs);
      return { count: Number(count), ttl: Number(ttl) };
    },
  };
}

function selectRedis(env = process.env) {
  if (env.SHARED_REDIS_ENABLED === 'true') {
    if (!env.REDIS_URL) throw Error('Shared Redis enabled but REDIS_URL is missing');
    return createSharedRedis(env.REDIS_URL, { secret: env.NIN_ENCRYPTION_KEY });
  }
  const redis = createMemoryRedis();
  const expiryCleanup = setInterval(() => redis.sweep(), 60000);
  expiryCleanup.unref?.();
  return redis;
}

const redis = selectRedis();
module.exports = redis;
module.exports.createMemoryRedis = createMemoryRedis;
module.exports.createSharedRedis = createSharedRedis;
module.exports.selectRedis = selectRedis;