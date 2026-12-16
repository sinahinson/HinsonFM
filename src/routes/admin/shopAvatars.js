const express = require('express');
const router = express.Router();
const multer = require('multer');
const crypto = require('crypto');
const { requireAdmin } = require('../../middleware/auth');
const shopAvatars = require('../../services/shopAvatars');
const fileStorage = require('../../services/fileStorage');
const siteSettings = require('../../services/siteSettings');
const ADMIN_BASE = require('../../adminPath');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.use(requireAdmin);

router.use((req, res, next) => {
  if (!req.session.csrf_token) req.session.csrf_token = crypto.randomBytes(32).toString('hex');
  next();
});

// نمایش عکس آواتار فروشگاه برای ادمین — چون ادمین سشن کاربر عادی ندارد، از روت
// /profile/shop-avatar/:id (که نیازمند ورود کاربر عادی است) نمی‌تواند استفاده کند.
router.get('/image/:id(\\d+)', async (req, res) => {
  const item = await shopAvatars.getById(parseInt(req.params.id, 10));
  if (!item) return res.status(404).send('یافت نشد.');
  const filePath = fileStorage.avatarFilePath(item.stored_name);
  if (!filePath) return res.status(404).send('یافت نشد.');
  res.set('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) res.status(404).send('یافت نشد.');
  });
});

function checkCsrf(req, res) {
  if (req.body.csrf_token !== req.session.csrf_token) {
    req.session.flash_error = '❌ CSRF validation failed.';
    res.redirect(`${ADMIN_BASE}/shop-avatars`);
    return false;
  }
  return true;
}

router.post('/create', upload.single('image'), async (req, res) => {
  if (!checkCsrf(req, res)) return;
  if (!req.file) {
    req.session.flash_error = 'عکس الزامی است.';
    return res.redirect(`${ADMIN_BASE}/shop-avatars`);
  }
  try {
    const maxBytes = siteSettings.get('avatar_max_kb') * 1024;
    const saved = fileStorage.saveAvatar(req.file.buffer, req.file.originalname, maxBytes);
    const purchaseLimit = req.body.purchase_limit && String(req.body.purchase_limit).trim() !== ''
      ? Math.max(1, parseInt(req.body.purchase_limit, 10) || 1) : null;
    const allowedRanks = String(req.body.allowed_ranks || '')
      .split(/[\s,]+/).map((s) => s.trim()).filter((s) => s !== '')
      .map((s) => parseInt(s, 10)).filter((n) => !Number.isNaN(n));
    await shopAvatars.create({
      title: (req.body.title || '').slice(0, 100),
      storedName: saved.storedName,
      price: parseInt(req.body.price, 10) || 0,
      sortOrder: parseInt(req.body.sort_order, 10) || 0,
      purchaseLimit,
      allowedRanks,
    });
    req.session.flash_success = 'آواتار جدید به فروشگاه اضافه شد.';
  } catch (err) {
    req.session.flash_error = err.message || 'خطا در آپلود.';
  }
  res.redirect(`${ADMIN_BASE}/shop-avatars`);
});

router.post('/:id(\\d+)/update', async (req, res) => {
  if (!checkCsrf(req, res)) return;
  const purchaseLimit = req.body.purchase_limit && String(req.body.purchase_limit).trim() !== ''
    ? Math.max(1, parseInt(req.body.purchase_limit, 10) || 1) : null;
  const allowedRanks = String(req.body.allowed_ranks || '')
    .split(/[\s,]+/).map((s) => s.trim()).filter((s) => s !== '')
    .map((s) => parseInt(s, 10)).filter((n) => !Number.isNaN(n));
  await shopAvatars.update(parseInt(req.params.id, 10), {
    title: (req.body.title || '').slice(0, 100),
    price: parseInt(req.body.price, 10) || 0,
    isActive: req.body.is_active === '1',
    sortOrder: parseInt(req.body.sort_order, 10) || 0,
    purchaseLimit,
    allowedRanks,
  });
  req.session.flash_success = 'آواتار بروزرسانی شد.';
  res.redirect(`${ADMIN_BASE}/shop-avatars`);
});

router.post('/:id(\\d+)/delete', async (req, res) => {
  if (!checkCsrf(req, res)) return;
  const item = await shopAvatars.getById(parseInt(req.params.id, 10));
  if (item) {
    fileStorage.deleteAvatarFile(item.stored_name);
    await shopAvatars.remove(item.id);
    req.session.flash_success = 'آواتار حذف شد.';
  }
  res.redirect(`${ADMIN_BASE}/shop-avatars`);
});

router.get('/', async (req, res) => {
  const avatars = await shopAvatars.listAll();
  const purchaseCounts = await shopAvatars.getPurchaseCounts(avatars.map((a) => a.id));
  const flash_success = req.session.flash_success || null;
  const flash_error = req.session.flash_error || null;
  delete req.session.flash_success;
  delete req.session.flash_error;

  res.render('admin/shop_avatars', {
    title: 'فروشگاه پروفایل',
    active: 'shop_avatars',
    avatars,
    purchaseCounts,
    getAllowedRanks: shopAvatars.getAllowedRanks,
    flash_success,
    flash_error,
    csrf_token: req.session.csrf_token,
  });
});

module.exports = router;
