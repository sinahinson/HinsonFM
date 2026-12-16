const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../../db');
const { getClientIP } = require('../../helpers');
const { SecurityManager, MAX_OTP_REQUESTS, OTP_EXPIRY_SECONDS, OTP_LENGTH } = require('../../services/security');
const { sendToAdmins } = require('../../services/bale');
const captcha = require('../../services/captcha');
const siteSettings = require('../../services/siteSettings');
const ADMIN_BASE = require('../../adminPath');

const ADMIN_USER_ID = parseInt(process.env.ADMIN_USER_ID || '1', 10);
const sm = new SecurityManager();

router.get('/', async (req, res) => {
  await sm.cleanup();
  const clientIP = getClientIP(req);

  const banRemaining = await sm.isIPBanned(clientIP);
  if (banRemaining !== false) {
    const minutes = Math.ceil(banRemaining / 60);
    return res.render('admin/banned', { title: 'دسترسی مسدود شد', hideNav: true, minutes });
  }

  const isLoggedIn = req.session.admin_authenticated === true;
  if (isLoggedIn) return res.redirect(`${ADMIN_BASE}/dashboard`);

  const passwordVerified = req.session.admin_password_verified === true;
  const otpIdentifier = 'admin_' + crypto.createHash('md5').update(clientIP + 'admin_login').digest('hex');

  if (req.session.admin_login_pending && !passwordVerified) {
    // مرحله OTP
    const hasActive = await sm.hasActiveCode(otpIdentifier);
    if (!hasActive) {
      const requestCount = await sm.getOTPRequestCount(clientIP);
      if (requestCount < MAX_OTP_REQUESTS) {
        await sm.recordOTPRequest(clientIP);
        const code = await sm.generateOTP(otpIdentifier, clientIP);
        const results = await sendToAdmins(
          `🔐 _کد تأیید ورود مدیر_\n\nکد: _${code}_\n\n⏰ اعتبار: ${OTP_EXPIRY_SECONDS / 60} دقیقه\n⚠️ این کد را به کسی ندهید!`
        );
        const sentCount = Object.values(results).filter((r) => r.success).length;
        if (sentCount === 0) {
          req.session.otpError = 'خطا در ارسال پیام. لطفاً تنظیمات بات بله را بررسی کنید.';
        }
      } else {
        req.session.otpError = 'تعداد درخواست‌ها به حداکثر رسیده. لطفاً 10 دقیقه صبر کنید.';
      }
    }

    const expiryTime = await sm.getExpiryTime(otpIdentifier);
    const remaining = Math.max(0, MAX_OTP_REQUESTS - (await sm.getOTPRequestCount(clientIP)));
    const otpError = req.session.otpError || null;
    const otpSuccess = req.session.otpSuccess || null;
    delete req.session.otpError;
    delete req.session.otpSuccess;

    return res.render('admin/otp', {
      title: 'تایید هویت ادمین',
      hideNav: true,
      adminUsername: req.session.admin_username || 'Admin',
      otpError,
      otpSuccess,
      expiryTime,
      remaining,
      otpLength: OTP_LENGTH,
      hasActiveCode: await sm.hasActiveCode(otpIdentifier),
    });
  }

  const loginError = req.session.loginError || null;
  delete req.session.loginError;

  res.render('admin/login', {
    title: 'ورود به پنل مدیریت',
    hideNav: true,
    loginError,
    oldUsername: '',
  });
});

