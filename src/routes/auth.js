const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../db');
const { getClientIP } = require('../helpers');
const { sendToAdmins } = require('../services/bale');
const { jdateFa } = require('../services/jalali');
const { ensureCsrfToken } = require('../middleware/auth');
const siteSettings = require('../services/siteSettings');
const captcha = require('../services/captcha');

// -------------------- کپچای آفلاین (بدون سرویس خارجی) --------------------
// هم برای فرم ورود/ثبت‌نام کاربران، هم فرم ورود ادمین استفاده می‌شود
router.get('/captcha.svg', (req, res) => {
  const challenge = captcha.generateChallenge();
  req.session.captcha_answer = challenge.answer;
  req.session.captcha_expires = Date.now() + 5 * 60 * 1000;
  res.set('Content-Type', 'image/svg+xml');
  res.set('Cache-Control', 'no-store');
  res.send(captcha.renderSVG(challenge.text));
});

function verifyCaptcha(req) {
  if (!siteSettings.get('captcha_enabled')) return true;
  const submitted = String(req.body.captcha_answer || '').trim();
  const expected = req.session.captcha_answer;
  const expired = !req.session.captcha_expires || Date.now() > req.session.captcha_expires;
  // یک‌بارمصرف: چه درست چه غلط، بعد از یک بار استفاده پاک می‌شود (جلوگیری از حدس زدن مکرر)
  delete req.session.captcha_answer;
  delete req.session.captcha_expires;
  if (expired || expected === undefined || expected === null) return false;
  return parseInt(submitted, 10) === expected;
}
const ADMIN_BASE = require('../adminPath');

function buildLogHeader(type) {
  const headers = {
    register: '🔵 <b>لاگ ثبت‌نام</b>',
    direct: '🟡 <b>لاگ ورود</b>',
  };
  let msg = headers[type] || '⚪ <b>لاگ سیستم</b>';
  msg += '\n━━━━━━━━━━━━━━━';
  msg += `\n📅 تاریخ: ${jdateFa('Y/m/d H:i:s')}`;
  msg += '\n━━━━━━━━━━━━━━━\n';
  return msg;
}

// GET / -> صفحه ورود / ثبت‌نام
router.get('/', (req, res) => {
  if (req.session.user_id) {
    return res.redirect(req.session.is_admin ? `${ADMIN_BASE}/dashboard` : '/panel');
  }

  const csrf_token = ensureCsrfToken(req);
  const successMessage = req.session.flash_success || null;
  delete req.session.flash_success;

  let activeTab = 'login';
  if (successMessage) activeTab = 'login';
  else if (req.query.action === 'register') activeTab = 'register';

  if (!siteSettings.get('registration_open')) activeTab = 'login';

  res.render('auth/login', {
    title: 'ورود / ثبت‌نام',
    hideNav: true,
    csrf_token,
    activeTab,
    errorMessage: null,
    successMessage,
    oldUsername: '',
    expired: req.query.expired === '1',
    msg: req.query.msg || null,
  });
});

// POST /register
router.post('/register', async (req, res) => {
  const csrf_token = ensureCsrfToken(req);
  const clientIP = getClientIP(req);
  let logMessage = buildLogHeader('register') + '\n📝 <b>درخواست ثبت‌نام</b>\n';

  const renderError = (msg) =>
    res.render('auth/login', {
      title: 'ورود / ثبت‌نام',
      hideNav: true,
      csrf_token,
      activeTab: 'register',
      errorMessage: msg,
      successMessage: null,
      oldUsername: req.body.username || '',
      expired: false,
      msg: null,
    });

  if (!siteSettings.get('registration_open')) {
    return renderError('ثبت‌نام در حال حاضر غیرفعال است.');
  }

  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    logMessage += '❌ خطا: CSRF Token نامعتبر\n';
    sendToAdmins(logMessage).catch(() => {});
    return renderError('درخواست نامعتبر است. لطفاً دوباره تلاش کنید.');
  }

  if (!verifyCaptcha(req)) {
    return renderError('کد امنیتی تصویر اشتباه است. لطفاً دوباره تلاش کنید.');
  }

  const username = (req.body.username || '').trim();
  const password = req.body.password || '';
  const confirm_password = req.body.confirm_password || '';
  const referral_code = (req.body.referral_code || '').trim();

  logMessage += `👤 نام کاربری: <code>${username}</code>\n`;

  if (!username) return renderError('نام کاربری الزامی است.');
  if (username.length < 3 || username.length > 30) return renderError('نام کاربری باید بین ۳ تا ۳۰ کاراکتر باشد.');
  if (!/^[a-zA-Z0-9_]+$/.test(username)) return renderError('نام کاربری فقط می‌تواند شامل حروف انگلیسی، اعداد و آندرلاین باشد.');

  const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
  if (existing.length) return renderError('این نام کاربری قبلاً استفاده شده است.');

  if (password.length < 4) return renderError('رمز عبور باید حداقل ۴ کاراکتر باشد.');
  if (password.length > 14) return renderError('رمز عبور باید حداکثر ۱۴ کاراکتر باشد.');
  if (password !== confirm_password) return renderError('تکرار رمز عبور مطابقت ندارد.');

  if (!referral_code) return renderError('کد معرف الزامی است.');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [refRows] = await conn.query(
      'SELECT id, user_id, max_count, used_count FROM referral_codes WHERE code = ? LIMIT 1 FOR UPDATE',
      [referral_code]
    );
    const refData = refRows[0];

    if (!refData) {
      await conn.rollback();
      return renderError('کد معرف نامعتبر است.');
    }
    if (refData.used_count >= refData.max_count) {
      await conn.rollback();
      return renderError('این کد معرف به حداکثر تعداد استفاده رسیده است.');
    }

    const referrer_id = refData.user_id;
    const referral_code_id = refData.id;
    const hashedPassword = await bcrypt.hash(password, 10);

    const [insertResult] = await conn.query(
      'INSERT INTO users (ts_id, username, password, ban, referred_by, created_at) VALUES (NULL, ?, ?, 0, ?, NOW())',
      [username, hashedPassword, referrer_id]
    );
    const user_id = insertResult.insertId;

    await conn.query('UPDATE referral_codes SET used_count = used_count + 1 WHERE id = ?', [referral_code_id]);
    await conn.query(
      'INSERT INTO referral_uses (referral_code_id, referrer_user_id, new_user_id) VALUES (?, ?, ?)',
      [referral_code_id, referrer_id, user_id]
    );

    await conn.commit();

    logMessage += `✅ ثبت‌نام موفق - شناسه: ${user_id}\n`;
    sendToAdmins(logMessage).catch(() => {});

    req.session.flash_success = 'ثبت‌نام با موفقیت انجام شد! اکنون می‌توانید وارد شوید.';
    res.redirect('/');
  } catch (err) {
    await conn.rollback();
    console.error('Register error:', err);
    return renderError('خطا در ثبت‌نام. لطفاً دوباره تلاش کنید.');
  } finally {
    conn.release();
  }
});

