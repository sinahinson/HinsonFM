const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../db');
const { requireLogin } = require('../middleware/auth');
const siteSettings = require('../services/siteSettings');
const shopAvatars = require('../services/shopAvatars');

router.use(requireLogin('/'));

// دروازه امنیتی: اگر ادمین فروشگاه را غیرفعال کرده، هیچ عملیات خریدی نباید انجام شود
// (حتی اگر کاربر مستقیماً درخواست POST بفرستد و صفحه هنوز آپدیت real-time را نگرفته باشد)
function requireShopEnabled(req, res, next) {
  if (!siteSettings.get('shop_enabled')) {
    return res.json({ success: false, error: 'فروشگاه در حال حاضر غیرفعال است.' });
  }
  next();
}

function checkCooldown(req, actionName, cooldownSeconds = 3) {
  const key = `last_action_${actionName}`;
  const now = Date.now();
  if (req.session[key] && now - req.session[key] < cooldownSeconds * 1000) {
    const remaining = Math.ceil((cooldownSeconds * 1000 - (now - req.session[key])) / 1000);
    return { ok: false, error: `لطفاً ${remaining} ثانیه صبر کنید.` };
  }
  req.session[key] = now;
  return { ok: true };
}

router.get('/', async (req, res) => {
  const user_id = req.session.user_id;
  const [userRows] = await pool.query('SELECT id, point, `rank`, max_sessions FROM users WHERE id = ?', [user_id]);
  const user = userRows[0];
  if (!user) return res.status(404).send('کاربر یافت نشد');

  const [refRows] = await pool.query('SELECT max_count FROM referral_codes WHERE user_id = ?', [user_id]);
  const max_referral = refRows[0] ? refRows[0].max_count : 0;

  const [bioRows] = await pool.query('SELECT bio_unlocked, active_shop_avatar_id FROM users WHERE id = ?', [user_id]);
  const bioUnlocked = bioRows[0] ? !!bioRows[0].bio_unlocked : false;
  const activeAvatarId = bioRows[0] ? bioRows[0].active_shop_avatar_id : null;

  const avatarCatalog = await shopAvatars.listActive();
  const ownedAvatarIds = await shopAvatars.getUserOwnedIds(user_id);
  const avatarPurchaseCounts = await shopAvatars.getPurchaseCounts(avatarCatalog.map((a) => a.id));
  const RANK_NAMES = { 0: 'عادی', 1: 'VIP', 2: 'ادمین پیام‌رسان', 3: 'بنیان‌گذار' };

  const avatarData = avatarCatalog.map((a) => {
    const sold = avatarPurchaseCounts[a.id] || 0;
    const ranks = shopAvatars.getAllowedRanks(a);
    return {
      id: a.id,
      title: a.title || null,
      price: a.price,
      owned: ownedAvatarIds.includes(a.id),
      active: activeAvatarId === a.id,
      purchaseLimit: a.purchase_limit || null,
      remaining: a.purchase_limit ? Math.max(0, a.purchase_limit - sold) : null,
      soldOut: !!(a.purchase_limit && sold >= a.purchase_limit),
      rankOk: shopAvatars.isRankAllowed(a, user.rank),
      rankLabels: ranks.map((r) => RANK_NAMES[r] || ('رنک ' + r)),
    };
  });

  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');

  res.render('shop', {
    title: 'فروشگاه امتیاز',
    active: 'shop',
    user,
    max_referral,
    csrfToken: req.session.csrf_token,
    shopEnabled: siteSettings.get('shop_enabled'),
    referralPrice: siteSettings.get('shop_referral_price'),
    sessionPrice: siteSettings.get('shop_session_price'),
    contentPrice: siteSettings.get('shop_content_price'),
    bioPrice: siteSettings.get('shop_bio_price'),
    bioUnlocked,
    activeAvatarId,
    avatarData,
  });
});

