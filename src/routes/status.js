const express = require('express');
const router = express.Router();
const pool = require('../db');
const { requireLogin } = require('../middleware/auth');

router.use(requireLogin('/'));

router.get('/', async (req, res) => {
  let dbOk = false;
  let userCount = 0;
  let activeRadios = 0;
  try {
    const [rows] = await pool.query('SELECT COUNT(*) as c FROM users');
    userCount = rows[0].c;
    const [r2] = await pool.query('SELECT COUNT(*) as c FROM radio_settings WHERE is_active = 1');
    activeRadios = r2[0].c;
    dbOk = true;
  } catch (err) {
    dbOk = false;
  }

  res.render('status', {
    title: 'وضعیت سیستم',
    active: 'status',
    dbOk,
    userCount,
    activeRadios,
    serverTime: new Date(),
  });
});

router.get('/api', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, db: 'up', time: new Date().toISOString() });
  } catch (err) {
    res.json({ ok: false, db: 'down', time: new Date().toISOString() });
  }
});

module.exports = router;
