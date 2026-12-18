'use strict';
/**
 * SSRF guard for every server-side outbound HTTP request.
 *
 * - Host allowlist for API calls (fixed providers + operator-configured env
 *   URLs + SSRF_ALLOWED_HOSTS). Arbitrary public hosts are only allowed when
 *   a caller explicitly opts in with `ssrfAllowPublicHost: true`
 *   (property-tour media downloads from stored photo URLs).
 * - Private / loopback / link-local / CGNAT / documentation / multicast /
 *   reserved IPs are always blocked, including cloud metadata
 *   (169.254.169.254, fd00:ec2::254) and IPv4-mapped IPv6 forms.
 * - DNS rebinding: the http/https Agent uses a pinned lookup that validates
 *   every resolved address at connect time, so the address checked is the
 *   address connected to (no check-then-resolve-again window).
 * - Redirects are never followed by the transport (maxRedirects: 0); the
 *   wrapper follows at most 3 hops for GET/HEAD, re-validating each hop and
 *   stripping Authorization/Cookie on cross-host hops.
 * - Timeouts are always set (default 15s, capped 180s) and response size is
 *   capped when the caller did not set a cap.
 */
const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');
const axios = require('axios');

const ALLOWED_HOSTS = new Set([
  'api.paystack.co', 'paystack.com',
  'api.monnify.com', 'sandbox.monnify.com',
  'open-gw-prod.palmpay-inc.com', 'open-gw-sandbox.palmpay-inc.com',
  'api.prembly.com',
  'graph.facebook.com',
  'api.anthropic.com', 'api.openai.com', 'api.elevenlabs.io',
  'api.cognitive.microsofttranslator.com',
  'exp.host', 'api.push.apple.com', 'api.sandbox.push.apple.com',
  'api.ng.termii.com', 'api.twilio.com', 'eventgw.twilio.com',
  'ipapi.co', 'ipwho.is', 'open.er-api.com', 'serpapi.com',
  'api.pwnedpasswords.com', 'challenges.cloudflare.com',
  'api.opentimestamps.org', 'res.cloudinary.com',
  'rentalhub.com.ng', 'www.rentalhub.com.ng',
  'lh3.googleusercontent.com', 'trends.google.com', 'www.googleapis.com',
  'fcm.googleapis.com', 'oauth2.googleapis.com',
]);
const ALLOWED_SUFFIXES = [
  '.googleapis.com', '.cloudinary.com', '.rentalhub.com.ng',
  '.monnify.com', '.palmpay-inc.com', '.prembly.com', '.termii.com',
  '.twilio.com', '.push.apple.com',
];

function envConfiguredHosts(env = process.env) {
  const hosts = new Set();
  for (const value of Object.values(env)) {
    if (typeof value !== 'string') continue;
    for (const part of value.split(/[\s,]+/)) {
      try {
        const url = new URL(part);
        if (url.protocol === 'https:' || url.protocol === 'http:') hosts.add(url.hostname.toLowerCase());
      } catch { /* not a URL */ }
    }
  }
  for (const host of String(env.SSRF_ALLOWED_HOSTS || '').split(',')) {
    if (host.trim()) hosts.add(host.trim().toLowerCase());
  }
  return hosts;
}

function isAllowedHost(hostname, env = process.env) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (ALLOWED_HOSTS.has(host)) return true;
  if (ALLOWED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  return envConfiguredHosts(env).has(host);
}

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0);
}
const IPV4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [ipv4ToInt(base), bits]);

function isPublicIp(ip) {
  const value = String(ip || '').trim().toLowerCase();
  if (net.isIPv4(value)) {
    const n = ipv4ToInt(value);
    return !IPV4_BLOCKED.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (n & mask) === (base & mask);
    });
  }
  if (net.isIPv6(value)) {
    if (value === '::' || value === '::1') return false;
    const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(value)) return false;
    const first = parseInt(value.split(':')[0] || '0', 16);
    if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
    if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique-local (incl. fd00:ec2::254)
    if ((first & 0xff00) === 0xff00) return false; // multicast
    if (value.startsWith('2001:db8:') || value === '2001:db8::') return false;
    if (value.startsWith('64:ff9b:')) return false; // NAT64 translation
    return true;
  }
  return false;
}

function ssrfError(message) {
  return Object.assign(new Error(message), { code: 'SSRF_BLOCKED' });
}

/** Synchronous URL validation (scheme, credentials, port, host, IP literal). */
function assertSafeUrl(rawUrl, { allowPublicHost = false, env = process.env } = {}) {
  let url;
  try { url = new URL(String(rawUrl)); } catch { throw ssrfError('Outbound URL is invalid'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw ssrfError('Outbound URL scheme is not allowed');
  if (url.username || url.password) throw ssrfError('Outbound URL must not contain credentials');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw ssrfError('Outbound host is not allowed');
  }
  const defaultPort = url.protocol === 'https:' ? '443' : '80';
  if (url.port && url.port !== defaultPort) throw ssrfError('Outbound port is not allowed');
  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw ssrfError('Outbound IP is not public');
  } else if (!allowPublicHost && !isAllowedHost(host, env)) {
    throw ssrfError(`Outbound host is not allowlisted: ${host}`);
  }
  return url;
}

