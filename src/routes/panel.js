const express = require('express');
const axios = require('axios');
const router = express.Router();
const pool = require('../db');
const { requireLogin } = require('../middleware/auth');
const { generateReferral } = require('../helpers');
const { addRankToUser } = require('../services/teamspeak');
const { jdateFa } = require('../services/jalali');
const siteSettings = require('../services/siteSettings');

router.use(requireLogin('/'));

router.get('/', async (req, res) => {
  const user_id = req.session.user_id;

  const [userRows] = await pool.query('SELECT * FROM users WHERE id = ?', [user_id]);
  const user = userRows[0] || {};

  const displayName = user.username || 'کاربر';
  const createdAt = user.created_at || new Date();
  const hasLinkedTS = !!user.ts_id;
  const userPoints = user.point || 0;
  const maxSessions = user.max_sessions || 0;

  const [rankRows] = await pool.query(
    `SELECT COUNT(*) + 1 as rnk FROM users u1
     WHERE u1.point > (SELECT COALESCE(u2.point, 0) FROM users u2 WHERE u2.id = ?)`,
    [user_id]
  );
  const myRank = rankRows[0].rnk || 1;

  const [topUsers] = await pool.query('SELECT id, username, point FROM users ORDER BY point DESC LIMIT 3');

  const [topDonors] = await pool.query(
    `SELECT username, SUM(CAST(amount AS UNSIGNED)) as total_amount
     FROM donates WHERE username != 'ناشناس' GROUP BY username ORDER BY total_amount DESC LIMIT 3`
  );

  const [donateRows] = await pool.query(
    'SELECT COALESCE(SUM(amount_numeric), 0) as total_donate FROM donates WHERE username = ?',
    [displayName]
  );
  const totalDonate = donateRows[0].total_donate || 0;

  const [totalRows] = await pool.query('SELECT COUNT(*) as total FROM users');
  const totalUsers = totalRows[0].total || 0;

  const [refRows] = await pool.query('SELECT code, used_count, max_count FROM referral_codes WHERE user_id = ?', [user_id]);
  const ref = refRows[0] || {};
  const hasCode = !!ref.code;
  const used_count = ref.used_count || 0;
  const max_count = ref.max_count || 1;
  const percentage = max_count > 0 ? Math.min(100, Math.round((used_count / max_count) * 100)) : 0;

  const daysSinceRegistration = Math.floor((Date.now() - new Date(createdAt).getTime()) / 86400000);
  const canCreateCode = daysSinceRegistration >= 7 && !hasCode;

  const accountTypeMap = { 4: 'تایید شده ✅', 3: 'بنیان‌گذار 👑', 2: 'ادمین 🛡️', 1: 'حامی مالی 💚' };
  const accountType = accountTypeMap[user.rank] || 'عادی 👤';

  if (!req.session.csrf_token) {
    req.session.csrf_token = require('crypto').randomBytes(32).toString('hex');
  }

  const [allEditableRadios] = await pool.query(
    'SELECT id, title, icon, mp3_url, mp3_stored_name, mp3_size_bytes, editor_user_ids FROM radio_settings WHERE user_editable = 1 AND editor_user_ids IS NOT NULL'
  );
  const myEditableRadios = allEditableRadios.filter((r) => {
    try {
      const ids = JSON.parse(r.editor_user_ids || '[]');
      return Array.isArray(ids) && ids.includes(user_id);
    } catch (e) {
      return false;
    }
  });

  res.render('panel', {
    title: 'پنل کاربری',
    active: 'panel',
    user,
    displayName,
    createdAt,
    hasLinkedTS,
    userPoints,
    maxSessions,
    myRank,
    topUsers,
    topDonors,
    totalDonate,
    totalUsers,
    hasCode,
    ref,
    used_count,
    max_count,
    percentage,
    daysSinceRegistration,
    canCreateCode,
    accountType,
    csrfToken: req.session.csrf_token,
    createCodeError: req.session.createCodeError || null,
    tsLinkError: req.session.tsLinkError || null,
    tsLinkSuccess: req.session.tsLinkSuccess || null,
    tsServerAddress: siteSettings.get('teamspeak_server_address'),
    tsServerPort: siteSettings.get('teamspeak_server_port'),
    myEditableRadios,
    jdateFa,
  });

  delete req.session.createCodeError;
  delete req.session.tsLinkError;
  delete req.session.tsLinkSuccess;
});

