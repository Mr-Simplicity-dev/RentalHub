const crypto = require('node:crypto');
function createPublicPropertyPageCache({ ttlMs = 10000, maxEntries = 256, now = Date.now } = {}) {
  const entries = new Map(), inFlight = new Map();
  const keyFor = (sql, params) => crypto.createHash('sha256').update(JSON.stringify([sql, params])).digest('hex');
  async function get({sql,params,anonymous,load,refresh=false}) {
    if (!anonymous || ttlMs <= 0) return load();
    const key=keyFor(sql,params), current=entries.get(key);
    if (!refresh && current && current.expires>now()) return current.value;
    if (inFlight.has(key)) return inFlight.get(key);
    if (inFlight.size>=maxEntries) return load();
    const work=Promise.resolve().then(load).then(value=>{
      if (Array.isArray(value) && value.length<=100 && value.every(id=>Number.isSafeInteger(Number(id)))) {
        entries.delete(key); entries.set(key,{value,expires:now()+ttlMs});
        while(entries.size>maxEntries) entries.delete(entries.keys().next().value);
      }
      return value;
    }).finally(()=>inFlight.delete(key));
    inFlight.set(key,work);return work;
  }
  return {get};
}
const cache=createPublicPropertyPageCache();
module.exports={getPublicPropertyPageIds:cache.get,createPublicPropertyPageCache};