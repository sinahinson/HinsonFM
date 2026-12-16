const express = require('express');
const router = express.Router();
const multer = require('multer');
const crypto = require('crypto');
const pool = require('../db');
const { requireLogin } = require('../middleware/auth');
const { getRankTag, isMessengerAdmin } = require('../services/messengerPerms');
const messengerData = require('../services/messengerData');
const fileStorage = require('../services/fileStorage');
const siteSettings = require('../services/siteSettings');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

router.use(requireLogin('/'));

async function currentUser(req) {
  const [rows] = await pool.query('SELECT id, username, `rank`, avatar_file, bio FROM users WHERE id = ?', [req.session.user_id]);
  return rows[0] || null;
}

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  next();
});

// دروازه در دست تعمیر بودن پیام‌رسان: فقط ادمین‌های پیام‌رسان (رنک ۲/۳) عبور کنند
async function maintenanceGate(req, res, next) {
  if (!siteSettings.get('messenger_maintenance_mode')) return next();
  const user = await currentUser(req);
  if (user && isMessengerAdmin(user.rank)) return next();
  res.render('messenger/maintenance', {
    title: 'پیام‌رسان',
    hideNav: false,
    active: 'messenger',
    message: siteSettings.get('messenger_maintenance_message'),
  });
}

const TOPICS_PER_PAGE = 20;

router.get('/', maintenanceGate, async (req, res) => {
  const user = await currentUser(req);
  const admin = isMessengerAdmin(user.rank);
  const search = (req.query.q || '').trim();
  const { topics, total } = await messengerData.listTopics(admin, { search, limit: TOPICS_PER_PAGE, offset: 0 });
  res.render('messenger/index', {
    title: 'پیام‌رسان',
    active: 'messenger',
    topics,
    total,
    perPage: TOPICS_PER_PAGE,
    search,
    admin,
    user,
    csrf_token: req.session.csrf_token,
  });
});

// -------------------- لود بیشتر تاپیک‌ها (صفحه‌بندی، برای وقتی تعداد تاپیک زیاد است) --------------------
router.get('/api/topics-list', async (req, res) => {
  const user = await currentUser(req);
  const admin = isMessengerAdmin(user.rank);
  const search = (req.query.q || '').trim();
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const { topics, total } = await messengerData.listTopics(admin, { search, limit: TOPICS_PER_PAGE, offset });
  res.json({ ok: true, topics, total, hasMore: offset + topics.length < total });
});

router.get('/:id(\\d+)', maintenanceGate, async (req, res) => {
  const topicId = parseInt(req.params.id, 10);
  const topic = await messengerData.getTopic(topicId);
  if (!topic) return res.status(404).render('404', { title: 'یافت نشد' });

  const user = await currentUser(req);
  const admin = isMessengerAdmin(user.rank);
  const messages = await messengerData.getMessages(topicId, { limit: 50, currentUserId: user.id });
  const pinned = await messengerData.getPinnedMessages(topicId);
  const ban = await messengerData.getActiveBan(user.id);

  res.render('messenger/topic', {
    title: topic.title,
    active: 'messenger',
    bodyDataPage: 'messenger',
    topic,
    messages,
    pinned,
    admin,
    canPost: messengerData.canPostInTopic(topic, user, admin),
    user,
    ban,
    csrf_token: req.session.csrf_token,
    uploadMaxMb: siteSettings.get('messenger_upload_max_mb'),
    getRankTag,
    allowedEmojis: messengerData.getAllowedEmojis(topic),
    allowedUserIds: messengerData.getAllowedUserIds(topic),
    starPrice: siteSettings.get('star_reaction_price'),
  });
});

