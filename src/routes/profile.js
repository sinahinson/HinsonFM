const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const pool = require('../db');
const { requireLogin } = require('../middleware/auth');
const { getRankTag } = require('../services/messengerPerms');
const fileStorage = require('../services/fileStorage');
const shopAvatars = require('../services/shopAvatars');

router.use(requireLogin('/'));

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  next();
});

// -------------------- مشاهده پروفایل یک کاربر (با کلیک روی نام او در چت) --------------------
router.get('/:id(\\d+)', async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, username, `rank`, bio, bio_unlocked, active_shop_avatar_id, created_at, point FROM users WHERE id = ?',
    [req.params.id]
  );
  const profileUser = rows[0];
  if (!profileUser) return res.status(404).render('404', { title: 'یافت نشد' });

  res.render('profile', {
    title: `پروفایل ${profileUser.username}`,
    active: '',
    profileUser,
    isSelf: profileUser.id === req.session.user_id,
    rankTag: getRankTag(profileUser.rank),
    csrf_token: req.session.csrf_token,
    flash_success: req.session.flash_success || null,
    flash_error: req.session.flash_error || null,
  });
  delete req.session.flash_success;
  delete req.session.flash_error;
});

// -------------------- آپدیت بایو (فقط اگر از فروشگاه خریداری/باز شده باشد) --------------------
router.post('/update-bio', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = 'درخواست نامعتبر.';
    return res.redirect(`/profile/${req.session.user_id}`);
  }
  const [rows] = await pool.query('SELECT bio_unlocked FROM users WHERE id = ?', [req.session.user_id]);
  if (!rows[0] || !rows[0].bio_unlocked) {
    req.session.flash_error = 'برای تنظیم بایو، ابتدا آن را از فروشگاه تهیه کنید.';
    return res.redirect(`/profile/${req.session.user_id}`);
  }
  const bio = (req.body.bio || '').replace(/<[^>]*>/g, '').trim().slice(0, 160);
  await pool.query('UPDATE users SET bio = ? WHERE id = ?', [bio, req.session.user_id]);
  req.session.flash_success = 'بایو بروزرسانی شد.';
  res.redirect(`/profile/${req.session.user_id}`);
});

// -------------------- انتخاب یکی از آواتارهای خریداری‌شده به‌عنوان آواتار فعال --------------------
router.post('/set-avatar', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = 'درخواست نامعتبر.';
    return res.redirect(`/profile/${req.session.user_id}`);
  }
  const avatarId = parseInt(req.body.avatar_id, 10);
  const owned = await shopAvatars.hasPurchased(req.session.user_id, avatarId);
  if (!owned) {
    req.session.flash_error = 'شما این آواتار را خریداری نکرده‌اید.';
    return res.redirect(`/profile/${req.session.user_id}`);
  }
  await shopAvatars.setActiveAvatar(req.session.user_id, avatarId);
  req.session.flash_success = 'آواتار فعال تغییر کرد.';
  res.redirect(`/profile/${req.session.user_id}`);
});

// -------------------- پخش امن آواتار فعال یک کاربر (فقط برای کاربران لاگین‌کرده) --------------------
router.get('/avatar/:userId(\\d+)', async (req, res) => {
  const [rows] = await pool.query('SELECT active_shop_avatar_id FROM users WHERE id = ?', [req.params.userId]);
  const avatarShopId = rows[0] && rows[0].active_shop_avatar_id;
  if (!avatarShopId) return res.redirect('/public/assets/default-avatar.svg');

  const item = await shopAvatars.getById(avatarShopId);
  if (!item) return res.redirect('/public/assets/default-avatar.svg');

  const filePath = fileStorage.avatarFilePath(item.stored_name);
  if (!filePath) return res.redirect('/public/assets/default-avatar.svg');

  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, max-age=86400');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) res.redirect('/public/assets/default-avatar.svg');
  });
});

// -------------------- پخش امن تصویر پیش‌نمایش آواتار فروشگاه (برای مرور/خرید - فقط کاربران لاگین‌کرده) --------------------
router.get('/shop-avatar/:avatarId(\\d+)', async (req, res) => {
  const item = await shopAvatars.getById(parseInt(req.params.avatarId, 10));
  if (!item) return res.redirect('/public/assets/default-avatar.svg');

  const filePath = fileStorage.avatarFilePath(item.stored_name);
  if (!filePath) return res.redirect('/public/assets/default-avatar.svg');

  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, max-age=86400');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) res.redirect('/public/assets/default-avatar.svg');
  });
});

module.exports = router;
