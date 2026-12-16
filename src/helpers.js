const crypto = require('crypto');
const pool = require('./db');

// مهم: IP کلاینت را فقط از req.ip (اکسپرس) می‌خوانیم، نه با پارس کردن دستی هدرهای
// X-Forwarded-For/X-Real-IP. اگر این هدرها بدون تنظیم صحیح trust proxy مستقیماً اعتماد شوند،
// هر کاربری می‌تواند IP دلخواه در آن هدر بفرستد و قفل ضدبروت‌فورس/بن IP را کاملاً دور بزند.
// req.ip فقط وقتی به این هدرها اعتماد می‌کند که app.set('trust proxy', ...) به‌درستی
// (متناسب با تعداد پروکسی واقعی جلوی اپ) در server.js تنظیم شده باشد؛ در غیر این صورت
// همیشه IP واقعی اتصال TCP را برمی‌گرداند که قابل جعل نیست.
function getClientIP(req) {
  const ip = req.ip || (req.connection && req.connection.remoteAddress) || '0.0.0.0';
  return ip.replace('::ffff:', '');
}

const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

async function generateReferral() {
  let code;
  let exists = true;
  while (exists) {
    code = '';
    for (let i = 0; i < 7; i++) {
      code += REF_CHARS[crypto.randomInt(0, REF_CHARS.length)];
    }
    const [rows] = await pool.query('SELECT id FROM referral_codes WHERE code = ?', [code]);
    exists = rows.length > 0;
  }
  return code;
}

module.exports = { getClientIP, generateReferral };
