const pool = require('../db');

/**
 * تمام تنظیمات مجاز سایت اینجا تعریف می‌شوند (allowlist).
 * فقط همین کلیدها قابل ذخیره‌سازی هستند؛ هر کلید دیگری از سمت کلاینت نادیده گرفته می‌شود.
 * برای افزودن قابلیت جدید در آینده، کافیست یک تعریف جدید اینجا اضافه شود.
 */
const DEFINITIONS = {
  site_name: { type: 'string', default: 'HinsonFM', maxLength: 50, public: true },
  site_version: { type: 'string', default: 'V0.0.0', maxLength: 20, public: true },
  registration_open: { type: 'bool', default: true, public: true },
  shop_enabled: { type: 'bool', default: true, public: true },
  shop_referral_price: { type: 'int', default: 1500, min: 0, max: 1000000, public: true },
  shop_session_price: { type: 'int', default: 1500, min: 0, max: 1000000, public: true },
  shop_content_price: { type: 'int', default: 20, min: 0, max: 1000000, public: true },
  shop_bio_price: { type: 'int', default: 300, min: 0, max: 1000000, public: true },

  // امتیازدهی خودکار (heartbeat)
  heartbeat_points: { type: 'int', default: 1, min: 0, max: 1000, public: true },
  heartbeat_interval_minutes: { type: 'int', default: 4, min: 1, max: 120, public: true },
  star_reaction_price: { type: 'int', default: 10, min: 0, max: 100000, public: true },
  captcha_enabled: { type: 'bool', default: true, public: true },

  // حالت در دست تعمیر کل سایت
  maintenance_mode: { type: 'bool', default: false, public: true },
  maintenance_message: { type: 'string', default: 'سایت در حال حاضر در دست تعمیر است. لطفاً بعداً مراجعه کنید.', maxLength: 500, public: true },

  // اعلان (Announcement) سایت - نمایش پاپ‌آپ بعد از ورود
  announcement_enabled: { type: 'bool', default: false, public: true },
  announcement_title: { type: 'string', default: '', maxLength: 100, public: true },
  announcement_body: { type: 'string', default: '', maxLength: 2000, public: true },

  // پیام‌رسان
  messenger_maintenance_mode: { type: 'bool', default: false, public: true },
  messenger_maintenance_message: { type: 'string', default: 'پیام‌رسان در حال حاضر در دست تعمیر است.', maxLength: 500, public: true },
  messenger_announcement_enabled: { type: 'bool', default: false, public: true },
  messenger_announcement_title: { type: 'string', default: '', maxLength: 100, public: true },
  messenger_announcement_body: { type: 'string', default: '', maxLength: 2000, public: true },

  // تبلیغ بعد از ورود (نمایش داده می‌شود بعد از انانسمنت اصلی)
  ad_announcement_enabled: { type: 'bool', default: false, public: true },
  ad_announcement_title: { type: 'string', default: '', maxLength: 100, public: true },
  ad_announcement_body: { type: 'string', default: '', maxLength: 500, public: true },
  ad_announcement_button_text: { type: 'string', default: 'مشاهده', maxLength: 50, public: true },
  ad_announcement_button_link: { type: 'string', default: '', maxLength: 500, public: true },
  messenger_upload_max_mb: { type: 'int', default: 30, min: 1, max: 100, public: true },
  avatar_max_kb: { type: 'int', default: 512, min: 32, max: 5120, public: true },

  // صفحه حمایت مالی (دونیت)
  donate_text: { type: 'string', default: 'با حمایت مالی از ما، به تداوم و بهبود خدمات کمک می‌کنید و به عنوان «حامی مالی» رتبه ویژه دریافت می‌کنید.', maxLength: 3000, public: true },
  donate_button_text: { type: 'string', default: 'حمایت مالی', maxLength: 50, public: true },
  donate_button_link: { type: 'string', default: '', maxLength: 500, public: true },

  // اتصال به تیم‌اسپیک (دکمه‌ی ts3server:// در پنل کاربری)
  teamspeak_server_address: { type: 'string', default: '', maxLength: 255, public: true },
  teamspeak_server_port: { type: 'int', default: 9987, min: 1, max: 65535, public: true },
};

let cache = {};
let ioRef = null;

function setIO(io) {
  ioRef = io;
}

// حذف کامل تگ‌های HTML/اسکریپت برای جلوگیری از XSS، حتی قبل از ذخیره در دیتابیس
function sanitizeString(raw, maxLength) {
  const noTags = String(raw == null ? '' : raw).replace(/<[^>]*>/g, '');
  return noTags.trim().slice(0, maxLength);
}

function pickLast(raw) {
  // چک‌باکس‌های HTML وقتی با یک input مخفی هم‌نام ترکیب می‌شوند، ممکن است آرایه بدهند
  return Array.isArray(raw) ? raw[raw.length - 1] : raw;
}

function castValue(key, rawInput) {
  const def = DEFINITIONS[key];
  if (!def) return undefined;
  const raw = pickLast(rawInput);

  if (def.type === 'bool') {
    return raw === true || raw === '1' || raw === 1 || raw === 'true' || raw === 'on';
  }
  if (def.type === 'int') {
    let n = parseInt(raw, 10);
    if (Number.isNaN(n)) n = def.default;
    if (typeof def.min === 'number') n = Math.max(def.min, n);
    if (typeof def.max === 'number') n = Math.min(def.max, n);
    return n;
  }
  if (def.type === 'string') {
    const s = sanitizeString(raw, def.maxLength || 255);
    return s || def.default;
  }
  return raw;
}

function serializeForStorage(key, value) {
  const def = DEFINITIONS[key];
  if (def.type === 'bool') return value ? '1' : '0';
  return String(value);
}

function deserializeFromStorage(key, raw) {
  const def = DEFINITIONS[key];
  if (!def) return raw;
  if (def.type === 'bool') return raw === '1';
  if (def.type === 'int') return parseInt(raw, 10);
  return raw;
}

async function loadSettings() {
  const [rows] = await pool.query('SELECT setting_key, setting_value FROM site_settings');
  const dbMap = {};
  rows.forEach((r) => {
    dbMap[r.setting_key] = r.setting_value;
  });

  const newCache = {};
  for (const key of Object.keys(DEFINITIONS)) {
    newCache[key] = Object.prototype.hasOwnProperty.call(dbMap, key)
      ? deserializeFromStorage(key, dbMap[key])
      : DEFINITIONS[key].default;
  }
  cache = newCache;
  return cache;
}

function getAll() {
  return { ...cache };
}

function get(key) {
  return cache[key];
}

function getPublicSettings() {
  const out = {};
  for (const [key, def] of Object.entries(DEFINITIONS)) {
    if (def.public) out[key] = cache[key];
  }
  return out;
}

/**
 * فقط کلیدهای موجود در DEFINITIONS از ورودی خوانده می‌شوند (allowlist)؛
 * هر فیلد اضافه در req.body نادیده گرفته می‌شود.
 */
async function updateSettings(input) {
  const updatedKeys = [];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const key of Object.keys(DEFINITIONS)) {
      if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
      const casted = castValue(key, input[key]);
      const stored = serializeForStorage(key, casted);
      await conn.query(
        `INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
        [key, stored]
      );
      cache[key] = casted;
      updatedKeys.push(key);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  if (ioRef && updatedKeys.length) {
    ioRef.emit('site:settings', getPublicSettings());
  }
  return updatedKeys;
}

module.exports = { DEFINITIONS, loadSettings, getAll, get, getPublicSettings, updateSettings, setIO };
