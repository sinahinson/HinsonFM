const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MESSENGER_DIR = path.join(__dirname, '..', '..', 'storage', 'messenger');
const AVATAR_DIR = path.join(__dirname, '..', '..', 'storage', 'avatars');

fs.mkdirSync(MESSENGER_DIR, { recursive: true });
fs.mkdirSync(AVATAR_DIR, { recursive: true });

/**
 * فقط همین فرمت‌ها برای پیوست‌های پیام‌رسان مجازند (دقیقاً طبق درخواست: ویس/ویدیو/mp3/mp4).
 * هیچ فرمت اجرایی/اسکریپتی/HTML به هیچ عنوان اضافه نشود.
 */
const MESSENGER_ALLOWED = {
  mp3: { kind: 'audio', mimes: ['audio/mpeg', 'audio/mp3'] },
  mp4: { kind: 'video', mimes: ['video/mp4'] },
  m4a: { kind: 'audio', mimes: ['audio/mp4', 'audio/x-m4a', 'audio/aac'] },
  ogg: { kind: 'voice', mimes: ['audio/ogg', 'video/ogg', 'application/ogg'] },
  webm: { kind: 'voice', mimes: ['audio/webm', 'video/webm'] },
  wav: { kind: 'audio', mimes: ['audio/wav', 'audio/x-wav', 'audio/wave'] },
  jpg: { kind: 'image', mimes: ['image/jpeg'] },
  jpeg: { kind: 'image', mimes: ['image/jpeg'] },
  png: { kind: 'image', mimes: ['image/png'] },
};

const AVATAR_ALLOWED = {
  jpg: { mimes: ['image/jpeg'] },
  jpeg: { mimes: ['image/jpeg'] },
  png: { mimes: ['image/png'] },
  webp: { mimes: ['image/webp'] },
};

// بررسی بایت‌های ابتدایی فایل (magic number) تا مطمئن شویم پسوند جعلی نیست
function detectRealType(buffer) {
  if (buffer.length < 12) return null;
  const hex = buffer.subarray(0, 12).toString('hex');
  const ascii4 = buffer.subarray(0, 4).toString('ascii');
  const ascii8 = buffer.subarray(4, 12).toString('ascii');

  if (hex.startsWith('494433') || hex.startsWith('fffb') || hex.startsWith('fff3') || hex.startsWith('fff2')) return 'mp3';
  if (ascii8.includes('ftyp')) return buffer.subarray(8, 12).toString('ascii').includes('M4A') ? 'm4a' : 'mp4';
  if (ascii4 === 'OggS') return 'ogg';
  if (hex.startsWith('1a45dfa3')) return 'webm';
  if (ascii4 === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE') return 'wav';
  if (hex.startsWith('ffd8ff')) return 'jpg';
  if (hex.startsWith('89504e47')) return 'png';
  if (ascii4 === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

function extOf(filename) {
  const parts = String(filename || '').split('.');
  return parts.length > 1 ? parts.pop().toLowerCase() : '';
}

/**
 * اعتبارسنجی کامل و ذخیره‌سازی امن یک فایل پیوست پیام‌رسان.
 * ورودی: بافر فایل + نام اصلی + سایز مجاز (بایت)
 * throws Error با پیام فارسی قابل نمایش به کاربر در صورت رد شدن
 */
function saveMessengerAttachment(buffer, originalName, maxBytes) {
  if (!buffer || !buffer.length) throw new Error('فایل خالی است.');
  if (buffer.length > maxBytes) throw new Error(`حجم فایل بیشتر از حد مجاز (${Math.round(maxBytes / 1024 / 1024)} مگابایت) است.`);

  const claimedExt = extOf(originalName);
  if (!MESSENGER_ALLOWED[claimedExt]) {
    throw new Error('فرمت فایل مجاز نیست. فرمت‌های مجاز: mp3, mp4, m4a, ogg, webm, wav');
  }

  const realType = detectRealType(buffer);
  if (!realType || !MESSENGER_ALLOWED[realType]) {
    throw new Error('محتوای فایل با فرمت اعلام‌شده مطابقت ندارد یا فرمت پشتیبانی نمی‌شود.');
  }
  // اجازه نده کسی با تغییر پسوند، نوع واقعی فایل رو دستکاری کنه (مثلا mp4 واقعی رو mp3 معرفی کنه) مگر در گروه‌های هم‌خانواده مجاز
  const compatibleGroups = [
    ['mp3'], ['mp4', 'm4a'], ['ogg'], ['webm'], ['wav'], ['jpg', 'jpeg'], ['png'],
  ];
  const sameGroup = compatibleGroups.some((g) => g.includes(claimedExt) && g.includes(realType));
  const finalExt = sameGroup ? claimedExt : realType;
  if (!MESSENGER_ALLOWED[finalExt]) throw new Error('فرمت فایل مجاز نیست.');

  const storedName = crypto.randomBytes(24).toString('hex') + '.' + finalExt;
  const fullPath = path.join(MESSENGER_DIR, storedName);
  fs.writeFileSync(fullPath, buffer, { mode: 0o600 });

  return {
    storedName,
    mimeType: MESSENGER_ALLOWED[finalExt].mimes[0],
    fileKind: MESSENGER_ALLOWED[finalExt].kind,
    sizeBytes: buffer.length,
  };
}

function saveAvatar(buffer, originalName, maxBytes) {
  if (!buffer || !buffer.length) throw new Error('فایل خالی است.');
  if (buffer.length > maxBytes) throw new Error(`حجم عکس نباید بیشتر از ${Math.round(maxBytes / 1024)} کیلوبایت باشد.`);

  const claimedExt = extOf(originalName);
  if (!AVATAR_ALLOWED[claimedExt]) throw new Error('فرمت عکس مجاز نیست. فقط jpg, jpeg, png, webp.');

  const realType = detectRealType(buffer);
  const normalizedReal = realType === 'jpg' ? 'jpg' : realType;
  if (!normalizedReal || !AVATAR_ALLOWED[normalizedReal]) {
    throw new Error('محتوای فایل یک عکس معتبر نیست.');
  }

  const storedName = crypto.randomBytes(24).toString('hex') + '.' + normalizedReal;
  const fullPath = path.join(AVATAR_DIR, storedName);
  fs.writeFileSync(fullPath, buffer, { mode: 0o600 });
  return { storedName, mimeType: `image/${normalizedReal === 'jpg' ? 'jpeg' : normalizedReal}` };
}

function messengerFilePath(storedName) {
  // جلوگیری از path traversal: فقط نام فایل ساده، بدون / یا ..
  if (!/^[a-f0-9]{48}\.[a-z0-9]+$/.test(storedName)) return null;
  return path.join(MESSENGER_DIR, storedName);
}

function avatarFilePath(storedName) {
  if (!/^[a-f0-9]{48}\.[a-z0-9]+$/.test(storedName)) return null;
  return path.join(AVATAR_DIR, storedName);
}

function deleteMessengerFile(storedName) {
  const p = messengerFilePath(storedName);
  if (p && fs.existsSync(p)) fs.unlinkSync(p);
}

function deleteAvatarFile(storedName) {
  const p = avatarFilePath(storedName);
  if (p && fs.existsSync(p)) fs.unlinkSync(p);
}

module.exports = {
  MESSENGER_ALLOWED,
  AVATAR_ALLOWED,
  saveMessengerAttachment,
  saveAvatar,
  messengerFilePath,
  avatarFilePath,
  deleteMessengerFile,
  deleteAvatarFile,
};
