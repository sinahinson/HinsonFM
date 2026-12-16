const { Server } = require('socket.io');
const { EventEmitter } = require('events');
const pool = require('./db');
const messengerData = require('./services/messengerData');
const siteSettings = require('./services/siteSettings');
const { isMessengerAdmin } = require('./services/messengerPerms');

// یک شیء res جعلی و بی‌خطر که فقط برای اجرای میدلور سشن اکسپرس روی هندشیک سوکت لازم است.
// express-session ممکن است روی این res متدهایی مثل setHeader/end/writeHead صدا بزند؛
// همه را no-op می‌کنیم چون سوکت پاسخ HTTP واقعی برنمی‌گرداند.
function createFakeRes() {
  const res = new EventEmitter();
  res.setHeader = () => {};
  res.getHeader = () => undefined;
  res.removeHeader = () => {};
  res.writeHead = () => res;
  res.end = () => {};
  res.headersSent = false;
  return res;
}

/**
 * راه‌اندازی Socket.IO روی همون سرور HTTP اکسپرس (بدون CORS باز، فقط same-origin).
 * سشن اکسپرس با سوکت به اشتراک گذاشته می‌شود تا بدونیم درخواست از یک ادمین لاگین‌شده است یا یک کاربر عادی.
 */
function setupRealtime(httpServer, sessionMiddleware) {
  const io = new Server(httpServer, {
    // same-origin: چون کلاینت از همون سروری که سرو میشه بارگذاری میشه، نیازی به CORS باز نیست
    cors: false,
  });

  const wrapSession = (socket, next) => {
    try {
      sessionMiddleware(socket.request, createFakeRes(), next);
    } catch (err) {
      next(err);
    }
  };
  io.use(wrapSession);

  // اتاق شمارش شنوندگان آنلاین رادیو (real-time، جایگزین polling قبلی)
  const radioListeners = new Set();

  function broadcastRadioCount() {
    io.to('radio').emit('radio:online', { count: radioListeners.size });
  }

  io.on('connection', (socket) => {
    const session = socket.request.session;

    if (session && session.admin_authenticated === true) {
      socket.join('admins');
    }
    if (session && session.user_id) {
      socket.join(`user:${session.user_id}`);
    }

    socket.on('radio:join', () => {
      if (!session || !session.user_id) return; // فقط کاربران لاگین‌کرده
      socket.join('radio');
      radioListeners.add(socket.id);
      broadcastRadioCount();
    });

    socket.on('radio:leave', () => {
      radioListeners.delete(socket.id);
      broadcastRadioCount();
    });

    // -------------------- پیام‌رسان: رویدادهای real-time --------------------
    socket.on('messenger:join_topic', async (data, ack) => {
      const respond = (p) => typeof ack === 'function' && ack(p);
      if (!session || !session.user_id) return respond({ ok: false, error: 'not_logged_in' });
      const topicId = parseInt(data && data.topicId, 10);
      if (!topicId) return respond({ ok: false, error: 'invalid_topic' });
      socket.join(`topic:${topicId}`);
      respond({ ok: true, topicId });
    });

    socket.on('messenger:leave_topic', (data) => {
      const topicId = parseInt(data && data.topicId, 10);
      if (topicId) socket.leave(`topic:${topicId}`);
    });

    socket.on('messenger:typing', (data) => {
      if (!session || !session.user_id) return;
      const topicId = parseInt(data && data.topicId, 10);
      if (!topicId) return;
      socket.to(`topic:${topicId}`).emit('messenger:typing', { userId: session.user_id, username: session.username });
    });

    socket.on('messenger:send', async (data, ack) => {
      const respond = (payload) => {
        if (typeof ack === 'function') ack(payload);
      };
      try {
        if (!session || !session.user_id) return respond({ ok: false, error: 'لطفاً وارد حساب کاربری شوید.' });
        if (siteSettings.get('messenger_maintenance_mode')) {
          const [uRows] = await pool.query('SELECT `rank` FROM users WHERE id = ?', [session.user_id]);
          if (!uRows[0] || !isMessengerAdmin(uRows[0].rank)) {
            return respond({ ok: false, error: 'پیام‌رسان در حال حاضر در دست تعمیر است.' });
          }
        }

        const topicId = parseInt(data && data.topicId, 10);
        const content = (data && data.content ? String(data.content) : '').trim().slice(0, 1024);
        const attachmentId = data && data.attachmentId ? parseInt(data.attachmentId, 10) : null;
        const replyToId = data && data.replyToId ? parseInt(data.replyToId, 10) : null;
        if (!topicId) return respond({ ok: false, error: 'تاپیک نامعتبر.' });
        if (!content && !attachmentId) return respond({ ok: false, error: 'پیام خالی است.' });

        const topic = await messengerData.getTopic(topicId);
        if (!topic || !topic.is_active) return respond({ ok: false, error: 'تاپیک یافت نشد یا غیرفعال است.' });

        const [uRows] = await pool.query('SELECT id, username, `rank` FROM users WHERE id = ?', [session.user_id]);
        const user = uRows[0];
        if (!user) return respond({ ok: false, error: 'کاربر یافت نشد.' });
        const admin = isMessengerAdmin(user.rank);

        const ban = await messengerData.getActiveBan(user.id);
        if (ban) {
          return respond({ ok: false, error: `شما تا ${new Date(ban.expires_at).toLocaleString('fa-IR')} از ارسال پیام محروم هستید.` });
        }

        if (!messengerData.canPostInTopic(topic, user, admin)) {
          const msg = topic.post_mode === 'specific_users'
            ? 'شما اجازه ارسال پیام در این تاپیک را ندارید.'
            : 'فقط ادمین‌های پیام‌رسان می‌توانند در این تاپیک پیام ارسال کنند.';
          return respond({ ok: false, error: msg });
        }

        if (!admin) {
          const rl = await messengerData.checkAndSetRateLimit(topicId, user.id, topic.rate_limit_seconds);
          if (!rl.ok) return respond({ ok: false, error: `لطفاً ${rl.remaining} ثانیه صبر کنید.`, cooldown: rl.remaining });
        }

        // اگر attachmentId داده شده، مالکیت آن را تایید کن (فقط آپلودکننده می‌تواند از آن استفاده کند)
        if (attachmentId) {
          const [attRows] = await pool.query('SELECT id FROM messenger_attachments WHERE id = ? AND user_id = ?', [attachmentId, user.id]);
          if (!attRows[0]) return respond({ ok: false, error: 'فایل پیوست نامعتبر است.' });
        }

        const message = await messengerData.insertMessage({ topicId, userId: user.id, content, attachmentId, replyToId });
        socket.join(`topic:${topicId}`); // اطمینان از عضویت فرستنده در روم حتی اگر join قبلی از دست رفته باشد
        io.to(`topic:${topicId}`).emit('messenger:new_message', message);
        respond({ ok: true, message });
      } catch (err) {
        console.error('messenger:send error:', err.message);
        respond({ ok: false, error: 'خطای سرور در ارسال پیام.' });
      }
    });

    socket.on('messenger:pin', async (data, ack) => {
      const respond = (p) => typeof ack === 'function' && ack(p);
      try {
        if (!session || !session.user_id) return respond({ ok: false });
        const [uRows] = await pool.query('SELECT `rank` FROM users WHERE id = ?', [session.user_id]);
        if (!uRows[0] || !isMessengerAdmin(uRows[0].rank)) return respond({ ok: false, error: 'دسترسی ندارید.' });

        const messageId = parseInt(data && data.messageId, 10);
        const pinned = !!(data && data.pinned);
        const owner = await messengerData.getMessageOwner(messageId);
        if (!owner) return respond({ ok: false, error: 'پیام یافت نشد.' });

        await messengerData.setPinned(messageId, pinned);
        io.to(`topic:${owner.topic_id}`).emit('messenger:pin_changed', { messageId, pinned });
        respond({ ok: true });
      } catch (err) {
        console.error('messenger:pin error:', err.message);
        respond({ ok: false, error: 'خطای سرور.' });
      }
    });

    socket.on('messenger:delete', async (data, ack) => {
      const respond = (p) => typeof ack === 'function' && ack(p);
      try {
        if (!session || !session.user_id) return respond({ ok: false });
        const messageId = parseInt(data && data.messageId, 10);
        const owner = await messengerData.getMessageOwner(messageId);
        if (!owner) return respond({ ok: false, error: 'پیام یافت نشد.' });

        const [uRows] = await pool.query('SELECT `rank` FROM users WHERE id = ?', [session.user_id]);
        const admin = uRows[0] && isMessengerAdmin(uRows[0].rank);
        const isOwner = owner.user_id === session.user_id;
        if (!admin && !isOwner) return respond({ ok: false, error: 'دسترسی ندارید.' });

        await messengerData.softDeleteMessage(messageId, session.user_id);
        io.to(`topic:${owner.topic_id}`).emit('messenger:message_deleted', { messageId });
        respond({ ok: true });
      } catch (err) {
        console.error('messenger:delete error:', err.message);
        respond({ ok: false, error: 'خطای سرور.' });
      }
    });

    socket.on('messenger:ban', async (data, ack) => {
      const respond = (p) => typeof ack === 'function' && ack(p);
      try {
        if (!session || !session.user_id) return respond({ ok: false });
        const [uRows] = await pool.query('SELECT `rank` FROM users WHERE id = ?', [session.user_id]);
        if (!uRows[0] || !isMessengerAdmin(uRows[0].rank)) return respond({ ok: false, error: 'دسترسی ندارید.' });

        const targetUserId = parseInt(data && data.userId, 10);
        const minutes = Math.max(1, Math.min(43200, parseInt(data && data.minutes, 10) || 60));
        const reason = data && data.reason ? String(data.reason).slice(0, 255) : null;
        if (!targetUserId) return respond({ ok: false, error: 'کاربر نامعتبر.' });

        const expires = await messengerData.banUser(targetUserId, session.user_id, minutes, reason);
        io.to(`user:${targetUserId}`).emit('messenger:you_were_banned', { expiresAt: expires });
        io.emit('messenger:user_banned', { userId: targetUserId, expiresAt: expires });
        respond({ ok: true, expiresAt: expires });
      } catch (err) {
        console.error('messenger:ban error:', err.message);
        respond({ ok: false, error: 'خطای سرور.' });
      }
    });

    socket.on('messenger:clear_chat', async (data, ack) => {
      const respond = (p) => typeof ack === 'function' && ack(p);
      try {
        if (!session || !session.user_id) return respond({ ok: false });
        const [uRows] = await pool.query('SELECT `rank` FROM users WHERE id = ?', [session.user_id]);
        if (!uRows[0] || !isMessengerAdmin(uRows[0].rank)) return respond({ ok: false, error: 'دسترسی ندارید.' });

        const topicId = parseInt(data && data.topicId, 10);
        if (!topicId) return respond({ ok: false, error: 'تاپیک نامعتبر.' });

        await messengerData.clearTopicMessages(topicId);
        io.to(`topic:${topicId}`).emit('messenger:chat_cleared', { topicId });
        respond({ ok: true });
      } catch (err) {
        console.error('messenger:clear_chat error:', err.message);
        respond({ ok: false, error: 'خطای سرور.' });
      }
    });

    socket.on('messenger:react', async (data, ack) => {
      const respond = (p) => typeof ack === 'function' && ack(p);
      try {
        if (!session || !session.user_id) return respond({ ok: false, error: 'لطفاً وارد شوید.' });
        const messageId = parseInt(data && data.messageId, 10);
        const emoji = String((data && data.emoji) || '').slice(0, 20);
        if (!messageId || !emoji) return respond({ ok: false, error: 'ورودی نامعتبر.' });

        const owner = await messengerData.getMessageOwner(messageId);
        if (!owner) return respond({ ok: false, error: 'پیام یافت نشد.' });

        const topic = await messengerData.getTopic(owner.topic_id);
        const allowed = messengerData.getAllowedEmojis(topic);
        const isStar = emoji === messengerData.STAR_EMOJI;
        if (!isStar && !allowed.includes(emoji)) {
          return respond({ ok: false, error: 'این ایموجی برای ری‌اکشن در این تاپیک مجاز نیست.' });
        }

        const current = await messengerData.getMyReaction(messageId, session.user_id);

        if (current === emoji) {
          // دوباره روی همون ری‌اکشن زده یعنی برداشتنش (toggle off) - برای استار پول برنمی‌گرده
          await messengerData.removeReaction(messageId, session.user_id);
        } else {
          if (isStar) {
            const price = siteSettings.get('star_reaction_price');
            if (price > 0) {
              const [upd] = await pool.query('UPDATE users SET point = point - ? WHERE id = ? AND point >= ?', [price, session.user_id, price]);
              if (upd.affectedRows === 0) return respond({ ok: false, error: `امتیاز کافی برای ری‌اکشن استار ندارید (نیاز: ${price})` });
            }
          }
          await messengerData.setReaction(messageId, session.user_id, emoji);
        }

        const summary = await messengerData.getReactionSummary(messageId);
        io.to(`topic:${owner.topic_id}`).emit('messenger:reaction_changed', { messageId, reactions: summary });
        respond({ ok: true, reactions: summary, myReaction: current === emoji ? null : emoji });
      } catch (err) {
        console.error('messenger:react error:', err.message);
        respond({ ok: false, error: 'خطای سرور.' });
      }
    });

    socket.on('disconnect', () => {
      if (radioListeners.delete(socket.id)) broadcastRadioCount();
    });
  });

  return io;
}

module.exports = setupRealtime;
