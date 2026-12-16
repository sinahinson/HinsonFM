const pool = require('../db');
const redis = require('./redis');
const fileStorage = require('./fileStorage');

const VALID_POST_MODES = ['everyone', 'admin_only', 'specific_users'];
function normalizePostMode(m) {
  return VALID_POST_MODES.includes(m) ? m : 'everyone';
}

// -------------------- تاپیک‌ها --------------------
async function listTopics(includeInactive = false, { search = '', limit = null, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('is_active = 1');
  if (search) {
    where.push('title LIKE ?');
    params.push(`%${search}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [countRows] = await pool.query(`SELECT COUNT(*) as c FROM messenger_topics ${whereSql}`, params);
  const total = countRows[0].c;

  let sql = `SELECT * FROM messenger_topics ${whereSql} ORDER BY is_pinned DESC, sort_order ASC, id ASC`;
  if (limit) {
    sql += ' LIMIT ? OFFSET ?';
    params.push(limit, offset);
  }
  const [rows] = await pool.query(sql, params);
  return { topics: rows, total };
}

async function getTopic(id) {
  const [rows] = await pool.query('SELECT * FROM messenger_topics WHERE id = ?', [id]);
  return rows[0] || null;
}

async function createTopic({ title, icon, description, post_mode, rate_limit_seconds, clear_interval_hours, created_by, reaction_emojis, allowed_user_ids }) {
  const [result] = await pool.query(
    `INSERT INTO messenger_topics (title, icon, description, post_mode, rate_limit_seconds, clear_interval_hours, created_by, reaction_emojis, allowed_user_ids)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      title,
      icon || '💬',
      description || null,
      normalizePostMode(post_mode),
      Math.max(0, rate_limit_seconds | 0),
      clear_interval_hours || null,
      created_by,
      JSON.stringify(reaction_emojis && reaction_emojis.length ? reaction_emojis : ['👍', '❤️', '😂', '🔥', '😮', '😢']),
      JSON.stringify(Array.isArray(allowed_user_ids) ? allowed_user_ids : []),
    ]
  );
  return result.insertId;
}

async function updateTopic(id, { title, icon, description, post_mode, rate_limit_seconds, clear_interval_hours, is_active, sort_order, reaction_emojis, allowed_user_ids, is_pinned }) {
  await pool.query(
    `UPDATE messenger_topics SET title=?, icon=?, description=?, post_mode=?, rate_limit_seconds=?, clear_interval_hours=?, is_active=?, sort_order=?, reaction_emojis=?, allowed_user_ids=?, is_pinned=? WHERE id=?`,
    [
      title,
      icon || '💬',
      description || null,
      normalizePostMode(post_mode),
      Math.max(0, rate_limit_seconds | 0),
      clear_interval_hours || null,
      is_active ? 1 : 0,
      sort_order | 0,
      JSON.stringify(reaction_emojis && reaction_emojis.length ? reaction_emojis : ['👍', '❤️', '😂', '🔥', '😮', '😢']),
      JSON.stringify(Array.isArray(allowed_user_ids) ? allowed_user_ids : []),
      is_pinned ? 1 : 0,
      id,
    ]
  );
}

async function setTopicImage(id, storedName) {
  await pool.query('UPDATE messenger_topics SET image_file = ? WHERE id = ?', [storedName, id]);
}

function getAllowedUserIds(topic) {
  try {
    const arr = JSON.parse(topic.allowed_user_ids || '[]');
    return Array.isArray(arr) ? arr.map((x) => parseInt(x, 10)).filter(Boolean) : [];
  } catch (e) {
    return [];
  }
}

// آیا این کاربر (با توجه به رنک و لیست مجاز) اجازه ارسال پیام در این تاپیک را دارد؟
function canPostInTopic(topic, user, isAdmin) {
  if (isAdmin) return true;
  if (topic.post_mode === 'everyone') return true;
  if (topic.post_mode === 'admin_only') return false;
  if (topic.post_mode === 'specific_users') {
    return getAllowedUserIds(topic).includes(user.id);
  }
  return false;
}

async function deleteTopicCascade(id) {
  // حذف کامل پیوست‌های فیزیکی پیام‌های این تاپیک قبل از حذف رکوردها
  const [attachments] = await pool.query(
    `SELECT a.stored_name FROM messenger_attachments a
     JOIN messenger_messages m ON m.attachment_id = a.id WHERE m.topic_id = ?`,
    [id]
  );
  attachments.forEach((a) => fileStorage.deleteMessengerFile(a.stored_name));

  const [msgRows] = await pool.query('SELECT id FROM messenger_messages WHERE topic_id = ?', [id]);
  const msgIds = msgRows.map((r) => r.id);
  if (msgIds.length) {
    await pool.query(`DELETE FROM messenger_reactions WHERE message_id IN (${msgIds.map(() => '?').join(',')})`, msgIds);
  }
  await pool.query('DELETE FROM messenger_messages WHERE topic_id = ?', [id]);
  await pool.query('DELETE FROM messenger_topics WHERE id = ?', [id]);
}

// حذف کامل پیام‌ها، ری‌اکشن‌ها و فایل‌های یک تاپیک (Clear Chat) - رکورد تاپیک باقی می‌ماند
async function clearTopicMessages(id) {
  const [attachments] = await pool.query(
    `SELECT a.id, a.stored_name FROM messenger_attachments a
     JOIN messenger_messages m ON m.attachment_id = a.id WHERE m.topic_id = ?`,
    [id]
  );
  attachments.forEach((a) => fileStorage.deleteMessengerFile(a.stored_name));
  const attachmentIds = attachments.map((a) => a.id);

  // مهم: جدول ری‌اکشن‌ها هم باید بر اساس پیام‌های همین تاپیک پاک بشه، وگرنه رکوردهای یتیم می‌مونن
  const [msgRows] = await pool.query('SELECT id FROM messenger_messages WHERE topic_id = ?', [id]);
  const msgIds = msgRows.map((r) => r.id);
  if (msgIds.length) {
    await pool.query(`DELETE FROM messenger_reactions WHERE message_id IN (${msgIds.map(() => '?').join(',')})`, msgIds);
  }

  await pool.query('DELETE FROM messenger_messages WHERE topic_id = ?', [id]);
  if (attachmentIds.length) {
    await pool.query(`DELETE FROM messenger_attachments WHERE id IN (${attachmentIds.map(() => '?').join(',')})`, attachmentIds);
  }
  await pool.query('UPDATE messenger_topics SET last_cleared_at = NOW() WHERE id = ?', [id]);
}

// -------------------- پیام‌ها --------------------
async function attachReactions(messages) {
  if (!messages.length) return messages;
  const ids = messages.map((m) => m.id);
  const [rows] = await pool.query(
    `SELECT message_id, emoji, COUNT(*) as cnt FROM messenger_reactions WHERE message_id IN (${ids.map(() => '?').join(',')}) GROUP BY message_id, emoji`,
    ids
  );
  const byMsg = {};
  rows.forEach((r) => {
    if (!byMsg[r.message_id]) byMsg[r.message_id] = [];
    byMsg[r.message_id].push({ emoji: r.emoji, count: r.cnt });
  });
  messages.forEach((m) => {
    m.reactions = byMsg[m.id] || [];
  });
  return messages;
}

async function getUserReactions(messageIds, userId) {
  if (!messageIds.length) return {};
  const [rows] = await pool.query(
    `SELECT message_id, emoji FROM messenger_reactions WHERE user_id = ? AND message_id IN (${messageIds.map(() => '?').join(',')})`,
    [userId, ...messageIds]
  );
  const map = {};
  rows.forEach((r) => { map[r.message_id] = r.emoji; });
  return map;
}

async function getMessages(topicId, { beforeId = null, afterId = null, limit = 50, currentUserId = null } = {}) {
  const params = [topicId];
  let sql = `
    SELECT m.id, m.topic_id, m.user_id, m.content, m.is_pinned, m.is_deleted, m.reply_to_id, m.created_at,
           u.username, u.\`rank\`,
           a.id AS attachment_id, a.original_name, a.mime_type, a.file_kind, a.size_bytes,
           r.content AS reply_content, r.is_deleted AS reply_is_deleted, ru.username AS reply_username
    FROM messenger_messages m
    JOIN users u ON u.id = m.user_id
    LEFT JOIN messenger_attachments a ON a.id = m.attachment_id
    LEFT JOIN messenger_messages r ON r.id = m.reply_to_id
    LEFT JOIN users ru ON ru.id = r.user_id
    WHERE m.topic_id = ? AND m.is_deleted = 0`;
  if (beforeId) {
    sql += ' AND m.id < ?';
    params.push(beforeId);
  }
  if (afterId) {
    sql += ' AND m.id > ?';
    params.push(afterId);
  }
  sql += afterId ? ' ORDER BY m.id ASC LIMIT ?' : ' ORDER BY m.id DESC LIMIT ?';
  params.push(limit);
  const [rows] = await pool.query(sql, params);
  const messages = afterId ? rows : rows.reverse();

  await attachReactions(messages);
  if (currentUserId) {
    const mine = await getUserReactions(messages.map((m) => m.id), currentUserId);
    messages.forEach((m) => { m.myReaction = mine[m.id] || null; });
  }
  return messages;
}

async function getPinnedMessages(topicId) {
  const [rows] = await pool.query(
    `SELECT m.id, m.content, m.user_id, u.username, m.created_at
     FROM messenger_messages m JOIN users u ON u.id = m.user_id
     WHERE m.topic_id = ? AND m.is_pinned = 1 AND m.is_deleted = 0 ORDER BY m.id DESC`,
    [topicId]
  );
  return rows;
}

async function insertMessage({ topicId, userId, content, attachmentId, replyToId }) {
  const [result] = await pool.query(
    `INSERT INTO messenger_messages (topic_id, user_id, content, attachment_id, reply_to_id) VALUES (?, ?, ?, ?, ?)`,
    [topicId, userId, content || null, attachmentId || null, replyToId || null]
  );
  const [rows] = await pool.query(
    `SELECT m.id, m.topic_id, m.user_id, m.content, m.is_pinned, m.is_deleted, m.reply_to_id, m.created_at,
            u.username, u.\`rank\`,
            a.id AS attachment_id, a.original_name, a.mime_type, a.file_kind, a.size_bytes,
            r.content AS reply_content, r.is_deleted AS reply_is_deleted, ru.username AS reply_username
     FROM messenger_messages m JOIN users u ON u.id = m.user_id
     LEFT JOIN messenger_attachments a ON a.id = m.attachment_id
     LEFT JOIN messenger_messages r ON r.id = m.reply_to_id
     LEFT JOIN users ru ON ru.id = r.user_id
     WHERE m.id = ?`,
    [result.insertId]
  );
  const message = rows[0];
  message.reactions = [];
  message.myReaction = null;
  return message;
}

// -------------------- ری‌اکشن‌ها --------------------
const STAR_EMOJI = 'star';

async function setReaction(messageId, userId, emoji) {
  await pool.query(
    `INSERT INTO messenger_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE emoji = VALUES(emoji), created_at = current_timestamp()`,
    [messageId, userId, emoji]
  );
}

async function removeReaction(messageId, userId) {
  await pool.query('DELETE FROM messenger_reactions WHERE message_id = ? AND user_id = ?', [messageId, userId]);
}

async function getMyReaction(messageId, userId) {
  const [rows] = await pool.query('SELECT emoji FROM messenger_reactions WHERE message_id = ? AND user_id = ?', [messageId, userId]);
  return rows[0] ? rows[0].emoji : null;
}

async function getReactionSummary(messageId) {
  const [rows] = await pool.query(
    'SELECT emoji, COUNT(*) as cnt FROM messenger_reactions WHERE message_id = ? GROUP BY emoji',
    [messageId]
  );
  return rows.map((r) => ({ emoji: r.emoji, count: r.cnt }));
}

async function softDeleteMessage(messageId, deletedBy) {
  await pool.query('UPDATE messenger_messages SET is_deleted = 1, deleted_by = ? WHERE id = ?', [deletedBy, messageId]);
  await pool.query('DELETE FROM messenger_reactions WHERE message_id = ?', [messageId]);
}

async function setPinned(messageId, pinned) {
  await pool.query('UPDATE messenger_messages SET is_pinned = ? WHERE id = ?', [pinned ? 1 : 0, messageId]);
}

async function getMessageOwner(messageId) {
  const [rows] = await pool.query('SELECT user_id, topic_id, attachment_id FROM messenger_messages WHERE id = ?', [messageId]);
  return rows[0] || null;
}

// -------------------- بن پیام‌رسان --------------------
async function banUser(userId, bannedBy, minutes, reason) {
  const expires = new Date(Date.now() + minutes * 60 * 1000);
  await pool.query('DELETE FROM messenger_bans WHERE user_id = ?', [userId]);
  await pool.query(
    'INSERT INTO messenger_bans (user_id, banned_by, reason, expires_at) VALUES (?, ?, ?, ?)',
    [userId, bannedBy, reason || null, expires]
  );
  return expires;
}

async function unbanUser(userId) {
  await pool.query('DELETE FROM messenger_bans WHERE user_id = ?', [userId]);
}

async function getActiveBan(userId) {
  const [rows] = await pool.query(
    'SELECT * FROM messenger_bans WHERE user_id = ? AND expires_at > NOW() ORDER BY id DESC LIMIT 1',
    [userId]
  );
  return rows[0] || null;
}

// -------------------- محدودیت نرخ ارسال پیام (Redis) --------------------
async function checkAndSetRateLimit(topicId, userId, seconds) {
  if (!seconds || seconds <= 0) return { ok: true };
  const key = `msg_cd:${topicId}:${userId}`;
  const ok = await redis.setIfNotExists(key, '1', seconds);
  if (ok) return { ok: true };
  const remaining = await redis.ttl(key);
  return { ok: false, remaining: remaining > 0 ? remaining : seconds };
}

function getAllowedEmojis(topic) {
  try {
    const arr = JSON.parse(topic.reaction_emojis || '[]');
    return Array.isArray(arr) && arr.length ? arr : ['👍', '❤️', '😂', '🔥', '😮', '😢'];
  } catch (e) {
    return ['👍', '❤️', '😂', '🔥', '😮', '😢'];
  }
}

module.exports = {
  listTopics,
  getTopic,
  createTopic,
  updateTopic,
  setTopicImage,
  getAllowedUserIds,
  canPostInTopic,
  deleteTopicCascade,
  clearTopicMessages,
  getMessages,
  getPinnedMessages,
  insertMessage,
  softDeleteMessage,
  setPinned,
  getMessageOwner,
  banUser,
  unbanUser,
  getActiveBan,
  checkAndSetRateLimit,
  setReaction,
  removeReaction,
  getMyReaction,
  getReactionSummary,
  STAR_EMOJI,
  getAllowedEmojis,
};