router.post('/buy-referral-capacity', requireShopEnabled, async (req, res) => {
  const user_id = req.session.user_id;
  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    return res.json({ success: false, error: 'CSRF invalid' });
  }
  const cd = checkCooldown(req, 'buy_referral', 3);
  if (!cd.ok) return res.json({ success: false, error: cd.error });

  const price = siteSettings.get('shop_referral_price');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [upd] = await conn.query('UPDATE users SET point = point - ? WHERE id = ? AND point >= ?', [price, user_id, price]);
    if (upd.affectedRows === 0) {
      await conn.rollback();
      return res.json({ success: false, error: `امتیاز کافی نیست (نیاز: ${price})` });
    }

    const [existingRows] = await conn.query('SELECT id, max_count FROM referral_codes WHERE user_id = ?', [user_id]);
    let new_max;
    if (existingRows[0]) {
      await conn.query('UPDATE referral_codes SET max_count = max_count + 1 WHERE user_id = ?', [user_id]);
      new_max = existingRows[0].max_count + 1;
    } else {
      let code;
      let exists = true;
      while (exists) {
        code = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 7);
        const [chk] = await conn.query('SELECT id FROM referral_codes WHERE code = ?', [code]);
        exists = chk.length > 0;
      }
      await conn.query('INSERT INTO referral_codes (user_id, code, max_count) VALUES (?, ?, 1)', [user_id, code]);
      new_max = 1;
    }

    const [pointRows] = await conn.query('SELECT point FROM users WHERE id = ?', [user_id]);
    await conn.commit();
    res.json({ success: true, new_points: pointRows[0].point, new_max });
  } catch (err) {
    await conn.rollback();
    console.error('[shop] Purchase failed:', err.message);
    res.json({ success: false, error: 'خطای سیستمی' });
  } finally {
    conn.release();
  }
});

router.post('/buy-session-capacity', requireShopEnabled, async (req, res) => {
  const user_id = req.session.user_id;
  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    return res.json({ success: false, error: 'CSRF invalid' });
  }
  const cd = checkCooldown(req, 'buy_session', 3);
  if (!cd.ok) return res.json({ success: false, error: cd.error });

  const price = siteSettings.get('shop_session_price');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [upd] = await conn.query(
      'UPDATE users SET point = point - ?, max_sessions = max_sessions + 1 WHERE id = ? AND point >= ?',
      [price, user_id, price]
    );
    if (upd.affectedRows === 0) {
      await conn.rollback();
      return res.json({ success: false, error: `امتیاز کافی نیست (نیاز: ${price})` });
    }
    const [rows] = await conn.query('SELECT point, max_sessions FROM users WHERE id = ?', [user_id]);
    await conn.commit();
    res.json({ success: true, new_points: rows[0].point, new_max_sessions: rows[0].max_sessions });
  } catch (err) {
    await conn.rollback();
    console.error('[shop] Purchase failed:', err.message);
    res.json({ success: false, error: 'خطای سیستمی' });
  } finally {
    conn.release();
  }
});

router.post('/view-18plus', requireShopEnabled, async (req, res) => {
  const user_id = req.session.user_id;
  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    return res.json({ success: false, error: 'CSRF invalid' });
  }
  const cd = checkCooldown(req, 'view_18plus', 5);
  if (!cd.ok) return res.json({ success: false, error: cd.error });

  const [userRows] = await pool.query('SELECT `rank` FROM users WHERE id = ?', [user_id]);
  const user = userRows[0];
  if (!user || user.rank != 1) {
    return res.json({ success: false, error: 'شما حامی مالی نیستید. می‌توانید با حمایت از ما حامی مالی شوید.' });
  }

  const price = siteSettings.get('shop_content_price');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [upd] = await conn.query('UPDATE users SET point = point - ? WHERE id = ? AND point >= ?', [price, user_id, price]);
    if (upd.affectedRows === 0) {
      await conn.rollback();
      return res.json({ success: false, error: `امتیاز کافی برای مشاهده ندارید (نیاز: ${price})` });
    }

    const contentFile = path.join(__dirname, '..', '..', 'data', 'exclusive_content.txt');
    let content = 'محتوای اختصاصی هنوز تنظیم نشده — از پنل ادمین (data/exclusive_content.txt) اضافه کنید.';
    if (fs.existsSync(contentFile)) {
      content = fs.readFileSync(contentFile, 'utf8');
    }

    const [rows] = await conn.query('SELECT point FROM users WHERE id = ?', [user_id]);
    await conn.commit();
    res.json({ success: true, content, new_points: rows[0].point });
  } catch (err) {
    await conn.rollback();
    console.error('[shop] Purchase failed:', err.message);
    res.json({ success: false, error: 'خطای سیستمی' });
  } finally {
    conn.release();
  }
});