/** Pinned DNS lookup: validates every resolved address at connect time. */
function pinnedLookup(hostname, options, callback) {
  if (typeof options === 'function') { callback = options; options = {}; }
  const host = String(hostname).replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (!isPublicIp(host)) return callback(ssrfError('Outbound IP is not public'));
    const family = net.isIPv6(host) ? 6 : 4;
    return options && options.all
      ? callback(null, [{ address: host, family }])
      : callback(null, host, family);
  }
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses || !addresses.length || addresses.some((a) => !isPublicIp(a.address))) {
      return callback(ssrfError('Outbound host resolves to a non-public address'));
    }
    if (options && options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function guardedAgents() {
  return {
    httpAgent: new http.Agent({ lookup: pinnedLookup, keepAlive: false }),
    httpsAgent: new https.Agent({ lookup: pinnedLookup, keepAlive: false }),
  };
}

const MAX_REDIRECTS = 3;

function prepareConfig(config = {}, defaults = {}) {
  const merged = { ...defaults, ...config };
  const allowPublicHost = Boolean(merged.ssrfAllowPublicHost);
  delete merged.ssrfAllowPublicHost;
  const fullUrl = merged.baseURL && merged.url && !/^https?:\/\//i.test(merged.url)
    ? new URL(merged.url, merged.baseURL.endsWith('/') ? merged.baseURL : `${merged.baseURL}/`).href
    : merged.url;
  assertSafeUrl(fullUrl, { allowPublicHost });
  merged.url = fullUrl;
  delete merged.baseURL;
  const followRedirects = merged.maxRedirects !== 0;
  merged.maxRedirects = 0;
  merged.timeout = Math.min(Math.max(Number(merged.timeout) || 15000, 1000), 180000);
  if (!merged.maxContentLength) merged.maxContentLength = 25 * 1024 * 1024;
  if (!merged.maxBodyLength) merged.maxBodyLength = 25 * 1024 * 1024;
  Object.assign(merged, guardedAgents());
  merged.validateStatus = merged.validateStatus || ((status) => status >= 200 && status < 300);
  return { config: merged, allowPublicHost, followRedirects };
}

async function guardedRequest(config, defaults) {
  let { config: current, allowPublicHost, followRedirects } = prepareConfig(config, defaults);
  for (let hop = 0; ; hop++) {
    let response;
    try {
      response = await axios.request(current);
    } catch (error) {
      const res = error && error.response;
      if (!followRedirects || !res || ![301, 302, 303, 307, 308].includes(res.status) || !res.headers || !res.headers.location) throw error;
      response = res;
    }
    if (![301, 302, 303, 307, 308].includes(response.status) || !response.headers || !response.headers.location) {
      return response;
    }
    const method = String(current.method || 'get').toLowerCase();
    if (!followRedirects || (method !== 'get' && method !== 'head')) return response;
    if (hop >= MAX_REDIRECTS) throw ssrfError('Outbound redirect limit exceeded');
    const next = new URL(response.headers.location, current.url);
    assertSafeUrl(next.href, { allowPublicHost });
    const headers = { ...(current.headers || {}) };
    if (next.hostname.toLowerCase() !== new URL(current.url).hostname.toLowerCase()) {
      for (const key of Object.keys(headers)) {
        if (/^(authorization|cookie)$/i.test(key)) delete headers[key];
      }
    }
    current = { ...current, url: next.href, headers, ...guardedAgents() };
  }
}

function createGuardedClient(defaults = {}) {
  const client = (configOrUrl, maybeConfig) => guardedRequest(
    typeof configOrUrl === 'string' ? { ...(maybeConfig || {}), url: configOrUrl } : configOrUrl,
    defaults,
  );
  for (const method of ['get', 'delete', 'head', 'options']) {
    client[method] = (url, config) => guardedRequest({ ...(config || {}), url, method }, defaults);
  }
  for (const method of ['post', 'put', 'patch']) {
    client[method] = (url, data, config) => guardedRequest({ ...(config || {}), url, data, method }, defaults);
  }
  client.request = (config) => guardedRequest(config, defaults);
  client.create = (instanceDefaults) => createGuardedClient({ ...defaults, ...(instanceDefaults || {}) });
  client.defaults = { ...defaults };
  client.interceptors = axios.interceptors;
  client.isAxiosError = axios.isAxiosError;
  client.AxiosError = axios.AxiosError;
  client.CancelToken = axios.CancelToken;
  client.isCancel = axios.isCancel;
  client.all = axios.all;
  client.spread = axios.spread;
  return client;
}

/** fetch()-shaped guarded request for the two former global-fetch call sites. */
async function safeFetch(rawUrl, options = {}) {
  const allowPublicHost = Boolean(options.ssrfAllowPublicHost);
  const url = assertSafeUrl(rawUrl, { allowPublicHost });
  const timeout = Math.min(Math.max(Number(options.timeout) || 15000, 1000), 180000);
  const response = await guardedRequest({
    url: url.href,
    method: String(options.method || 'get').toLowerCase(),
    headers: options.headers,
    data: options.body,
    timeout,
    responseType: 'text',
    validateStatus: () => true,
    ssrfAllowPublicHost: allowPublicHost,
  });
  const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data ?? '');
  return {
    ok: response.status >= 200 && response.status < 300,
    status: response.status,
    headers: response.headers,
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

module.exports = createGuardedClient();
module.exports.createGuardedClient = createGuardedClient;
module.exports.safeFetch = safeFetch;
module.exports.assertSafeUrl = assertSafeUrl;
module.exports.isPublicIp = isPublicIp;
module.exports.isAllowedHost = isAllowedHost;
module.exports.pinnedLookup = pinnedLookup;
module.exports.guardedAgents = guardedAgents;