// -------------------- آپلود فایل پیوست (امن) --------------------
router.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    if (siteSettings.get('messenger_maintenance_mode')) {
      const user = await currentUser(req);
      if (!user || !isMessengerAdmin(user.rank)) {
        return res.status(403).json({ ok: false, error: 'پیام‌رسان در حال حاضر در دست تعمیر است.' });
      }
    }
    if (!req.file) return res.status(400).json({ ok: false, error: 'فایلی ارسال نشده.' });
    const maxBytes = siteSettings.get('messenger_upload_max_mb') * 1024 * 1024;
    const result = fileStorage.saveMessengerAttachment(req.file.buffer, req.file.originalname, maxBytes);

    const [insertResult] = await pool.query(
      `INSERT INTO messenger_attachments (user_id, original_name, stored_name, mime_type, file_kind, size_bytes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.session.user_id, (req.file.originalname || '').slice(0, 255), result.storedName, result.mimeType, result.fileKind, result.sizeBytes]
    );

    res.json({ ok: true, attachmentId: insertResult.insertId, fileKind: result.fileKind, sizeBytes: result.sizeBytes });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'خطا در آپلود فایل.' });
  }
});

// -------------------- پخش امن فایل پیوست (فقط برای کاربران لاگین‌کرده) --------------------
// آدرس شامل آیدی کاربر آپلودکننده هم هست: /messenger/files/:userId/:attachmentId
router.get('/files/:userId(\\d+)/:attachmentId(\\d+)', async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM messenger_attachments WHERE id = ?', [req.params.attachmentId]);
  const att = rows[0];
  if (!att || String(att.user_id) !== String(req.params.userId)) return res.status(404).send('یافت نشد');

  const filePath = fileStorage.messengerFilePath(att.stored_name);
  if (!filePath) return res.status(404).send('یافت نشد');

  res.set('Content-Type', att.mime_type || 'application/octet-stream');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Disposition', `inline; filename="${encodeURIComponent(att.original_name || att.stored_name)}"`);
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) res.status(404).send('یافت نشد');
  });
});

// -------------------- تاریخچه پیام‌ها (لود بیشتر به بالا / poll به‌روزرسانی به پایین) --------------------
router.get('/api/topics/:id(\\d+)/messages', async (req, res) => {
  const topicId = parseInt(req.params.id, 10);
  const beforeId = req.query.before ? parseInt(req.query.before, 10) : null;
  const afterId = req.query.after ? parseInt(req.query.after, 10) : null;
  const messages = await messengerData.getMessages(topicId, { beforeId, afterId, limit: 50, currentUserId: req.session.user_id });
  res.json({ ok: true, messages });
});

// -------------------- مدیریت تاپیک (فقط ادمین پیام‌رسان: رنک ۲/۳) --------------------
async function requireMessengerAdminApi(req, res, next) {
  const user = await currentUser(req);
  if (!user || !isMessengerAdmin(user.rank)) return res.status(403).json({ ok: false, error: 'دسترسی ندارید.' });
  req.messengerUser = user;
  next();
}

function checkCsrfApi(req, res) {
  if (req.body.csrf_token !== req.session.csrf_token) {
    res.status(403).json({ ok: false, error: 'درخواست نامعتبر (CSRF).' });
    return false;
  }
  return true;
}

router.post('/api/topics', requireMessengerAdminApi, async (req, res) => {
  if (!checkCsrfApi(req, res)) return;
  const title = (req.body.title || '').trim().slice(0, 100);
  if (!title) return res.json({ ok: false, error: 'عنوان الزامی است.' });
  const reaction_emojis = String(req.body.reaction_emojis || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
  const allowed_user_ids = String(req.body.allowed_user_ids || '')
    .split(/[\s,]+/)
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => !Number.isNaN(n) && n > 0);
  const id = await messengerData.createTopic({
    title,
    icon: (req.body.icon || '💬').slice(0, 10),
    description: (req.body.description || '').trim().slice(0, 300),
    post_mode: req.body.post_mode,
    rate_limit_seconds: parseInt(req.body.rate_limit_seconds, 10) || 5,
    clear_interval_hours: req.body.clear_interval_hours ? parseInt(req.body.clear_interval_hours, 10) : null,
    created_by: req.messengerUser.id,
    reaction_emojis,
    allowed_user_ids,
  });
  const io = req.app.locals.io;
  io && io.emit('messenger:topics_updated');
  res.json({ ok: true, id });
});

router.post('/api/topics/:id(\\d+)', requireMessengerAdminApi, async (req, res) => {
  if (!checkCsrfApi(req, res)) return;
  const id = parseInt(req.params.id, 10);
  const title = (req.body.title || '').trim().slice(0, 100);
  if (!title) return res.json({ ok: false, error: 'عنوان الزامی است.' });
  const reaction_emojis = String(req.body.reaction_emojis || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
  const allowed_user_ids = String(req.body.allowed_user_ids || '')
    .split(/[\s,]+/)
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => !Number.isNaN(n) && n > 0);
  await messengerData.updateTopic(id, {
    title,
    icon: (req.body.icon || '💬').slice(0, 10),
    description: (req.body.description || '').trim().slice(0, 300),
    post_mode: req.body.post_mode,
    rate_limit_seconds: parseInt(req.body.rate_limit_seconds, 10) || 5,
    clear_interval_hours: req.body.clear_interval_hours ? parseInt(req.body.clear_interval_hours, 10) : null,
    is_active: req.body.is_active !== '0',
    sort_order: parseInt(req.body.sort_order, 10) || 0,
    reaction_emojis,
    allowed_user_ids,
    is_pinned: req.body.is_pinned === '1',
  });
  const io = req.app.locals.io;
  io && io.emit('messenger:topics_updated');
  res.json({ ok: true });
});

// -------------------- عکس پروفایل تاپیک (ادمین) --------------------
router.post('/api/topics/:id(\\d+)/image', requireMessengerAdminApi, upload.single('image'), async (req, res) => {
  if (!checkCsrfApi(req, res)) return;
  if (!req.file) return res.json({ ok: false, error: 'فایلی انتخاب نشده.' });
  try {
    const maxBytes = siteSettings.get('avatar_max_kb') * 1024;
    const saved = fileStorage.saveAvatar(req.file.buffer, req.file.originalname, maxBytes);
    await messengerData.setTopicImage(parseInt(req.params.id, 10), saved.storedName);
    const io = req.app.locals.io;
    io && io.emit('messenger:topics_updated');
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: false, error: err.message || 'خطا در آپلود.' });
  }
});

// -------------------- پخش امن عکس پروفایل تاپیک (فقط کاربران لاگین‌کرده) --------------------
router.get('/topic-image/:id(\\d+)', async (req, res) => {
  const topic = await messengerData.getTopic(parseInt(req.params.id, 10));
  if (!topic || !topic.image_file) return res.redirect('/public/assets/default-avatar.svg');
  const filePath = fileStorage.avatarFilePath(topic.image_file);
  if (!filePath) return res.redirect('/public/assets/default-avatar.svg');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, max-age=86400');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) res.redirect('/public/assets/default-avatar.svg');
  });
});

router.post('/api/topics/:id(\\d+)/delete', requireMessengerAdminApi, async (req, res) => {
  if (!checkCsrfApi(req, res)) return;
  await messengerData.deleteTopicCascade(parseInt(req.params.id, 10));
  const io = req.app.locals.io;
  io && io.emit('messenger:topics_updated');
  res.json({ ok: true });
});

router.post('/api/users/:id(\\d+)/unban', requireMessengerAdminApi, async (req, res) => {
  if (!checkCsrfApi(req, res)) return;
  await messengerData.unbanUser(parseInt(req.params.id, 10));
  res.json({ ok: true });
});

module.exports = router;
