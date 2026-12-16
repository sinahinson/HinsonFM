const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const pool = require('../../db');
const { requireAdmin } = require('../../middleware/auth');
const ADMIN_BASE = require('../../adminPath');

router.use(requireAdmin);

const ALLOWED_SORT = ['id', 'username', 'rank', 'point', 'validated', 'ban', 'max_sessions', 'created_at'];

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  next();
});

// -------------------- AJAX: مدیریت کدهای معرف --------------------
router.get('/api/referral-codes', async (req, res) => {
  const user_id = parseInt(req.query.user_id, 10) || 0;
  let codes = [];
  if (user_id > 0) {
    const [rows] = await pool.query(
      'SELECT id, code, max_count, used_count, created_at FROM referral_codes WHERE user_id = ? ORDER BY id ASC',
      [user_id]
    );
    codes = rows;
  }
  res.json({ success: true, codes });
});

router.post('/api/referral-codes/add', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) return res.json({ success: false, error: 'CSRF token invalid.' });
  const user_id = parseInt(req.body.user_id, 10) || 0;
  let code = (req.body.code || '').slice(0, 7).trim() || 'CODE';
  const max_count = Math.max(0, parseInt(req.body.max_count, 10) || 3);
  if (user_id <= 0) return res.json({ success: false, error: 'Invalid user ID.' });

  const [dupe] = await pool.query('SELECT id FROM referral_codes WHERE code = ?', [code]);
  if (dupe.length) return res.json({ success: false, error: 'Duplicate code.' });

  const [result] = await pool.query('INSERT INTO referral_codes (user_id, code, max_count) VALUES (?, ?, ?)', [user_id, code, max_count]);
  res.json({ success: true, new_id: result.insertId });
});

router.post('/api/referral-codes/update', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) return res.json({ success: false, error: 'CSRF token invalid.' });
  const code_id = parseInt(req.body.code_id, 10) || 0;
  let code = (req.body.code || '').slice(0, 7).trim() || 'CODE';
  const max_count = Math.max(0, parseInt(req.body.max_count, 10) || 3);
  if (code_id <= 0) return res.json({ success: false, error: 'Invalid code ID.' });

  const [dupe] = await pool.query('SELECT id FROM referral_codes WHERE code = ? AND id != ?', [code, code_id]);
  if (dupe.length) return res.json({ success: false, error: 'Duplicate code.' });

  await pool.query('UPDATE referral_codes SET code = ?, max_count = ? WHERE id = ?', [code, max_count, code_id]);
  res.json({ success: true });
});

router.post('/api/referral-codes/delete', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) return res.json({ success: false, error: 'CSRF token invalid.' });
  const code_id = parseInt(req.body.code_id, 10) || 0;
  if (code_id <= 0) return res.json({ success: false, error: 'Invalid code ID.' });
  await pool.query('DELETE FROM referral_codes WHERE id = ?', [code_id]);
  res.json({ success: true });
});

// -------------------- عملیات فرمی (POST سنتی) --------------------
// -------------------- AJAX: آواتارهای خریداری‌شده‌ی یک کاربر --------------------
router.get('/api/user-avatars', async (req, res) => {
  const user_id = parseInt(req.query.user_id, 10) || 0;
  if (!user_id) return res.json({ ok: false, avatars: [] });
  const [rows] = await pool.query(
    `SELECT sa.id, sa.title, sa.stored_name, usa.purchased_at, u.active_shop_avatar_id
     FROM user_shop_avatars usa
     JOIN shop_avatars sa ON sa.id = usa.shop_avatar_id
     JOIN users u ON u.id = usa.user_id
     WHERE usa.user_id = ?
     ORDER BY usa.purchased_at DESC`,
    [user_id]
  );
  res.json({ ok: true, avatars: rows });
});

