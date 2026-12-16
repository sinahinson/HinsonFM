require('dotenv').config();
const express = require('express');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const path = require('path');
const http = require('http');

const { ensureSchema } = require('./src/schema');
const MySQLSessionStore = require('./src/sessionStore');
const { getClientIP } = require('./src/helpers');
const siteSettings = require('./src/services/siteSettings');
const setupRealtime = require('./src/realtime');
const ADMIN_BASE = require('./src/adminPath');

const app = express();
const httpServer = http.createServer(app);
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// امنیت: پیش‌فرض عدم اعتماد به هدرهای X-Forwarded-For/X-Real-IP است تا کسی نتواند با
// جعل این هدر، مکانیزم بن/قفل‌شدن بر اساس IP (لاگین ادمین، OTP) را دور بزند.
// اگر برنامه پشت یک ریورس‌پروکسی واقعی (Nginx/Cloudflare/...) اجرا می‌شود، تعداد hopهای
// پروکسی را در TRUST_PROXY بگذارید (مثلاً TRUST_PROXY=1)؛ در غیر این صورت خالی بگذارید.
const trustProxyEnv = process.env.TRUST_PROXY;
if (trustProxyEnv === undefined || trustProxyEnv === '') {
  app.set('trust proxy', false);
} else if (/^\d+$/.test(trustProxyEnv)) {
  app.set('trust proxy', parseInt(trustProxyEnv, 10));
} else {
  app.set('trust proxy', trustProxyEnv); // مثلاً 'loopback' یا لیست IP پروکسی مورد اعتماد
}

app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/public', express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// نسخه‌ی asset: هر بار سرور بالا می‌آید یک مقدار جدید می‌گیرد تا با اضافه کردنش به
// انتهای لینک فایل‌های CSS/JS (?v=...) مرورگر کاربر بعد از هر آپدیت/دیپلوی، فایل تازه را
// بگیرد نه نسخه‌ی کش‌شده‌ی قدیمی را.
const ASSET_VERSION = Date.now();
app.use((req, res, next) => {
  res.locals.assetVersion = ASSET_VERSION;
  next();
});

// هدرهای امنیتی پایه (معادل بخش اصلی helmet، بدون افزودن دیپندنسی جدید)
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-XSS-Protection', '0'); // این هدر قدیمی و در مرورگرهای جدید بی‌اثره؛ صراحتاً غیرفعالش می‌کنیم تا رفتار غیرمنتظره ایجاد نکنه
  if (process.env.COOKIE_SECURE === 'true') {
    res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
});

const SESSION_SECRET = process.env.SESSION_SECRET || 'dev_secret_change_me';
if (
  SESSION_SECRET === 'dev_secret_change_me' ||
  SESSION_SECRET.length < 32 ||
  /^(.)\1*$/.test(SESSION_SECRET.replace(/[-_]/g, '')) // مثل "11111111-222222-333333"
) {
  console.warn('[security] WARNING: SESSION_SECRET is weak or default. Set a long random value (32+ chars) in .env:');
  console.warn('    node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
}

const sessionStore = new MySQLSessionStore({ timeout: 7 * 24 * 60 * 60 }); // ۷ روز بی‌فعالیتی، مطابق درخواست
app.locals.sessionStore = sessionStore;

const sessionMiddleware = session({
  name: 'ADVSESSID',
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: sessionStore,
  cookie: {
    maxAge: 1000 * 60 * 60 * 24 * 30, // ۳۰ روز، مطابق نسخه PHP
    httpOnly: true,
    sameSite: 'lax',
    // فقط وقتی COOKIE_SECURE=true باشد (یعنی پشت HTTPS واقعی اجرا می‌شود) کوکی Secure می‌شود.
    // روی HTTP ساده این را true نکنید وگرنه مرورگر کوکی سشن را اصلاً ارسال نمی‌کند.
    secure: process.env.COOKIE_SECURE === 'true',
  },
});
app.use(sessionMiddleware);

// تنظیمات عمومی سایت (نام سایت، وضعیت ثبت‌نام، فروشگاه و ...) در همه صفحات در دسترس باشد
app.use((req, res, next) => {
  res.locals.settings = siteSettings.getPublicSettings();
  res.locals.rankTags = require('./src/services/messengerPerms').RANK_TAGS;
  res.locals.adminBase = ADMIN_BASE;
  res.locals.icon = require('./src/services/icons').icon;

  // جاسازی امن JSON داخل تگ <script>: JSON.stringify به‌تنهایی کاراکتر '<' را escape نمی‌کند،
  // پس یک مقدار مثل search query کاربر که شامل "</script><script>..." باشد می‌تواند از تگ اسکریپت
  // خارج شده و کد دلخواه اجرا کند (XSS منعکس‌شده). این تابع همیشه باید برای جاسازی JSON در <script> استفاده شود.
  res.locals.jsonScript = (value) =>
    JSON.stringify(value)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');

  // جاسازی امن JSON داخل یک attribute با کوتیشن دوتایی (مثل onclick="...")
  res.locals.jsonAttr = (value) =>
    JSON.stringify(value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  next();
});

// تشخیص درخواست‌های ناوبری AJAX (SPA-shell) تا فقط محتوای داخلی صفحه رندر شود، نه کل HTML
app.use((req, res, next) => {
  res.locals.isFragment = req.get('X-Fragment') === '1';
  next();
});

// ذخیره IP/UserAgent داخل سشن تا استور بتونه توی جدول user_sessions ثبتشون کنه
app.use((req, res, next) => {
  if (req.session) {
    req.session.__ip = getClientIP(req);
    req.session.__ua = req.headers['user-agent'] || '';
  }
  res.locals.session = req.session;
  next();
});

// جلوگیری از کش صفحات داینامیک (مثل چیزی که admin.php ست می‌کرد)
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.set('Pragma', 'no-cache');
  next();
});

