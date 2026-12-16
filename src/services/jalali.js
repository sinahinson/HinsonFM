const jalaali = require('jalaali-js');

const faDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

function toFaDigits(str) {
  return String(str).replace(/[0-9]/g, (d) => faDigits[d]);
}

const MONTH_NAMES = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

function pad(n) {
  return String(n).padStart(2, '0');
}

/**
 * تبدیل تاریخ (Date یا رشته/timestamp میلادی) به رشته شمسی.
 * fmt پشتیبانی می‌کند: Y m d H i s -- مثل jdate('Y/m/d H:i:s', ...) در PHP
 */
function jdate(fmt, input) {
  const date = input ? new Date(input) : new Date();
  const { jy, jm, jd } = jalaali.toJalaali(date);

  const map = {
    Y: String(jy),
    m: pad(jm),
    n: String(jm),
    d: pad(jd),
    j: String(jd),
    H: pad(date.getHours()),
    i: pad(date.getMinutes()),
    s: pad(date.getSeconds()),
    M: MONTH_NAMES[jm - 1],
  };

  let out = fmt.replace(/Y|m|n|d|j|H|i|s|M/g, (token) => map[token]);
  return out;
}

/** نمایش فارسی با اعداد فارسی، مثلاً برای نمایش به کاربر */
function jdateFa(fmt, input) {
  return toFaDigits(jdate(fmt, input));
}

module.exports = { jdate, jdateFa, toFaDigits };
