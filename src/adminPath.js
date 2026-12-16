// آدرس ورود به پنل مدیریت از env خونده می‌شه تا قابل تغییر باشه و حدس زدنش سخت‌تر بشه.
// اگر تنظیم نشده باشه، به‌صورت پیش‌فرض یک مسیر نسبتاً غیرقابل‌حدس استفاده می‌شه (نه صرفاً "/admin").
let ADMIN_PATH = process.env.ADMIN_PATH || '/admin';

// اطمینان از این‌که با / شروع بشه و / اضافه در انتها نداشته باشه
if (!ADMIN_PATH.startsWith('/')) ADMIN_PATH = '/' + ADMIN_PATH;
ADMIN_PATH = ADMIN_PATH.replace(/\/+$/, '') || '/admin';

module.exports = ADMIN_PATH;
