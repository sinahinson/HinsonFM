const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../../db');
const { requireAdmin } = require('../../middleware/auth');
const ADMIN_BASE = require('../../adminPath');

const MESSENGER_DIR = path.join(__dirname, '..', '..', '..', 'storage', 'messenger');

router.use(requireAdmin);

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  next();
});

function buildWhere(query) {
  const kind = ['image', 'video', 'audio', 'voice', 'file'].includes(query.kind) ? query.kind : '';
  const userSearch = (query.user || '').trim().slice(0, 100);

  const clauses = [];
  const params = [];
  if (kind) { clauses.push('a.file_kind = ?'); params.push(kind); }
  if (userSearch) {
    if (/^\d+$/.test(userSearch)) {
      clauses.push('a.user_id = ?');
      params.push(parseInt(userSearch, 10));
    } else {
      clauses.push('u.username LIKE ?');
      params.push(`%${userSearch}%`);
    }
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return { where, params, kind, userSearch };
}

async function queryPage(query, page, per_page) {
  const { where, params, kind, userSearch } = buildWhere(query);
  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS c FROM messenger_attachments a LEFT JOIN users u ON u.id = a.user_id ${where}`,
    params
  );
  const total = countRows[0].c;
  const [files] = await pool.query(
    `SELECT a.*, u.username
     FROM messenger_attachments a
     LEFT JOIN users u ON u.id = a.user_id
     ${where}
     ORDER BY a.id DESC
     LIMIT ? OFFSET ?`,
    [...params, per_page, (page - 1) * per_page]
  );
  return { files, total, kind, userSearch };
}

const PER_PAGE = 24;

// AJAX: صفحه‌ی بعدی فایل‌ها (برای دکمه‌ی «نمایش بیشتر» — تا هیچ‌وقت همه‌ی فایل‌ها یک‌جا لود نشوند)
router.get('/api/list', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  try {
    const { files, total } = await queryPage(req.query, page, PER_PAGE);
    res.json({ ok: true, files, hasMore: page * PER_PAGE < total });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'خطا در بارگذاری فایل‌ها.' });
  }
});

router.get('/file/:id(\\d+)', async (req, res) => {
  const [rows] = await pool.query('SELECT stored_name, mime_type, original_name FROM messenger_attachments WHERE id = ?', [req.params.id]);
  if (!rows[0]) return res.status(404).send('فایل یافت نشد.');
  const filePath = path.join(MESSENGER_DIR, rows[0].stored_name);
  if (!fs.existsSync(filePath)) return res.status(404).send('فایل روی دیسک یافت نشد.');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) res.status(404).send('فایل یافت نشد.');
  });
});

router.get('/', async (req, res) => {
  const { files, total, kind, userSearch } = await queryPage(req.query, 1, PER_PAGE);
  const [totalsRows] = await pool.query(`SELECT COALESCE(SUM(size_bytes),0) AS total_bytes FROM messenger_attachments`);

  const flash_success = req.session.flash_success || null;
  const flash_error = req.session.flash_error || null;
  delete req.session.flash_success;
  delete req.session.flash_error;

  res.render('admin/uploads', {
    title: 'فایل‌های آپلودشده',
    active: 'uploads',
    files,
    total,
    total_bytes: totalsRows[0].total_bytes,
    hasMore: PER_PAGE < total,
    kind,
    userSearch,
    flash_success,
    flash_error,
    csrf_token: req.session.csrf_token,
  });
});

router.post('/:id(\\d+)/delete', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    return res.redirect(`${ADMIN_BASE}/uploads`);
  }
  const id = parseInt(req.params.id, 10);
  const [rows] = await pool.query('SELECT stored_name FROM messenger_attachments WHERE id = ?', [id]);
  if (rows[0]) {
    // پیام‌هایی که به این فایل اشاره می‌کنند، پیوستشان خالی می‌شود تا لینک خراب نشان ندهند
    await pool.query('UPDATE messenger_messages SET attachment_id = NULL WHERE attachment_id = ?', [id]);
    await pool.query('DELETE FROM messenger_attachments WHERE id = ?', [id]);
    const fullPath = path.join(MESSENGER_DIR, rows[0].stored_name);
    fs.unlink(fullPath, () => {});
    req.session.flash_success = '✅ فایل حذف شد.';
  } else {
    req.session.flash_error = 'فایل یافت نشد.';
  }
  res.redirect(`${ADMIN_BASE}/uploads`);
});

module.exports = router;
