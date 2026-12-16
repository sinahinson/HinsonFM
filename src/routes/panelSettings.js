const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { requireLogin } = require('../middleware/auth');
const shopAvatars = require('../services/shopAvatars');
const { jdateFa } = require('../services/jalali');

const PASSWORD_CHANGE_MIN_SESSION_AGE_MS = 3 * 24 * 60 * 60 * 1000; // ۳ روز

router.use(requireLogin('/'));

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  // اگر این نشست از قبل از این قابلیت ساخته شده (login_time ندارد)، از همین لحظه پایه‌گذاری می‌شود
  // تا کاربران فعلی برای همیشه از تغییر رمز عبور محروم نشوند؛ نشست‌های تازه‌ی بعد از این هنوز ۳ روز صبر می‌کنند.
  if (!req.session.login_time) req.session.login_time = Date.now();
  next();
});

router.get('/', async (req, res) => {
  const user_id = req.session.user_id;
  const [userRows] = await pool.query(
    'SELECT id, username, bio, bio_unlocked, active_shop_avatar_id, created_at FROM users WHERE id = ?',
    [user_id]
  );
  const user = userRows[0];
  if (!user) return res.redirect('/panel');

  const sessionStore = req.app.locals.sessionStore;
  const rawSessions = await sessionStore.getActiveSessions(user_id);
  const sessions = rawSessions.map((s) => ({
    ...s,
    isCurrent: s.session_id === req.sessionID,
  }));

  const ownedAvatars = await shopAvatars.getOwnedAvatarsWithDetails(user_id);

  const sessionAgeMs = Date.now() - (req.session.login_time || Date.now());
  const canChangePassword = sessionAgeMs >= PASSWORD_CHANGE_MIN_SESSION_AGE_MS;
  const daysUntilPasswordChange = Math.max(0, Math.ceil((PASSWORD_CHANGE_MIN_SESSION_AGE_MS - sessionAgeMs) / 86400000));

  const flash_success = req.session.flash_success || null;
  const flash_error = req.session.flash_error || null;
  delete req.session.flash_success;
  delete req.session.flash_error;

  res.render('panel_settings', {
    title: 'تنظیمات حساب',
    active: 'panel_settings',
    user,
    sessions,
    ownedAvatars,
    canChangePassword,
    daysUntilPasswordChange,
    csrfToken: req.session.csrf_token,
    flash_success,
    flash_error,
    jdateFa,
  });
});

// -------------------- تغییر رمز عبور (فقط اگر نشست حداقل ۳ روز از آن گذشته باشد) --------------------
router.post('/change-password', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = 'درخواست نامعتبر.';
    return res.redirect('/panel/settings');
  }

  const sessionAgeMs = Date.now() - (req.session.login_time || Date.now());
  if (sessionAgeMs < PASSWORD_CHANGE_MIN_SESSION_AGE_MS) {
    req.session.flash_error = 'برای تغییر رمز عبور، نشست ورود شما باید حداقل ۳ روز از آن گذشته باشد.';
    return res.redirect('/panel/settings');
  }

  const currentPassword = req.body.current_password || '';
  const newPassword = req.body.new_password || '';
  const newPasswordConfirm = req.body.new_password_confirm || '';

  if (newPassword.length < 4) {
    req.session.flash_error = 'رمز عبور جدید باید حداقل ۴ کاراکتر باشد.';
    return res.redirect('/panel/settings');
  }
  if (newPassword.length > 14) {
    req.session.flash_error = 'رمز عبور جدید باید حداکثر ۱۴ کاراکتر باشد.';
    return res.redirect('/panel/settings');
  }
  if (newPassword !== newPasswordConfirm) {
    req.session.flash_error = 'رمز عبور جدید و تکرار آن یکسان نیستند.';
    return res.redirect('/panel/settings');
  }

  const [rows] = await pool.query('SELECT password FROM users WHERE id = ?', [req.session.user_id]);
  const user = rows[0];
  if (!user || !user.password || !(await bcrypt.compare(currentPassword, user.password))) {
    req.session.flash_error = 'رمز عبور فعلی اشتباه است.';
    return res.redirect('/panel/settings');
  }

  const hashed = await bcrypt.hash(newPassword, 10);
  await pool.query('UPDATE users SET password = ? WHERE id = ?', [hashed, req.session.user_id]);
  req.session.flash_success = '✅ رمز عبور با موفقیت تغییر کرد.';
  res.redirect('/panel/settings');
});

// -------------------- ویرایش بایو (فقط اگر خریداری/باز شده باشد) --------------------
router.post('/update-bio', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = 'درخواست نامعتبر.';
    return res.redirect('/panel/settings');
  }
  const [rows] = await pool.query('SELECT bio_unlocked FROM users WHERE id = ?', [req.session.user_id]);
  if (!rows[0] || !rows[0].bio_unlocked) {
    req.session.flash_error = 'برای تنظیم بایو، ابتدا آن را از فروشگاه تهیه کنید.';
    return res.redirect('/panel/settings');
  }
  const bio = (req.body.bio || '').replace(/<[^>]*>/g, '').trim().slice(0, 160);
  await pool.query('UPDATE users SET bio = ? WHERE id = ?', [bio, req.session.user_id]);
  req.session.flash_success = '✅ بایو بروزرسانی شد.';
  res.redirect('/panel/settings');
});

// -------------------- انتخاب یکی از آواتارهای خریداری‌شده به‌عنوان آواتار فعال --------------------
router.post('/set-avatar', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = 'درخواست نامعتبر.';
    return res.redirect('/panel/settings');
  }
  const avatarId = parseInt(req.body.avatar_id, 10);
  const owned = await shopAvatars.hasPurchased(req.session.user_id, avatarId);
  if (!owned) {
    req.session.flash_error = 'شما این آواتار را خریداری نکرده‌اید.';
    return res.redirect('/panel/settings');
  }
  await shopAvatars.setActiveAvatar(req.session.user_id, avatarId);
  req.session.flash_success = '✅ آواتار فعال تغییر کرد.';
  res.redirect('/panel/settings');
});

// -------------------- پایان‌دادن به یک نشست دیگر (نه نشست فعلی) --------------------
router.post('/logout-session', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = 'درخواست نامعتبر.';
    return res.redirect('/panel/settings');
  }
  const sessionId = req.body.session_id || '';
  if (sessionId === req.sessionID) {
    req.session.flash_error = 'برای خروج از نشست فعلی، از دکمه‌ی «خروج» استفاده کنید.';
    return res.redirect('/panel/settings');
  }
  // فقط در صورتی که این نشست واقعاً متعلق به همین کاربر باشد حذف می‌شود
  await pool.query('DELETE FROM user_sessions WHERE session_id = ? AND user_id = ?', [sessionId, req.session.user_id]);
  req.session.flash_success = '✅ آن نشست پایان یافت.';
  res.redirect('/panel/settings');
});

// -------------------- پایان‌دادن به همه‌ی نشست‌های دیگر --------------------
router.post('/logout-others', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = 'درخواست نامعتبر.';
    return res.redirect('/panel/settings');
  }
  await pool.query('DELETE FROM user_sessions WHERE user_id = ? AND session_id != ?', [req.session.user_id, req.sessionID]);
  req.session.flash_success = '✅ همه‌ی نشست‌های دیگر پایان یافتند.';
  res.redirect('/panel/settings');
});

module.exports = router;
