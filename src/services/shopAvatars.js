const pool = require('../db');

async function listActive() {
  const [rows] = await pool.query('SELECT * FROM shop_avatars WHERE is_active = 1 ORDER BY sort_order ASC, id ASC');
  return rows;
}

async function listAll() {
  const [rows] = await pool.query('SELECT * FROM shop_avatars ORDER BY sort_order ASC, id ASC');
  return rows;
}

async function getById(id) {
  const [rows] = await pool.query('SELECT * FROM shop_avatars WHERE id = ?', [id]);
  return rows[0] || null;
}

async function create({ title, storedName, price, sortOrder, purchaseLimit, allowedRanks }) {
  const [result] = await pool.query(
    'INSERT INTO shop_avatars (title, stored_name, price, sort_order, purchase_limit, allowed_ranks) VALUES (?, ?, ?, ?, ?, ?)',
    [title || null, storedName, Math.max(0, price | 0), sortOrder | 0, purchaseLimit || null, JSON.stringify(Array.isArray(allowedRanks) ? allowedRanks : [])]
  );
  return result.insertId;
}

async function update(id, { title, price, isActive, sortOrder, purchaseLimit, allowedRanks }) {
  await pool.query('UPDATE shop_avatars SET title=?, price=?, is_active=?, sort_order=?, purchase_limit=?, allowed_ranks=? WHERE id=?', [
    title || null,
    Math.max(0, price | 0),
    isActive ? 1 : 0,
    sortOrder | 0,
    purchaseLimit || null,
    JSON.stringify(Array.isArray(allowedRanks) ? allowedRanks : []),
    id,
  ]);
}

async function remove(id) {
  await pool.query('DELETE FROM shop_avatars WHERE id = ?', [id]);
}

async function getUserOwnedIds(userId) {
  const [rows] = await pool.query('SELECT shop_avatar_id FROM user_shop_avatars WHERE user_id = ?', [userId]);
  return rows.map((r) => r.shop_avatar_id);
}

async function getOwnedAvatarsWithDetails(userId) {
  const [rows] = await pool.query(
    `SELECT sa.id, sa.title, sa.stored_name, usa.purchased_at
     FROM user_shop_avatars usa
     JOIN shop_avatars sa ON sa.id = usa.shop_avatar_id
     WHERE usa.user_id = ?
     ORDER BY usa.purchased_at DESC`,
    [userId]
  );
  return rows;
}

async function hasPurchased(userId, avatarId) {
  const [rows] = await pool.query('SELECT id FROM user_shop_avatars WHERE user_id = ? AND shop_avatar_id = ?', [userId, avatarId]);
  return !!rows[0];
}

// تعداد کل خریدهای ثبت‌شده برای یک آواتار (برای اعمال محدودیت خرید)
async function getPurchaseCount(avatarId) {
  const [rows] = await pool.query('SELECT COUNT(*) as c FROM user_shop_avatars WHERE shop_avatar_id = ?', [avatarId]);
  return rows[0].c;
}

async function getPurchaseCounts(avatarIds) {
  if (!avatarIds.length) return {};
  const [rows] = await pool.query(
    `SELECT shop_avatar_id, COUNT(*) as c FROM user_shop_avatars WHERE shop_avatar_id IN (${avatarIds.map(() => '?').join(',')}) GROUP BY shop_avatar_id`,
    avatarIds
  );
  const map = {};
  rows.forEach((r) => { map[r.shop_avatar_id] = r.c; });
  return map;
}

function getAllowedRanks(item) {
  try {
    const arr = JSON.parse(item.allowed_ranks || '[]');
    return Array.isArray(arr) ? arr.map((x) => parseInt(x, 10)).filter((n) => !Number.isNaN(n)) : [];
  } catch (e) {
    return [];
  }
}

// آیا این رنک اجازه خرید این آواتار را دارد؟ (لیست خالی = همه رنک‌ها مجازند)
function isRankAllowed(item, rank) {
  const allowed = getAllowedRanks(item);
  if (!allowed.length) return true;
  return allowed.includes(rank);
}

async function purchase(userId, avatarId) {
  await pool.query('INSERT IGNORE INTO user_shop_avatars (user_id, shop_avatar_id) VALUES (?, ?)', [userId, avatarId]);
}

async function setActiveAvatar(userId, avatarId) {
  await pool.query('UPDATE users SET active_shop_avatar_id = ? WHERE id = ?', [avatarId, userId]);
}

module.exports = {
  listActive,
  listAll,
  getById,
  create,
  update,
  remove,
  getUserOwnedIds,
  getOwnedAvatarsWithDetails,
  hasPurchased,
  getPurchaseCount,
  getPurchaseCounts,
  getAllowedRanks,
  isRankAllowed,
  purchase,
  setActiveAvatar,
};
