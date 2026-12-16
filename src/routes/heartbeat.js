const express = require('express');
const router = express.Router();
const pool = require('../db');
const siteSettings = require('../services/siteSettings');

router.post('/', async (req, res) => {
  if (!req.session.user_id) {
    return res.status(403).json({ ok: false, error: 'not_logged_in' });
  }

  // پاکسازی تصادفی سشن‌های قدیمی (احتمال ۲۰٪، مثل نسخه PHP)
  if (Math.random() < 0.2) {
    pool
      .query('DELETE FROM user_sessions WHERE last_activity < UNIX_TIMESTAMP(DATE_SUB(NOW(), INTERVAL 2 HOUR))')
      .catch((e) => console.error('Heartbeat GC error:', e.message));
  }

  try {
    const points = siteSettings.get('heartbeat_points');
    const intervalMinutes = siteSettings.get('heartbeat_interval_minutes');

    let pointAdded = false;
    if (points > 0) {
      const [result] = await pool.query(
        `UPDATE users SET point = point + ?, last_point_time = NOW()
         WHERE id = ? AND (last_point_time IS NULL OR last_point_time < DATE_SUB(NOW(), INTERVAL ? MINUTE))`,
        [points, req.session.user_id, intervalMinutes]
      );
      pointAdded = result.affectedRows > 0;
    }

    const [rows] = await pool.query('SELECT point FROM users WHERE id = ?', [req.session.user_id]);
    const newPoints = rows[0] ? rows[0].point : 0;

    res.json({ ok: true, point_added: pointAdded, new_points: newPoints, error: null });
  } catch (err) {
    console.error('Heartbeat point error:', err.message);
    res.json({ ok: false, point_added: false, new_points: 0, error: 'db_error' });
  }
});

module.exports = router;
