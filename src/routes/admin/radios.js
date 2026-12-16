const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const pool = require('../../db');
const { requireAdmin } = require('../../middleware/auth');
const ADMIN_BASE = require('../../adminPath');
const { updateRadioMp3 } = require('../../services/radioDownload');

router.use(requireAdmin);

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  next();
});

function checkCsrf(req, res) {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    res.redirect(`${ADMIN_BASE}/radios`);
    return false;
  }
  return true;
}

function parseUserIds(raw) {
  return String(raw || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map((s) => parseInt(s, 10))
    .filter((n) => !Number.isNaN(n) && n > 0);
}

router.post('/save', async (req, res) => {
  if (!checkCsrf(req, res)) return;
  const action = req.body.action;
  const id = parseInt(req.body.id, 10) || 0;
  const title = (req.body.title || '').trim();
  const stream_url = (req.body.stream_url || '').trim() || null;
  const mp3_url = (req.body.mp3_url || '').trim() || null;
  const icon = (req.body.icon || '?').trim();
  const color = (req.body.color || '#ffd700').trim();
  const is_active = req.body.is_active ? 1 : 0;
  const sort_order = parseInt(req.body.sort_order, 10) || 0;
  const user_editable = req.body.user_editable ? 1 : 0;
  const editor_user_ids = JSON.stringify(parseUserIds(req.body.editor_user_ids));

  if (!title) {
    req.session.flash_error = 'عنوان رادیو الزامی است.';
    return res.redirect(action === 'edit' ? `${ADMIN_BASE}/radios?edit=${id}` : `${ADMIN_BASE}/radios?add=1`);
  }
  if (!stream_url && !mp3_url) {
    req.session.flash_error = 'حداقل یکی از فیلدهای لینک استریم یا لینک MP3 باید پر شود.';
    return res.redirect(action === 'edit' ? `${ADMIN_BASE}/radios?edit=${id}` : `${ADMIN_BASE}/radios?add=1`);
  }

  try {
    if (action === 'add') {
      await pool.query(
        'INSERT INTO radio_settings (title, stream_url, mp3_url, icon, color, is_active, sort_order, user_editable, editor_user_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [title, stream_url, mp3_url, icon, color, is_active, sort_order, user_editable, editor_user_ids]
      );
      req.session.flash_success = 'رادیو جدید با موفقیت اضافه شد.';
    } else {
      await pool.query(
        'UPDATE radio_settings SET title=?, stream_url=?, mp3_url=?, icon=?, color=?, is_active=?, sort_order=?, user_editable=?, editor_user_ids=? WHERE id=?',
        [title, stream_url, mp3_url, icon, color, is_active, sort_order, user_editable, editor_user_ids, id]
      );
      req.session.flash_success = 'رادیو با موفقیت ویرایش شد.';
    }
  } catch (err) {
    req.session.flash_error = 'خطا در دیتابیس: ' + err.message;
  }
  res.redirect(`${ADMIN_BASE}/radios`);
});

// دانلود لینک MP3 مستقیم و ذخیره‌ی محلی (پخش محلی، نه استریم زنده)
router.post('/:id(\\d+)/download-mp3', async (req, res) => {
  if (req.body.csrf_token !== req.session.csrf_token) {
    return res.status(403).json({ ok: false, error: 'CSRF validation failed.' });
  }
  const id = parseInt(req.params.id, 10);
  const sourceUrl = (req.body.source_url || '').trim();
  if (!sourceUrl) return res.status(400).json({ ok: false, error: 'لینک را وارد کنید.' });
  try {
    const result = await updateRadioMp3(pool, id, sourceUrl);
    res.json({ ok: true, sizeBytes: result.sizeBytes });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'دانلود ناموفق بود.' });
  }
});

router.post('/delete', async (req, res) => {
  if (!checkCsrf(req, res)) return;
  const id = parseInt(req.body.id, 10);
  if (id) {
    await pool.query('DELETE FROM radio_settings WHERE id = ?', [id]);
    req.session.flash_success = 'رادیو حذف شد.';
  }
  res.redirect(`${ADMIN_BASE}/radios`);
});

router.post('/toggle-active', async (req, res) => {
  if (!checkCsrf(req, res)) return;
  const id = parseInt(req.body.id, 10);
  if (id) {
    await pool.query('UPDATE radio_settings SET is_active = NOT is_active WHERE id = ?', [id]);
    req.session.flash_success = 'وضعیت فعال تغییر کرد.';
  }
  res.redirect(`${ADMIN_BASE}/radios`);
});

router.post('/reorder', async (req, res) => {
  if (!checkCsrf(req, res)) return;
  const id = parseInt(req.body.id, 10);
  const direction = req.body.direction;
  const [curRows] = await pool.query('SELECT sort_order FROM radio_settings WHERE id = ?', [id]);
  if (curRows[0]) {
    const current = curRows[0].sort_order;
    const [otherRows] =
      direction === 'up'
        ? await pool.query('SELECT id, sort_order FROM radio_settings WHERE sort_order < ? ORDER BY sort_order DESC LIMIT 1', [current])
        : await pool.query('SELECT id, sort_order FROM radio_settings WHERE sort_order > ? ORDER BY sort_order ASC LIMIT 1', [current]);
    if (otherRows[0]) {
      await pool.query('UPDATE radio_settings SET sort_order = ? WHERE id = ?', [otherRows[0].sort_order, id]);
      await pool.query('UPDATE radio_settings SET sort_order = ? WHERE id = ?', [current, otherRows[0].id]);
    }
    req.session.flash_success = 'ترتیب تغییر کرد.';
  }
  res.redirect(`${ADMIN_BASE}/radios`);
});

router.get('/', async (req, res) => {
  const [radios] = await pool.query('SELECT * FROM radio_settings ORDER BY sort_order ASC, id ASC');

  let editItem = null;
  if (req.query.edit) {
    const [rows] = await pool.query('SELECT * FROM radio_settings WHERE id = ?', [parseInt(req.query.edit, 10)]);
    editItem = rows[0] || null;
  }

  const flash_success = req.session.flash_success || null;
  const flash_error = req.session.flash_error || null;
  delete req.session.flash_success;
  delete req.session.flash_error;

  res.render('admin/radios', {
    title: 'مدیریت رادیو',
    active: 'radios',
    radios,
    editItem,
    showForm: !!(req.query.add || req.query.edit),
    flash_success,
    flash_error,
    csrf_token: req.session.csrf_token,
  });
});

module.exports = router;