router.post('/login', async (req, res) => {
  const clientIP = getClientIP(req);
  const username = (req.body.username || '').trim();
  const password = req.body.password || '';

  const renderErr = (msg) =>
    res.render('admin/login', { title: 'ورود به پنل مدیریت', hideNav: true, loginError: msg, oldUsername: username });

  // این چک قبلاً فقط روی صفحه GET بود؛ یک اسکریپت بروت‌فورس مستقیماً POST می‌زند و آن را دور می‌زد.
  const banRemaining = await sm.isIPBanned(clientIP);
  if (banRemaining !== false) {
    const minutes = Math.ceil(banRemaining / 60);
    return res.render('admin/banned', { title: 'دسترسی مسدود شد', hideNav: true, minutes });
  }

  if (!username || !password) return renderErr('لطفاً نام کاربری و رمز عبور را وارد کنید.');

  if (siteSettings.get('captcha_enabled')) {
    const submitted = String(req.body.captcha_answer || '').trim();
    const expected = req.session.captcha_answer;
    const expired = !req.session.captcha_expires || Date.now() > req.session.captcha_expires;
    delete req.session.captcha_answer;
    delete req.session.captcha_expires;
    if (expired || expected === undefined || parseInt(submitted, 10) !== expected) {
      return renderErr('کد امنیتی تصویر اشتباه است.');
    }
  }

  const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [ADMIN_USER_ID]);
  const adminUser = rows[0];

  if (adminUser && adminUser.password && (await bcrypt.compare(password, adminUser.password))) {
    await sm.clearLoginAttempts(clientIP);

    // بازسازی سشن (session regenerate) قبل از ارتقای سطح دسترسی، برای جلوگیری از session fixation
    return req.session.regenerate((err) => {
      if (err) {
        console.error('[error] Admin session regenerate failed:', err.message);
        return renderErr('خطای سیستمی. دوباره تلاش کنید.');
      }
      req.session.admin_login_pending = true;
      req.session.admin_user_id = adminUser.id;
      req.session.admin_username = username;
      req.session.admin_login_time = Math.floor(Date.now() / 1000);
      req.session.csrf_token = crypto.randomBytes(32).toString('hex');

      sendToAdmins(
        `🔐 _ورود ادمین (مرحله رمز عبور)_\n\nکاربر: ${username}\nIP: \`${clientIP}\`\nزمان: ${new Date().toISOString()}`
      ).catch(() => {});
      console.log(`[security] Admin password stage passed - user: ${username}, IP: ${clientIP}`);

      req.session.save(() => res.redirect(`${ADMIN_BASE}`));
    });
  }

  const attempts = await sm.recordLoginAttempt(clientIP);
  if (attempts >= 5) {
    await sm.banIP(clientIP, 'تلاش‌های ناموفق ورود');
    await sendToAdmins(`❌ _IP بن شد به دلیل تلاش زیاد_\n\nIP: \`${clientIP}\``);
    console.warn(`[security] IP banned after too many failed admin login attempts - IP: ${clientIP}`);
    return renderErr('تعداد تلاش‌ها به حداکثر رسید. 15 دقیقه مسدود شدید.');
  }

  await sendToAdmins(`❌ _تلاش ورود ناموفق_\n\nکاربر: ${username}\nIP: \`${clientIP}\``);
  console.warn(`[security] Failed admin login attempt - user: ${username}, IP: ${clientIP}`);
  renderErr(`نام کاربری یا رمز عبور اشتباه است. ${5 - attempts} تلاش باقیمانده.`);
});

router.post('/verify-otp', async (req, res) => {
  const clientIP = getClientIP(req);
  const otpIdentifier = 'admin_' + crypto.createHash('md5').update(clientIP + 'admin_login').digest('hex');
  const inputCode = req.body.otp_code || '';

  if (!req.session.admin_login_pending) return res.redirect(`${ADMIN_BASE}`);

  if (!inputCode) {
    req.session.otpError = 'لطفاً کد را وارد کنید.';
    return res.redirect(`${ADMIN_BASE}`);
  }

  const result = await sm.verifyOTP(otpIdentifier, inputCode);
  if (result.success) {
    req.session.admin_password_verified = true;
    req.session.admin_authenticated = true;
    req.session.admin_verified_at = Math.floor(Date.now() / 1000);
    req.session.admin_login_time = Math.floor(Date.now() / 1000);
    delete req.session.admin_login_pending;
    await sm.clearUserData(clientIP);

    await sendToAdmins(
      `✅ _تأیید OTP موفق_\n\nکاربر: ${req.session.admin_username || 'unknown'}\nIP: \`${clientIP}\``
    );
    console.log(`[security] Admin OTP verified - user: ${req.session.admin_username || 'unknown'}, IP: ${clientIP}`);
    return res.redirect(`${ADMIN_BASE}/dashboard`);
  }

  req.session.otpError = result.error;
  await sendToAdmins(
    `❌ _کد OTP اشتباه_\n\nکاربر: ${req.session.admin_username || 'unknown'}\nIP: \`${clientIP}\`\nخطا: ${result.error}`
  );
  console.warn(`[security] Admin OTP verification failed - user: ${req.session.admin_username || 'unknown'}, IP: ${clientIP}`);
  res.redirect(`${ADMIN_BASE}`);
});

module.exports = router;