// پس‌گرفتن یک آواتار خریداری‌شده از کاربر (دیگر مالکش نیست و باید دوباره بخرد)
router.post('/revoke-avatar', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    return res.status(403).json({ ok: false, error: 'CSRF validation failed.' });
  }
  const user_id = parseInt(req.body.user_id, 10) || 0;
  const avatar_id = parseInt(req.body.avatar_id, 10) || 0;
  if (!user_id || !avatar_id) return res.status(400).json({ ok: false, error: 'Invalid request.' });

  await pool.query('DELETE FROM user_shop_avatars WHERE user_id = ? AND shop_avatar_id = ?', [user_id, avatar_id]);
  await pool.query('UPDATE users SET active_shop_avatar_id = NULL WHERE id = ? AND active_shop_avatar_id = ?', [user_id, avatar_id]);
  res.json({ ok: true });
});

router.post('/update', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    return res.redirect(`${ADMIN_BASE}/users`);
  }

  const user_id = parseInt(req.body.user_id, 10) || 0;
  const username = (req.body.username || '').trim();
  const new_password = req.body.password || '';
  const ban = req.body.ban ? 1 : 0;
  const validated = req.body.validated ? 1 : 0;
  const rank = req.body.rank !== '' && req.body.rank !== undefined ? parseInt(req.body.rank, 10) : null;
  const max_sessions = Math.max(1, parseInt(req.body.max_sessions, 10) || 1);
  const point = Math.max(0, parseInt(req.body.point, 10) || 0);
  const ts_id = req.body.ts_id || null;
  const cldbid = req.body.cldbid || null;
  const created_at = req.body.created_at || null;

  const referrer_username = (req.body.referrer_username || '').trim();
  let referred_by = null;
  if (referrer_username !== '') {
    const [refRows] = await pool.query('SELECT id FROM users WHERE username = ?', [referrer_username]);
    if (refRows[0]) referred_by = refRows[0].id;
    else {
      req.session.flash_error = 'کاربر معرف با این نام کاربری یافت نشد.';
      return res.redirect(`${ADMIN_BASE}/users`);
    }
  }

  if (user_id <= 0) {
    req.session.flash_error = 'Invalid user ID.';
    return res.redirect(`${ADMIN_BASE}/users`);
  }

  const [dupe] = await pool.query('SELECT id FROM users WHERE username = ? AND id != ?', [username, user_id]);
  if (dupe.length) {
    req.session.flash_error = 'Username already taken.';
    return res.redirect(`${ADMIN_BASE}/users`);
  }

  const bio = (req.body.bio || '').trim().slice(0, 160);
  const bio_unlocked = req.body.bio_unlocked ? 1 : 0;

  const fields = { username, ban, validated, rank, max_sessions, point, ts_id, cldbid, referred_by, created_at, bio, bio_unlocked };
  if (new_password) fields.password = await bcrypt.hash(new_password, 10);

  const setClause = Object.keys(fields).map((c) => `\`${c}\` = ?`).join(', ');
  const values = Object.values(fields);
  values.push(user_id);

  await pool.query(`UPDATE users SET ${setClause} WHERE id = ?`, values);
  req.session.flash_success = '✅ کاربر با موفقیت بروزرسانی شد.';
  res.redirect(`${ADMIN_BASE}/users`);
});

router.post('/delete-session', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    return res.redirect(`${ADMIN_BASE}/users`);
  }
  const session_id = req.body.session_id || '';
  if (session_id) {
    await pool.query('DELETE FROM user_sessions WHERE session_id = ?', [session_id]);
    req.session.flash_success = 'نشست حذف شد.';
  }
  const redirect_user = req.body.redirect_user || '';
  if (redirect_user) return res.redirect(`${ADMIN_BASE}/users?user_sessions=${parseInt(redirect_user, 10)}`);
  res.redirect(`${ADMIN_BASE}/users`);
});

