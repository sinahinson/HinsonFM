const session = require('express-session');
const pool = require('./db');

const Store = session.Store;

/**
 * پیاده‌سازی دقیق همون منطق DatabaseSessionHandler در advanced_session.php:
 * - ذخیره‌سازی سشن‌ها در جدول user_sessions
 * - انقضای خودکار بعد از timeout ثانیه بی‌کاری (پیش‌فرض ۷۲۰۰ = ۲ ساعت)
 * - ثبت IP و User-Agent در هر بار خواندن/نوشتن سشن
 */
class MySQLSessionStore extends Store {
  constructor(options = {}) {
    super(options);
    this.timeout = options.timeout || 7200; // ثانیه
  }

  async get(sid, cb) {
    try {
      const [rows] = await pool.query(
        'SELECT session_data, last_activity FROM user_sessions WHERE session_id = ? LIMIT 1',
        [sid]
      );
      const row = rows[0];
      if (!row) return cb(null, null);

      if (Math.floor(Date.now() / 1000) - Number(row.last_activity) > this.timeout) {
        await this.destroy(sid, () => {});
        return cb(null, null);
      }

      const data = row.session_data ? JSON.parse(row.session_data) : {};
      cb(null, data);
    } catch (err) {
      cb(err);
    }
  }

  async set(sid, sessionData, cb) {
    try {
      const now = Math.floor(Date.now() / 1000);
      const ip = sessionData.__ip || '0.0.0.0';
      const ua = (sessionData.__ua || '').slice(0, 255);
      const userId = sessionData.user_id || sessionData.admin_user_id || null;

      await pool.query(
        `INSERT INTO user_sessions (session_id, user_id, session_data, ip_address, user_agent, last_activity, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           session_data = VALUES(session_data),
           user_id = VALUES(user_id),
           ip_address = VALUES(ip_address),
           user_agent = VALUES(user_agent),
           last_activity = VALUES(last_activity)`,
        [sid, userId, JSON.stringify(sessionData), ip, ua, now, now]
      );
      cb && cb(null);
    } catch (err) {
      cb && cb(err);
    }
  }

  async destroy(sid, cb) {
    try {
      await pool.query('DELETE FROM user_sessions WHERE session_id = ?', [sid]);
      cb && cb(null);
    } catch (err) {
      cb && cb(err);
    }
  }

  async touch(sid, sessionData, cb) {
    try {
      const now = Math.floor(Date.now() / 1000);
      await pool.query('UPDATE user_sessions SET last_activity = ? WHERE session_id = ?', [now, sid]);
      cb && cb(null);
    } catch (err) {
      cb && cb(err);
    }
  }

  // پاکسازی سشن‌های قدیمی‌تر از timeout (شبیه به gc در PHP / و 20% احتمال در heartbeat.php)
  async gc() {
    const cutoff = Math.floor(Date.now() / 1000) - this.timeout;
    await pool.query('DELETE FROM user_sessions WHERE last_activity < ?', [cutoff]);
  }

  // معادل getActiveSessions در advanced_session.php
  async getActiveSessions(userId) {
    const cutoff = Math.floor(Date.now() / 1000) - this.timeout;
    const [rows] = await pool.query(
      `SELECT session_id, ip_address, user_agent, last_activity, created_at
       FROM user_sessions WHERE user_id = ? AND last_activity > ? ORDER BY last_activity DESC`,
      [userId, cutoff]
    );
    return rows;
  }

  async getActiveSessionCount(userId, excludeSid = null) {
    const cutoff = Math.floor(Date.now() / 1000) - this.timeout;
    let sql = 'SELECT COUNT(*) as cnt FROM user_sessions WHERE user_id = ? AND last_activity > ?';
    const params = [userId, cutoff];
    if (excludeSid) {
      sql += ' AND session_id != ?';
      params.push(excludeSid);
    }
    const [rows] = await pool.query(sql, params);
    return rows[0].cnt;
  }

  async canStartSession(userId, maxAllowed) {
    const count = await this.getActiveSessionCount(userId);
    return count < maxAllowed;
  }

  async forceLogoutUser(userId) {
    await pool.query('DELETE FROM user_sessions WHERE user_id = ?', [userId]);
  }
}

module.exports = MySQLSessionStore;