router.post('/buy-bio-unlock', requireShopEnabled, async (req, res) => {
  const user_id = req.session.user_id;
  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    return res.json({ success: false, error: 'CSRF invalid' });
  }
  const cd = checkCooldown(req, 'buy_bio', 3);
  if (!cd.ok) return res.json({ success: false, error: cd.error });

  const [rows] = await pool.query('SELECT bio_unlocked FROM users WHERE id = ?', [user_id]);
  if (rows[0] && rows[0].bio_unlocked) {
    return res.json({ success: false, error: 'قبلاً این ویژگی را خریداری کرده‌اید.' });
  }

  const price = siteSettings.get('shop_bio_price');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [upd] = await conn.query(
      'UPDATE users SET point = point - ?, bio_unlocked = 1 WHERE id = ? AND point >= ? AND bio_unlocked = 0',
      [price, user_id, price]
    );
    if (upd.affectedRows === 0) {
      await conn.rollback();
      return res.json({ success: false, error: `امتیاز کافی نیست (نیاز: ${price})` });
    }
    const [pointRows] = await conn.query('SELECT point FROM users WHERE id = ?', [user_id]);
    await conn.commit();
    res.json({ success: true, new_points: pointRows[0].point });
  } catch (err) {
    await conn.rollback();
    console.error('[shop] Purchase failed:', err.message);
    res.json({ success: false, error: 'خطای سیستمی' });
  } finally {
    conn.release();
  }
});

router.post('/buy-avatar', requireShopEnabled, async (req, res) => {
  const user_id = req.session.user_id;
  if (!req.body.csrf_token || req.body.csrf_token !== req.session.csrf_token) {
    return res.json({ success: false, error: 'CSRF invalid' });
  }
  const cd = checkCooldown(req, 'buy_avatar', 3);
  if (!cd.ok) return res.json({ success: false, error: cd.error });

  const avatarId = parseInt(req.body.avatar_id, 10);
  const item = await shopAvatars.getById(avatarId);
  if (!item || !item.is_active) return res.json({ success: false, error: 'این آواتار در دسترس نیست.' });

  const alreadyOwned = await shopAvatars.hasPurchased(user_id, avatarId);
  if (alreadyOwned) return res.json({ success: false, error: 'قبلاً این آواتار را خریداری کرده‌اید.' });

  const [userRankRows] = await pool.query('SELECT `rank` FROM users WHERE id = ?', [user_id]);
  const userRank = userRankRows[0] ? userRankRows[0].rank : null;
  if (!shopAvatars.isRankAllowed(item, userRank)) {
    return res.json({ success: false, error: 'رنک شما اجازه خرید این آواتار را ندارد.' });
  }

  if (item.purchase_limit) {
    const sold = await shopAvatars.getPurchaseCount(avatarId);
    if (sold >= item.purchase_limit) {
      return res.json({ success: false, error: 'ظرفیت خرید این آواتار تکمیل شده است.' });
    }
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [upd] = await conn.query('UPDATE users SET point = point - ? WHERE id = ? AND point >= ?', [item.price, user_id, item.price]);
    if (upd.affectedRows === 0) {
      await conn.rollback();
      return res.json({ success: false, error: `امتیاز کافی نیست (نیاز: ${item.price})` });
    }
    // بازبینی نهایی ظرفیت داخل تراکنش برای کاهش ریسک رقابت هم‌زمان (race condition)
    if (item.purchase_limit) {
      const [soldRows] = await conn.query('SELECT COUNT(*) as c FROM user_shop_avatars WHERE shop_avatar_id = ?', [avatarId]);
      if (soldRows[0].c >= item.purchase_limit) {
        await conn.rollback();
        return res.json({ success: false, error: 'ظرفیت خرید این آواتار تکمیل شده است.' });
      }
    }
    await conn.query('INSERT IGNORE INTO user_shop_avatars (user_id, shop_avatar_id) VALUES (?, ?)', [user_id, avatarId]);
    await conn.query('UPDATE users SET active_shop_avatar_id = ? WHERE id = ?', [avatarId, user_id]);
    const [pointRows] = await conn.query('SELECT point FROM users WHERE id = ?', [user_id]);
    await conn.commit();
    res.json({ success: true, new_points: pointRows[0].point, avatarId });
  } catch (err) {
    await conn.rollback();
    console.error('[shop] Purchase failed:', err.message);
    res.json({ success: false, error: 'خطای سیستمی' });
  } finally {
    conn.release();
  }
});

module.exports = router;