// ساخت کد معرف
router.post('/create-referral', async (req, res) => {
  const user_id = req.session.user_id;

  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    req.session.createCodeError = 'درخواست نامعتبر.';
    return res.redirect('/panel');
  }

  const [existingRows] = await pool.query('SELECT id, code FROM referral_codes WHERE user_id = ?', [user_id]);
  if (existingRows[0]) {
    req.session.createCodeError = `شما قبلاً کد معرف دارید: ${existingRows[0].code}`;
    return res.redirect('/panel');
  }

  const [userRows] = await pool.query('SELECT created_at FROM users WHERE id = ?', [user_id]);
  const userDate = userRows[0];
  if (!userDate) return res.redirect('/panel');

  const days = Math.floor((Date.now() - new Date(userDate.created_at).getTime()) / 86400000);
  if (days < 7) {
    req.session.createCodeError = `برای ساخت کد معرف، باید حداقل ۷ روز از عضویت بگذرد. (${7 - days} روز باقی‌مانده)`;
    return res.redirect('/panel');
  }

  try {
    const newCode = await generateReferral();
    await pool.query('INSERT INTO referral_codes (user_id, code, used_count, max_count) VALUES (?, ?, 0, 2)', [user_id, newCode]);
    res.redirect('/panel');
  } catch (err) {
    console.error('[panel] Referral code creation failed:', err.message);
    req.session.createCodeError = 'خطا در ایجاد کد معرف.';
    res.redirect('/panel');
  }
});

// به‌روزرسانی لینک MP3 محلی یک رادیو توسط کاربری که ادمین برایش اجازه داده (نه استریم زنده)
router.post('/radio-link/:id(\\d+)', async (req, res) => {
  const user_id = req.session.user_id;
  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    return res.status(403).json({ ok: false, error: 'درخواست نامعتبر (CSRF).' });
  }
  const radioId = parseInt(req.params.id, 10);
  const sourceUrl = (req.body.source_url || '').trim();
  if (!sourceUrl) return res.status(400).json({ ok: false, error: 'لینک را وارد کنید.' });

  try {
    const [rows] = await pool.query(
      'SELECT id, user_editable, editor_user_ids FROM radio_settings WHERE id = ?',
      [radioId]
    );
    const radio = rows[0];
    if (!radio || !radio.user_editable) {
      return res.status(403).json({ ok: false, error: 'اجازه‌ی دسترسی ندارید.' });
    }
    let allowedIds = [];
    try { allowedIds = JSON.parse(radio.editor_user_ids || '[]'); } catch (e) { allowedIds = []; }
    if (!Array.isArray(allowedIds) || !allowedIds.includes(user_id)) {
      return res.status(403).json({ ok: false, error: 'اجازه‌ی دسترسی ندارید.' });
    }

    const { updateRadioMp3 } = require('../services/radioDownload');
    const result = await updateRadioMp3(pool, radioId, sourceUrl);
    res.json({ ok: true, sizeBytes: result.sizeBytes });
  } catch (err) {
    // هر خطایی (شبکه، حجم، نوع فایل نامعتبر، دیتابیس) اینجا امن مدیریت می‌شود
    // و هرگز باعث کرش سرور نمی‌شود؛ فقط پیام خطا به کاربر برمی‌گردد.
    res.status(400).json({ ok: false, error: err.message || 'دانلود ناموفق بود.' });
  }
});

// لینک کردن حساب تیم‌اسپیک
router.post('/link-teamspeak', async (req, res) => {
  const user_id = req.session.user_id;

  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    req.session.tsLinkError = 'درخواست نامعتبر.';
    return res.redirect('/panel');
  }

  const cldbid = parseInt(req.body.ts_id, 10);

  if (!cldbid || Number.isNaN(cldbid)) {
    req.session.tsLinkError = 'شناسه تیم‌اسپیک معتبر نیست.';
    return res.redirect('/panel');
  }

  const [checkRows] = await pool.query(
    "SELECT ts_id FROM users WHERE id = ? AND ts_id IS NOT NULL AND ts_id != ''",
    [user_id]
  );
  if (checkRows[0]) {
    req.session.tsLinkError = 'قبلاً لینک شده است.';
    return res.redirect('/panel');
  }

  try {
    const apiUrl = `${process.env.RANKSYSTEM_API_URL}?apikey=${encodeURIComponent(
      process.env.RANKSYSTEM_API_KEY
    )}&userstats&cldbid=${cldbid}`;

    const response = await axios.get(apiUrl, { timeout: 15000, validateStatus: () => true });

    if (response.status !== 200 || !response.data) {
      req.session.tsLinkError = 'خطا در دریافت اطلاعات از سرور رنک (ممکن است سرویس ranksystem در دسترس نباشد).';
      return res.redirect('/panel');
    }

    const data = response.data;
    let uuid = Object.keys(data)[0];
    if (!uuid || typeof uuid !== 'string') {
      const info = Object.values(data)[0];
      uuid = info && info.uuid ? info.uuid : null;
    }

    if (!uuid) {
      req.session.tsLinkError = 'شناسه کاربر یافت نشد.';
      return res.redirect('/panel');
    }

    await pool.query('UPDATE users SET ts_id = ?, cldbid = ?, validated = 1 WHERE id = ?', [uuid, cldbid, user_id]);
    req.session.ts_id = uuid;

    const rankResult = await addRankToUser(cldbid, process.env.TS_RANK_ID);
    req.session.tsLinkSuccess = rankResult.success ? `لینک شد! 🎖️ ${rankResult.message}` : `لینک شد! ⚠️ ${rankResult.message}`;
    res.redirect('/panel');
  } catch (err) {
    console.error('TS link error:', err.message);
    req.session.tsLinkError = 'خطا در ارتباط با سرویس تیم‌اسپیک.';
    res.redirect('/panel');
  }
});

module.exports = router;
