const express = require('express');
const router = express.Router();
const { requireLogin } = require('../middleware/auth');
const siteSettings = require('../services/siteSettings');

router.use(requireLogin('/'));

router.get('/', (req, res) => {
  res.render('donate', {
    title: 'حمایت مالی',
    active: 'donate',
    donateText: siteSettings.get('donate_text'),
    donateButtonText: siteSettings.get('donate_button_text'),
    donateButtonLink: siteSettings.get('donate_button_link'),
  });
});

module.exports = router;