router.post('/logout-user', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    return res.redirect(`${ADMIN_BASE}/users`);
  }
  const user_id = parseInt(req.body.user_id, 10) || 0;
  if (user_id) {
    await pool.query('DELETE FROM user_sessions WHERE user_id = ?', [user_id]);
    req.session.flash_success = 'همه نشست‌های کاربر پاک شد.';
  }
  res.redirect(`${ADMIN_BASE}/users?user_sessions=${user_id}`);
});

router.post('/delete', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    return res.redirect(`${ADMIN_BASE}/users`);
  }
  const user_id = parseInt(req.body.user_id, 10) || 0;
  if (user_id) {
    await pool.query('DELETE FROM users WHERE id = ?', [user_id]);
    await pool.query('DELETE FROM user_sessions WHERE user_id = ?', [user_id]);
    req.session.flash_success = 'کاربر و تمام داده‌های مرتبط حذف شد.';
  }
  res.redirect(`${ADMIN_BASE}/users`);
});

router.get('/', async (req, res) => {
  let sort_col = ALLOWED_SORT.includes(req.query.sort_col) ? req.query.sort_col : 'id';
  let sort_dir = String(req.query.sort_dir || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

  let per_page = parseInt(req.query.per_page, 10) || 25;
  if (per_page < 10 || per_page > 100) per_page = 25;

  let page = parseInt(req.query.page, 10) || 1;
  if (page < 1) page = 1;
  const offset = (page - 1) * per_page;

  const search = (req.query.search || '').trim();
  const filter_ban = req.query.filter_ban || 'all';
  const filter_val = req.query.filter_validated || 'all';

  const where = [];
  const params = [];
  if (search) {
    where.push('u.username LIKE ?');
    params.push(`%${search}%`);
  }
  if (filter_ban === 'banned') where.push('u.ban = 1');
  else if (filter_ban === 'notbanned') where.push('u.ban = 0');
  if (filter_val === 'validated') where.push('u.validated = 1');
  else if (filter_val === 'notvalidated') where.push('u.validated = 0');

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [countRows] = await pool.query(`SELECT COUNT(*) as c FROM users u ${whereSql}`, params);
  const total = countRows[0].c;
  const total_pages = Math.max(1, Math.ceil(total / per_page));

  const [users] = await pool.query(
    `SELECT u.id, u.username, u.password, u.ban, u.\`rank\`, u.max_sessions, u.point, u.validated, u.ts_id, u.cldbid, u.referred_by, u.created_at,
            u.bio, u.bio_unlocked,
            ref.username AS referrer_username
     FROM users u
     LEFT JOIN users ref ON u.referred_by = ref.id
     ${whereSql}
     ORDER BY \`${sort_col}\` ${sort_dir}
     LIMIT ? OFFSET ?`,
    [...params, per_page, offset]
  );

  let selected_user = null;
  let session_list = [];
  const session_user = parseInt(req.query.user_sessions, 10) || 0;
  if (session_user > 0) {
    const [uRows] = await pool.query('SELECT id, username FROM users WHERE id = ?', [session_user]);
    selected_user = uRows[0] || null;
    if (selected_user) {
      const [sRows] = await pool.query(
        'SELECT session_id, ip_address, user_agent, last_activity, created_at FROM user_sessions WHERE user_id = ? ORDER BY last_activity DESC',
        [session_user]
      );
      session_list = sRows;
    }
  }

  const flash_success = req.session.flash_success || null;
  const flash_error = req.session.flash_error || null;
  delete req.session.flash_success;
  delete req.session.flash_error;

  res.render('admin/users', {
    title: 'مدیریت کاربران',
    active: 'users',
    users,
    total,
    total_pages,
    page,
    per_page,
    sort_col,
    sort_dir,
    search,
    filter_ban,
    filter_val,
    selected_user,
    session_list,
    session_user,
    csrf_token: req.session.csrf_token,
    flash_success,
    flash_error,
    query: req.query,
  });
});

module.exports = router;
