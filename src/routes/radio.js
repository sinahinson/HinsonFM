const express = require('express');
const router = express.Router();
const fs = require('fs');
const http = require('http');
const https = require('https');
const pool = require('../db');
const { requireLogin } = require('../middleware/auth');
const { radioFilePath } = require('../services/radioDownload');

// شمارنده آنلاین در حافظه (ساده، بدون فایل JSON مثل نسخه PHP)
const onlineSessions = new Map(); // sid -> lastSeen (ms)
const ONLINE_TIMEOUT = 120 * 1000;

function pruneOnline() {
  const now = Date.now();
  for (const [sid, last] of onlineSessions) {
    if (now - last > ONLINE_TIMEOUT) onlineSessions.delete(sid);
  }
}

router.get('/online', (req, res) => {
  pruneOnline();
  onlineSessions.set(req.sessionID, Date.now());
  res.json({ count: onlineSessions.size });
});

router.use(requireLogin('/'));

router.get('/', async (req, res) => {
  const [radios] = await pool.query('SELECT * FROM radio_settings WHERE is_active = 1 ORDER BY sort_order ASC, id ASC');
  pruneOnline();
  onlineSessions.set(req.sessionID, Date.now());
  res.render('radio', { title: 'رادیو', active: 'radio', radios, onlineCount: onlineSessions.size });
});

// پروکسی ساده و مطمئن استریم/فایل رادیو (نیازمند ورود کاربر)
router.get('/stream/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const [rows] = await pool.query('SELECT stream_url, mp3_url, mp3_stored_name, title FROM radio_settings WHERE id = ? AND is_active = 1', [id]);
  const radio = rows[0];
  if (!radio) return res.status(404).send('رادیو یافت نشد');

  // اگر فایل MP3 محلی دانلودشده موجود باشد، همان را (با پشتیبانی از Range برای Seek) پخش می‌کنیم — نه استریم زنده
  if (radio.mp3_stored_name) {
    const filePath = radioFilePath(radio.mp3_stored_name);
    if (filePath && fs.existsSync(filePath)) {
      res.set('Cache-Control', 'public, max-age=3600');
      return res.sendFile(filePath, {
        headers: { 'Content-Type': 'audio/mpeg' },
      });
    }
  }

  const targetUrl = radio.stream_url || radio.mp3_url;
  if (!targetUrl) return res.status(404).send('لینک استریم تنظیم نشده');

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch (e) {
    return res.status(400).send('لینک استریم نامعتبر است');
  }

  const client = parsed.protocol === 'https:' ? https : http;
  const upstreamReq = client.get(
    targetUrl,
    { headers: { 'User-Agent': 'HinsonFM Radio Player/1.0' }, timeout: 15000 },
    (upstreamRes) => {
      res.status(upstreamRes.statusCode || 200);
      const contentType = upstreamRes.headers['content-type'] || 'audio/mpeg';
      res.set('Content-Type', contentType);
      res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.set('X-Accel-Buffering', 'no');
      upstreamRes.pipe(res);
    }
  );

  upstreamReq.on('timeout', () => upstreamReq.destroy());
  upstreamReq.on('error', (err) => {
    console.error('Stream proxy error:', err.message);
    if (!res.headersSent) res.status(502).send('خطا در اتصال به منبع استریم');
  });

  req.on('close', () => upstreamReq.destroy());
});

module.exports = router;
