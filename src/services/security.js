const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const pool = require('../db');

const MAX_OTP_REQUESTS = 3;
const BAN_DURATION_MINUTES = 15;
const OTP_EXPIRY_SECONDS = 120;
const OTP_LENGTH = 6;

function now() {
  return Math.floor(Date.now() / 1000);
}

class SecurityManager {
  async cleanup() {
    const t = now();
    await pool.query(
      `DELETE FROM admin_security
       WHERE (expires_at IS NOT NULL AND expires_at < ?)
          OR (used = 1 AND type = 'otp_code' AND created_at < ?)`,
      [t, t - 300]
    );
  }

  async isIPBanned(ip) {
    const [rows] = await pool.query(
      `SELECT expires_at FROM admin_security WHERE ip = ? AND type = 'ban' AND expires_at > ? LIMIT 1`,
      [ip, now()]
    );
    if (!rows[0]) return false;
    return rows[0].expires_at - now();
  }

  async banIP(ip, reason) {
    await pool.query('DELETE FROM admin_security WHERE ip = ?', [ip]);
    await pool.query(
      `INSERT INTO admin_security (ip, type, identifier, data, created_at, expires_at)
       VALUES (?, 'ban', NULL, ?, ?, ?)`,
      [ip, JSON.stringify({ reason }), now(), now() + BAN_DURATION_MINUTES * 60]
    );
  }

  async getLoginAttemptCount(ip) {
    const [rows] = await pool.query(
      `SELECT attempts FROM admin_security WHERE ip = ? AND type = 'login_attempt' AND created_at > ? ORDER BY id DESC LIMIT 1`,
      [ip, now() - 900]
    );
    return rows[0] ? Number(rows[0].attempts) : 0;
  }

  async recordLoginAttempt(ip) {
    const [rows] = await pool.query(
      `SELECT id, attempts FROM admin_security WHERE ip = ? AND type = 'login_attempt' AND created_at > ? ORDER BY id DESC LIMIT 1`,
      [ip, now() - 900]
    );
    const row = rows[0];
    const attempts = row ? Number(row.attempts) + 1 : 1;

    if (row) {
      await pool.query('UPDATE admin_security SET attempts = ?, created_at = ? WHERE id = ?', [attempts, now(), row.id]);
    } else {
      await pool.query(
        `INSERT INTO admin_security (ip, type, identifier, data, created_at, attempts) VALUES (?, 'login_attempt', NULL, '{}', ?, ?)`,
        [ip, now(), attempts]
      );
    }
    return attempts;
  }

  async clearLoginAttempts(ip) {
    await pool.query(`DELETE FROM admin_security WHERE ip = ? AND type = 'login_attempt'`, [ip]);
  }

  async getOTPRequestCount(ip) {
    const [rows] = await pool.query(
      `SELECT COUNT(*) as cnt FROM admin_security WHERE ip = ? AND type = 'otp_request' AND created_at > ?`,
      [ip, now() - 600]
    );
    return Number(rows[0].cnt);
  }

  async recordOTPRequest(ip) {
    const count = await this.getOTPRequestCount(ip);
    await pool.query(
      `INSERT INTO admin_security (ip, type, identifier, data, created_at) VALUES (?, 'otp_request', NULL, ?, ?)`,
      [ip, JSON.stringify({ count: count + 1 }), now()]
    );
    return { count: count + 1, remaining: Math.max(0, MAX_OTP_REQUESTS - count - 1) };
  }

  async generateOTP(identifier, ip) {
    const code = this.generateSecureCode();
    await pool.query(`DELETE FROM admin_security WHERE identifier = ? AND type = 'otp_code'`, [identifier]);
    const hash = await bcrypt.hash(code, 10);
    await pool.query(
      `INSERT INTO admin_security (ip, type, identifier, data, created_at, expires_at) VALUES (?, 'otp_code', ?, ?, ?, ?)`,
      [ip, identifier, hash, now(), now() + OTP_EXPIRY_SECONDS]
    );
    return code;
  }

  async verifyOTP(identifier, code) {
    const [rows] = await pool.query(
      `SELECT * FROM admin_security WHERE identifier = ? AND type = 'otp_code' AND used = 0 LIMIT 1`,
      [identifier]
    );
    const row = rows[0];
    if (!row) return { success: false, error: 'کد یافت نشد. لطفاً صفحه را رفرش کنید.' };

    if (now() > row.expires_at) {
      await pool.query('DELETE FROM admin_security WHERE id = ?', [row.id]);
      return { success: false, error: 'کد منقضی شده است. لطفاً صفحه را رفرش کنید.' };
    }

    const attempts = Number(row.attempts) + 1;
    if (attempts > 3) {
      await pool.query('DELETE FROM admin_security WHERE id = ?', [row.id]);
      return { success: false, error: 'تعداد تلاش‌های مجاز تمام شد. لطفاً صفحه را رفرش کنید.' };
    }

    await pool.query('UPDATE admin_security SET attempts = ? WHERE id = ?', [attempts, row.id]);

    const match = await bcrypt.compare(code, row.data);
    if (match) {
      await pool.query('UPDATE admin_security SET used = 1 WHERE id = ?', [row.id]);
      return { success: true };
    }

    return { success: false, error: `کد اشتباه است. ${3 - attempts} تلاش باقیمانده.` };
  }

  async getExpiryTime(identifier) {
    const [rows] = await pool.query(
      `SELECT expires_at FROM admin_security WHERE identifier = ? AND type = 'otp_code' AND used = 0 LIMIT 1`,
      [identifier]
    );
    return rows[0] ? Number(rows[0].expires_at) : 0;
  }

  async hasActiveCode(identifier) {
    const [rows] = await pool.query(
      `SELECT id FROM admin_security WHERE identifier = ? AND type = 'otp_code' AND used = 0 AND expires_at > ? LIMIT 1`,
      [identifier, now()]
    );
    return !!rows[0];
  }

  async clearUserData(ip) {
    await pool.query('DELETE FROM admin_security WHERE ip = ?', [ip]);
  }

  generateSecureCode() {
    const n = crypto.randomInt(0, 10 ** OTP_LENGTH);
    return String(n).padStart(OTP_LENGTH, '0');
  }
}

module.exports = { SecurityManager, MAX_OTP_REQUESTS, OTP_EXPIRY_SECONDS, OTP_LENGTH };
