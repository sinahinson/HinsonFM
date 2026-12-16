const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const pool = require('../../db');
const { requireAdmin } = require('../../middleware/auth');
const ADMIN_BASE = require('../../adminPath');

router.use(requireAdmin);

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  next();
});

const PER_PAGE_OPTIONS = [10, 25, 50, 100];

router.post('/toggle-read', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) return res.status(403).send('CSRF validation failed.');
  const donateId = parseInt(req.body.donate_id, 10);
  const newStatus = parseInt(req.body.is_read, 10) ? 1 : 0;
  if (donateId) await pool.query('UPDATE donates SET is_read = ? WHERE id = ?', [newStatus, donateId]);
  res.redirect(`${ADMIN_BASE}/donates?${new URLSearchParams(req.query).toString()}`);
});

router.post('/delete', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) return res.status(403).send('CSRF validation failed.');
  const donateId = parseInt(req.body.donate_id, 10);
  if (donateId) await pool.query('DELETE FROM donates WHERE id = ?', [donateId]);
  res.redirect(`${ADMIN_BASE}/donates`);
});

router.get('/', async (req, res) => {
  const perPage = PER_PAGE_OPTIONS.includes(parseInt(req.query.per_page, 10)) ? parseInt(req.query.per_page, 10) : 25;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const offset = (page - 1) * perPage;
  const search = (req.query.search || '').trim();

  const where = [];
  const params = [];
  if (search) {
    where.push('(username LIKE ? OR transaction_id LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [countRows] = await pool.query(`SELECT COUNT(*) as c FROM donates ${whereSql}`, params);
  const totalRecords = countRows[0].c;
  const totalPages = Math.max(1, Math.ceil(totalRecords / perPage));

  const [donates] = await pool.query(
    `SELECT * FROM donates ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, perPage, offset]
  );

  res.render('admin/donates', {
    title: 'مدیریت دونیت‌ها',
    active: 'donates',
    donates,
    totalRecords,
    totalPages,
    page,
    perPage,
    search,
    perPageOptions: PER_PAGE_OPTIONS,
    csrf_token: req.session.csrf_token,
  });
});

module.exports = router;