// POST /login
router.post('/login', async (req, res) => {
  const csrf_token = ensureCsrfToken(req);
  const clientIP = getClientIP(req);
  let logMessage = buildLogHeader('direct') + '\n🔑 <b>درخواست ورود</b>\n';

  const renderError = (msg) =>
    res.render('auth/login', {
      title: 'ورود / ثبت‌نام',
      hideNav: true,
      csrf_token,
      activeTab: 'login',
      errorMessage: msg,
      successMessage: null,
      oldUsername: req.body.login_username || '',
      expired: false,
      msg: null,
    });

  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    return renderError('درخواست نامعتبر است. لطفاً دوباره تلاش کنید.');
  }

  if (!verifyCaptcha(req)) {
    return renderError('کد امنیتی تصویر اشتباه است. لطفاً دوباره تلاش کنید.');
  }

  const username = (req.body.login_username || '').trim();
  const password = req.body.login_password || '';
  const clearSessions = req.body.clear_sessions === '1';

  if (!username || !password) return renderError('نام کاربری و رمز عبور الزامی است.');

  const [rows] = await pool.query('SELECT * FROM users WHERE username = ? LIMIT 1', [username]);
  const user = rows[0];

  if (!user || !user.password || !(await bcrypt.compare(password, user.password))) {
    logMessage += `❌ ورود ناموفق برای: <code>${username}</code>\n`;
    sendToAdmins(logMessage).catch(() => {});
    console.warn(`[security] Failed login attempt - user: ${username}, IP: ${clientIP}`);
    return renderError('نام کاربری یا رمز عبور اشتباه است.');
  }

  if (user.ban) {
    return renderError('حساب کاربری شما مسدود شده است.');
  }

  const maxSessions = user.max_sessions || 1;
  const sessionStore = req.app.locals.sessionStore;

  if (clearSessions) {
    await sessionStore.forceLogoutUser(user.id);
  } else {
    const canStart = await sessionStore.canStartSession(user.id, maxSessions);
    if (!canStart) {
      return renderError(`تعداد نشست‌های فعال شما (${maxSessions}) به حداکثر رسیده است. برای ورود، گزینه «پاکسازی تمامی نشست‌ها» را فعال کنید.`);
    }
  }

  // بازسازی سشن (session regenerate) برای امنیت بیشتر، مثل session_regenerate_id در PHP
  req.session.regenerate((err) => {
    if (err) {
      console.error('[error] User session regenerate failed:', err.message);
      return renderError('خطای سیستمی. دوباره تلاش کنید.');
    }
    req.session.user_id = user.id;
    req.session.username = user.username;
    req.session.ts_id = user.ts_id || null;
    req.session.is_admin = false;
    req.session.csrf_token = crypto.randomBytes(32).toString('hex');
    req.session.login_time = Date.now();

    req.session.save(() => res.redirect('/panel'));
  });
});

// GET /logout
router.get('/logout', (req, res) => {
  if (!req.session.user_id) {
    return res.redirect('/?msg=already_logged_out');
  }
  req.session.destroy(() => {
    res.clearCookie('ADVSESSID');
    res.redirect('/?msg=logged_out');
  });
});

module.exports = router;
