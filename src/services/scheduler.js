const pool = require('../db');
const messengerData = require('./messengerData');

/**
 * پاسخ به این سوال که «کدوم فایل باید کرون‌جاب ست بشه»:
 * هیچ فایلی! هیچ cron جداگانه‌ای لازم نیست. این ماژول همون کاری که یک cron job بیرونی
 * انجام می‌داد رو خودش، داخل خود پروسه Node، هر چند دقیقه یک‌بار انجام می‌ده.
 * کافیه سرور (npm start) روشن بمونه - دقیقاً مثل بقیه بخش‌های این پروژه که با یک دستور اجرا می‌شن.
 */

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // هر ۵ دقیقه چک می‌کند

async function runAutoClearCheck() {
  try {
    const [topics] = await pool.query(
      `SELECT id, title, clear_interval_hours, last_cleared_at, created_at FROM messenger_topics
       WHERE clear_interval_hours IS NOT NULL AND clear_interval_hours > 0`
    );

    const now = Date.now();
    for (const topic of topics) {
      const baseline = topic.last_cleared_at ? new Date(topic.last_cleared_at).getTime() : new Date(topic.created_at).getTime();
      const dueAt = baseline + topic.clear_interval_hours * 60 * 60 * 1000;
      if (now >= dueAt) {
        await messengerData.clearTopicMessages(topic.id);
        console.log(`[scheduler] Auto-cleared topic "${topic.title}" (every ${topic.clear_interval_hours}h)`);
      }
    }
  } catch (err) {
    console.error('[scheduler] Auto-clear check failed:', err.message);
  }
}

function startScheduler() {
  // یک بار هم موقع بالا اومدن سرور چک می‌کنیم (برای زمانی که سرور مدتی خاموش بوده)
  runAutoClearCheck();
  setInterval(runAutoClearCheck, CHECK_INTERVAL_MS);
  console.log('[scheduler] Auto-clear scheduler started.');
}

module.exports = { startScheduler, runAutoClearCheck };
