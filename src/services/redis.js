const Redis = require('ioredis');

let client = null;
let available = false;

// فال‌بک حافظه‌ای (فقط برای زمانی که Redis در دسترس نیست - مقیاس‌پذیر نیست ولی جلوی کرش را می‌گیرد)
const memoryStore = new Map();

function connect() {
  if (client) return client;
  const url = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
  client = new Redis(url, {
    lazyConnect: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });

  client.on('connect', () => {
    available = true;
    console.log('[redis] Connected.');
  });
  client.on('error', (err) => {
    if (available) console.error('[redis] Connection error (falling back to in-memory store):', err.message);
    available = false;
  });

  return client;
}

function isAvailable() {
  return available;
}

// --- عملیات پایه با فال‌بک خودکار ---

async function set(key, value, ttlSeconds) {
  if (available) {
    if (ttlSeconds) return client.set(key, value, 'EX', ttlSeconds);
    return client.set(key, value);
  }
  memoryStore.set(key, { value, expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null });
  return 'OK';
}

async function get(key) {
  if (available) return client.get(key);
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt && Date.now() > entry.expiresAt) {
    memoryStore.delete(key);
    return null;
  }
  return entry.value;
}

async function del(key) {
  if (available) return client.del(key);
  memoryStore.delete(key);
  return 1;
}

// برای rate-limit: فقط اگر کلید وجود نداشت ست کن (اتمیک) و بگو موفق بود یا نه
async function setIfNotExists(key, value, ttlSeconds) {
  if (available) {
    const res = await client.set(key, value, 'EX', ttlSeconds, 'NX');
    return res === 'OK';
  }
  const entry = memoryStore.get(key);
  if (entry && (!entry.expiresAt || Date.now() <= entry.expiresAt)) return false;
  memoryStore.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  return true;
}

async function sadd(setKey, member, ttlSeconds) {
  if (available) {
    await client.sadd(setKey, member);
    if (ttlSeconds) await client.expire(setKey, ttlSeconds);
    return;
  }
  const entry = memoryStore.get(setKey) || { value: new Set(), expiresAt: null };
  entry.value.add(member);
  if (ttlSeconds) entry.expiresAt = Date.now() + ttlSeconds * 1000;
  memoryStore.set(setKey, entry);
}

async function srem(setKey, member) {
  if (available) return client.srem(setKey, member);
  const entry = memoryStore.get(setKey);
  if (entry && entry.value instanceof Set) entry.value.delete(member);
}

async function scard(setKey) {
  if (available) return client.scard(setKey);
  const entry = memoryStore.get(setKey);
  if (!entry || !(entry.value instanceof Set)) return 0;
  if (entry.expiresAt && Date.now() > entry.expiresAt) {
    memoryStore.delete(setKey);
    return 0;
  }
  return entry.value.size;
}

async function ttl(key) {
  if (available) return client.ttl(key);
  const entry = memoryStore.get(key);
  if (!entry || !entry.expiresAt) return -2;
  const remaining = Math.ceil((entry.expiresAt - Date.now()) / 1000);
  return remaining > 0 ? remaining : -2;
}

module.exports = { connect, isAvailable, set, get, del, setIfNotExists, sadd, srem, scard, ttl };
