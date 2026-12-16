const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const axios = require('axios');

const RADIO_DIR = path.join(__dirname, '..', '..', 'storage', 'radio');
fs.mkdirSync(RADIO_DIR, { recursive: true });

const MAX_BYTES = 80 * 1024 * 1024; // ۸۰ مگابایت سقف فایل رادیویی
const CONNECT_TIMEOUT_MS = 15000;
const TOTAL_TIMEOUT_MS = 90000; // سقف کل زمان دانلود، تا سرور هیچ‌وقت برای مدت نامعلومی معطل یک URL کند نماند

function radioFilePath(storedName) {
  if (!storedName || /[\\/]/.test(storedName)) return null;
  return path.join(RADIO_DIR, storedName);
}

function isMp3Magic(buf) {
  if (buf.length < 3) return false;
  const hex = buf.subarray(0, 3).toString('hex');
  return hex.startsWith('494433') || hex.startsWith('fffb') || hex.startsWith('fff3') || hex.startsWith('fff2');
}

// جلوگیری از SSRF: فقط http/https و رد کردن هاست‌های داخلی/خصوصی شناخته‌شده
async function assertSafeUrl(rawUrl) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch (e) {
    throw new Error('لینک نامعتبر است.');
  }
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new Error('فقط لینک http/https مجاز است.');
  }
  const hostname = u.hostname.toLowerCase();
  const blockedHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1'];
  if (blockedHosts.includes(hostname)) throw new Error('این آدرس مجاز نیست.');

  let addresses;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch (e) {
    throw new Error('آدرس قابل شناسایی نیست (DNS).');
  }
  const isPrivateIp = (ip) =>
    /^127\./.test(ip) || /^10\./.test(ip) || /^192\.168\./.test(ip) ||
    /^169\.254\./.test(ip) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip) ||
    ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd');
  if (addresses.some((a) => isPrivateIp(a.address))) {
    throw new Error('این آدرس به شبکه‌ی داخلی اشاره می‌کند و مجاز نیست.');
  }
  return u;
}

/**
 * دانلود یک فایل MP3 از یک URL خارجی و ذخیره‌ی امن آن روی دیسک.
 * - دانلود ابتدا در یک فایل موقت انجام می‌شود؛ فقط در صورت موفقیت کامل، جایگزین فایل نهایی می‌شود
 *   (پس یک دانلود ناقص/ناموفق هرگز فایل قبلیِ سالم را خراب نمی‌کند).
 * - سقف حجم و سقف زمان دارد تا سرور هیچ‌وقت هنگ یا کرش نکند.
 * برمی‌گرداند: { storedName, sizeBytes }
 * در صورت خطا: Error با پیام فارسی قابل نمایش پرتاب می‌شود (هرگز throw غیرمنتظره‌ای که پردازش را کرش کند نیست).
 */
async function downloadMp3(sourceUrl) {
  const url = await assertSafeUrl(sourceUrl);

  const tmpName = `tmp_${crypto.randomBytes(16).toString('hex')}.part`;
  const tmpPath = path.join(RADIO_DIR, tmpName);
  const controller = new AbortController();
  const watchdog = setTimeout(() => controller.abort(), TOTAL_TIMEOUT_MS);

  let response;
  try {
    response = await axios.get(url.toString(), {
      responseType: 'stream',
      timeout: CONNECT_TIMEOUT_MS,
      signal: controller.signal,
      maxRedirects: 3,
      headers: { 'User-Agent': 'Mozilla/5.0 (radio-fetcher)' },
      validateStatus: (s) => s === 200,
    });
  } catch (err) {
    clearTimeout(watchdog);
    if (err.code === 'ECONNABORTED' || err.name === 'CanceledError') {
      throw new Error('دانلود بیش از حد طول کشید و لغو شد.');
    }
    throw new Error('دریافت فایل از این لینک ممکن نشد: ' + (err.message || 'خطای شبکه'));
  }

  const contentType = String(response.headers['content-type'] || '').toLowerCase();
  const contentLength = parseInt(response.headers['content-length'], 10) || 0;
  if (contentLength > MAX_BYTES) {
    clearTimeout(watchdog);
    response.data.destroy();
    throw new Error(`حجم فایل بیشتر از حد مجاز (${Math.round(MAX_BYTES / 1024 / 1024)} مگابایت) است.`);
  }
  if (contentType && !contentType.includes('audio') && !contentType.includes('octet-stream') && !contentType.includes('mpeg')) {
    clearTimeout(watchdog);
    response.data.destroy();
    throw new Error('فایل موجود در این لینک از نوع صوتی نیست.');
  }

  let received = 0;
  let firstChunk = null;
  const writeStream = fs.createWriteStream(tmpPath, { mode: 0o600 });

  try {
    await new Promise((resolve, reject) => {
      response.data.on('data', (chunk) => {
        received += chunk.length;
        if (!firstChunk) firstChunk = chunk;
        if (received > MAX_BYTES) {
          reject(new Error(`حجم فایل بیشتر از حد مجاز (${Math.round(MAX_BYTES / 1024 / 1024)} مگابایت) است.`));
          response.data.destroy();
          writeStream.destroy();
        }
      });
      response.data.on('error', (e) => reject(new Error('قطع ارتباط هنگام دانلود: ' + e.message)));
      writeStream.on('error', (e) => reject(new Error('خطا در نوشتن فایل روی دیسک: ' + e.message)));
      writeStream.on('finish', resolve);
      response.data.pipe(writeStream);
    });
  } catch (err) {
    clearTimeout(watchdog);
    fs.unlink(tmpPath, () => {});
    throw err;
  }
  clearTimeout(watchdog);

  if (received === 0 || !firstChunk || !isMp3Magic(firstChunk)) {
    fs.unlink(tmpPath, () => {});
    throw new Error('فایل دریافت‌شده یک فایل MP3 معتبر نیست.');
  }

  const finalName = `radio_${crypto.randomBytes(16).toString('hex')}.mp3`;
  const finalPath = path.join(RADIO_DIR, finalName);
  fs.renameSync(tmpPath, finalPath);

  return { storedName: finalName, sizeBytes: received };
}

function deleteRadioFile(storedName) {
  const p = radioFilePath(storedName);
  if (p && fs.existsSync(p)) fs.unlink(p, () => {});
}

/**
 * دانلود لینک جدید و جایگزینی امن فایل MP3 محلی یک رادیو در دیتابیس.
 * فایل قدیمی فقط بعد از موفقیت کامل دانلود جدید حذف می‌شود.
 */
async function updateRadioMp3(pool, radioId, sourceUrl) {
  const [rows] = await pool.query('SELECT mp3_stored_name FROM radio_settings WHERE id = ?', [radioId]);
  if (!rows[0]) throw new Error('رادیو یافت نشد.');
  const oldStoredName = rows[0].mp3_stored_name;

  const { storedName, sizeBytes } = await downloadMp3(sourceUrl);

  await pool.query(
    'UPDATE radio_settings SET mp3_stored_name = ?, mp3_size_bytes = ?, mp3_downloaded_at = NOW() WHERE id = ?',
    [storedName, sizeBytes, radioId]
  );
  if (oldStoredName) deleteRadioFile(oldStoredName);
  return { storedName, sizeBytes };
}

module.exports = { downloadMp3, radioFilePath, deleteRadioFile, updateRadioMp3, RADIO_DIR };