// حالت در دست تعمیر کل سایت: هیچ‌کس (نه ورود، نه خروج، نه هیچ صفحه‌ای) نمی‌تواند
// جز پنل مدیریت (تا خود ادمین بتواند دوباره خاموشش کند) و فایل‌های استاتیک.
app.use((req, res, next) => {
  if (!siteSettings.get('maintenance_mode')) return next();
  if (req.path.startsWith(ADMIN_BASE)) return next();
  if (req.path.startsWith('/public') || req.path.startsWith('/socket.io')) return next();

  if (req.method !== 'GET') {
    return res.status(503).json({ ok: false, error: 'سایت در حال حاضر در دست تعمیر است.' });
  }
  res.status(503).render('maintenance', {
    title: 'در دست تعمیر',
    hideNav: true,
    message: siteSettings.get('maintenance_message'),
  });
});

// ---------------- Routes ----------------
app.use('/', require('./src/routes/auth'));
app.use('/panel/settings', require('./src/routes/panelSettings'));
app.use('/panel', require('./src/routes/panel'));
app.use('/shop', require('./src/routes/shop'));
app.use('/donate', require('./src/routes/donate'));
app.use('/radio', require('./src/routes/radio'));
app.use('/status', require('./src/routes/status'));
app.use('/heartbeat', require('./src/routes/heartbeat'));
app.use('/messenger', require('./src/routes/messenger'));
app.use('/profile', require('./src/routes/profile'));

app.use(ADMIN_BASE, require('./src/routes/admin/auth'));
app.use(ADMIN_BASE, require('./src/routes/admin/dashboard'));
app.use(`${ADMIN_BASE}/users`, require('./src/routes/admin/users'));
app.use(`${ADMIN_BASE}/donates`, require('./src/routes/admin/donates'));
app.use(`${ADMIN_BASE}/radios`, require('./src/routes/admin/radios'));
app.use(`${ADMIN_BASE}/settings`, require('./src/routes/admin/settings'));
app.use(`${ADMIN_BASE}/shop-avatars`, require('./src/routes/admin/shopAvatars'));
app.use(`${ADMIN_BASE}/uploads`, require('./src/routes/admin/uploads'));

app.use((req, res) => {
  res.status(404).render('404', { title: 'صفحه یافت نشد' });
});

app.use((err, req, res, next) => {
  console.error('[error] Unhandled request error:', err);
  res.status(500).send('خطای داخلی سرور رخ داد. لطفاً بعداً تلاش کنید.');
});

async function start() {
  try {
    await ensureSchema();
    await siteSettings.loadSettings();
  } catch (err) {
    console.error('[error] Failed to connect to / initialize the database:', err.message);
    console.error('        Please check DB_HOST/DB_USER/DB_PASSWORD/DB_NAME in your .env file.');
    process.exit(1);
  }

  // اتصال به Redis (برای rate-limit پیام‌رسان و حضور آنلاین). اگر در دسترس نباشد،
  // برنامه با یک فال‌بک حافظه‌ای کار می‌کند و کرش نمی‌کند.
  require('./src/services/redis').connect();

  // پاکسازی دوره‌ای سشن‌های منقضی (معادل gc در advanced_session.php)
  setInterval(() => {
    sessionStore.gc().catch((e) => console.error('[error] Session GC failed:', e.message));
  }, 15 * 60 * 1000);

  const io = setupRealtime(httpServer, sessionMiddleware);
  siteSettings.setIO(io);
  app.locals.io = io;

  require('./src/services/scheduler').startScheduler();

  httpServer.listen(PORT, () => {
    console.log(`[server] Listening on http://localhost:${PORT}`);
  });
}

start();
