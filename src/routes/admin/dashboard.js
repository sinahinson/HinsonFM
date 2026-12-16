const express = require('express');
const router = express.Router();
const { requireAdmin } = require('../../middleware/auth');
const pool = require('../../db');
const ADMIN_BASE = require('../../adminPath');

router.get('/dashboard', requireAdmin, async (req, res) => {
  // شمارش نشست‌های آنلاین کاربران عادی، به عنوان معیار «آنلاین» ساده
  const [onlineRows] = await pool.query(
    'SELECT COUNT(*) as c FROM user_sessions WHERE last_activity > ?',
    [Math.floor(Date.now() / 1000) - 120]
  );

  const [
    [userStats],
    [msgStats],
    [topicRows],
    [donateStats],
    [avatarSalesRows],
    [attachmentStats],
    signupTrend,
  ] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total,
              SUM(ban = 1) AS banned,
              SUM(validated = 1) AS validated,
              SUM(\`rank\` > 0) AS ranked,
              SUM(created_at >= CURDATE()) AS today,
              SUM(created_at >= CURDATE() - INTERVAL 7 DAY) AS week
       FROM users`
    ).then((r) => r[0]),
    pool.query(
      `SELECT COUNT(*) AS total, SUM(created_at >= CURDATE()) AS today
       FROM messenger_messages WHERE is_deleted = 0`
    ).then((r) => r[0]),
    pool.query('SELECT COUNT(*) AS c FROM messenger_topics').then((r) => r[0]),
    pool.query(
      `SELECT COUNT(*) AS c, COALESCE(SUM(amount_numeric), 0) AS total_amount FROM donates`
    ).then((r) => r[0]),
    pool.query('SELECT COUNT(*) AS c FROM user_shop_avatars').then((r) => r[0]),
    pool.query(
      `SELECT COUNT(*) AS c, COALESCE(SUM(size_bytes), 0) AS total_bytes FROM messenger_attachments`
    ).then((r) => r[0]),
    pool
      .query(
        `SELECT DATE(created_at) AS d, COUNT(*) AS c FROM users
         WHERE created_at >= CURDATE() - INTERVAL 6 DAY
         GROUP BY DATE(created_at)`
      )
      .then((r) => r[0]),
  ]);

  // پرکردن روزهای بدون ثبت‌نام با صفر تا نمودار ۷ روزه کامل باشد
  const trendMap = {};
  signupTrend.forEach((r) => { trendMap[new Date(r.d).toISOString().slice(0, 10)] = r.c; });
  const last7Days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    last7Days.push({ label: d.toLocaleDateString('fa-IR', { weekday: 'short' }), count: trendMap[key] || 0 });
  }

  res.render('admin/dashboard', {
    title: 'داشبورد مدیریت',
    active: 'dashboard',
    adminUsername: req.session.admin_username || 'Admin',
    onlineCount: onlineRows[0].c,
    userStats,
    msgStats,
    topicCount: topicRows.c,
    donateStats,
    avatarSalesCount: avatarSalesRows.c,
    attachmentStats,
    last7Days,
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('ADVSESSID');
    res.redirect(`${ADMIN_BASE}`);
  });
});

module.exports = router;
