const ADMIN_SESSION_TIMEOUT = 7200; // 2 ساعت، مطابق check_admin.php
const ADMIN_BASE = require('../adminPath');

function requireLogin(redirectUrl = '/') {
  return (req, res, next) => {
    if (!req.session || !req.session.user_id) {
      return res.redirect(`${redirectUrl}?expired=1`);
    }
    next();
  };
}

// معادل check_admin.php: بررسی سشن ادمین + timeout دو ساعته
function requireAdmin(req, res, next) {
  if (!req.session || req.session.admin_authenticated !== true) {
    return res.redirect(`${ADMIN_BASE}`);
  }
  if (!req.session.admin_user_id || !req.session.admin_username) {
    req.session.destroy(() => res.redirect(`${ADMIN_BASE}`));
    return;
  }
  const loginTime = req.session.admin_login_time || 0;
  if (Math.floor(Date.now() / 1000) - loginTime > ADMIN_SESSION_TIMEOUT) {
    req.session.destroy(() => res.redirect(`${ADMIN_BASE}?timeout=1`));
    return;
  }
  next();
}

function ensureCsrfToken(req) {
  if (!req.session.csrf_token) {
    req.session.csrf_token = require('crypto').randomBytes(32).toString('hex');
  }
  return req.session.csrf_token;
}

function verifyCsrf(req) {
  const token = req.body && req.body.csrf_token;
  return !!token && token === req.session.csrf_token;
}

module.exports = { requireLogin, requireAdmin, ensureCsrfToken, verifyCsrf, ADMIN_SESSION_TIMEOUT };
