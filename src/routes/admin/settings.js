const express = require('express');
const router = express.Router();
const pool = require('../../db');
const { requireAdmin } = require('../../middleware/auth');
const siteSettings = require('../../services/siteSettings');
const ADMIN_BASE = require('../../adminPath');

router.use(requireAdmin);

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = require('crypto').randomBytes(32).toString('hex');
  next();
});

const ALLOWED_SORT = ['id', 'user_id', 'code', 'max_count', 'used_count', 'created_at'];

// -------------------- تنظیمات عمومی سایت (نام سایت / ثبت‌نام / فروشگاه) --------------------
router.post('/site-config', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    return res.redirect(`${ADMIN_BASE}/settings`);
  }
  try {
    // فقط کلیدهای مجاز (allowlist) داخل سرویس siteSettings پذیرفته می‌شوند؛
    // هر فیلد اضافه در body نادیده گرفته می‌شود.
    await siteSettings.updateSettings(req.body);
    req.session.flash_success = '✅ تنظیمات سایت با موفقیت ذخیره و به‌صورت آنی روی سایت اعمال شد.';
  } catch (err) {
    console.error('Site config update error:', err);
    req.session.flash_error = 'خطا در ذخیره تنظیمات.';
  }
  res.redirect(`${ADMIN_BASE}/settings`);
});

router.post('/save', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    return res.redirect(`${ADMIN_BASE}/settings`);
  }
  const codesData = req.body.codes_data || {};
  let updated = 0;
  for (const [cid, data] of Object.entries(codesData)) {
    const id = parseInt(cid, 10);
    let newCode = String(data.code || '').slice(0, 7).trim();
    let newMax = parseInt(data.max_count, 10) || 0;
    if (newMax < 0) newMax = 0;
    if (!newCode) newCode = 'CODE';
    const [result] = await pool.query('UPDATE referral_codes SET code = ?, max_count = ? WHERE id = ?', [newCode, newMax, id]);
    if (result.affectedRows > 0) updated++;
  }
  req.session.flash_success = updated > 0 ? `تعداد ${updated} رکورد با موفقیت بروزرسانی شد.` : 'تغییری ثبت نشد.';
  res.redirect(`${ADMIN_BASE}/settings`);
});

router.get('/', async (req, res) => {
  let sort_col = ALLOWED_SORT.includes(req.query.sort_col) ? req.query.sort_col : 'id';
  let sort_dir = String(req.query.sort_dir || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  let per_page = parseInt(req.query.per_page, 10) || 25;
  if (per_page < 10 || per_page > 100) per_page = 25;

  let page = parseInt(req.query.page, 10) || 1;
  if (page < 1) page = 1;
  const offset = (page - 1) * per_page;

  const search_query = (req.query.search_query || '').trim();
  let whereSql = '';
  const params = [];
  if (search_query) {
    whereSql = 'WHERE code LIKE ? OR user_id LIKE ?';
    params.push(`%${search_query}%`, `%${search_query}%`);
  }

  const [countRows] = await pool.query(`SELECT COUNT(*) as c FROM referral_codes ${whereSql}`, params);
  const total = countRows[0].c;
  const total_pages = Math.max(1, Math.ceil(total / per_page));

  const [codes] = await pool.query(
    `SELECT * FROM referral_codes ${whereSql} ORDER BY \`${sort_col}\` ${sort_dir} LIMIT ? OFFSET ?`,
    [...params, per_page, offset]
  );

  const flash_success = req.session.flash_success || null;
  const flash_error = req.session.flash_error || null;
  delete req.session.flash_success;
  delete req.session.flash_error;

  res.render('admin/settings', {
    title: 'تنظیمات سایت',
    active: 'settings',
    codes,
    total,
    total_pages,
    page,
    per_page,
    sort_col,
    sort_dir,
    search_query,
    flash_success,
    flash_error,
    csrf_token: req.session.csrf_token,
    siteConfig: siteSettings.getAll(),
  });
});

module.exports = router;
