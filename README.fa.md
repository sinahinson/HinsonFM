<div align="center">

# 📻 HinsonFM

**A self-hosted community platform: online radio, real-time messenger, points shop and admin dashboard.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18.11-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express)
![MySQL](https://img.shields.io/badge/MySQL%20%2F%20MariaDB-4479A1?logo=mysql&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio)

[English](README.md) · **فارسی**

</div>

<div dir="rtl">

HinsonFM یک پلتفرم اجتماعی خودمیزبان است: رادیو آنلاین، پیام‌رسان لحظه‌ای، فروشگاه امتیازی و پنل مدیریت. رابط کاربری فارسی و راست‌به‌چپ است.

## ✨ امکانات

**رادیو و کاربران**
- رادیو آنلاین با پلیر پایدار که هنگام جابه‌جایی بین صفحات قطع نمی‌شود
- ثبت‌نام دعوتی با کد معرف
- امتیاز خودکار برای حضور آنلاین و فروشگاه (ظرفیت رفرال، نشست، آواتار، بایو، محتوای حامیان)
- صفحه حمایت مالی و اتصال به تیم‌اسپیک

**پیام‌رسان لحظه‌ای**
- تاپیک‌ها با سطح دسترسی ارسال، محدودیت سرعت و پاکسازی خودکار
- پیام متنی، ضبط صدا، عکس، فایل صوتی و ویدیو
- پاسخ، سنجاق، ری‌اکشن، استار امتیازی و نمایش «در حال نوشتن»
- مدیریت: حذف پیام، بن کاربر و پاکسازی چت

**پنل مدیریت**
- کاربران، نشست‌ها، دونیت‌ها، رادیوها، فروشگاه آواتار و فایل‌ها
- تنظیمات سایت، اعلان‌ها و حالت تعمیر

**امنیت**
- هش رمز با bcrypt، توکن CSRF و کپچای آفلاین
- ورود دومرحله‌ای ادمین با کد یک‌بارمصرف از بات بله
- آدرس اختصاصی پنل ادمین و مسدودسازی IP پس از تلاش ناموفق
- دسترسی به فایل‌ها فقط پس از ورود، با نام تصادفی و بررسی امضای فایل

## 🚀 راه‌اندازی

پیش‌نیاز: Node.js نسخه ۱۸٫۱۱ به بالا، MySQL یا MariaDB و در صورت تمایل Redis.

</div>

```bash
git clone https://github.com/sinahinson/HinsonFM.git
cd HinsonFM
npm ci
cp .env.example .env
```

<div dir="rtl">

یک دیتابیس خالی بسازید و فایل `.env` را تنظیم کنید:

</div>

```sql
CREATE DATABASE referral_system CHARACTER SET utf8mb4;
```

<div dir="rtl">

اولین حساب ادمین را بسازید و سرور را اجرا کنید (جدول‌ها خودکار ساخته می‌شوند):

</div>

```bash
npm run create-admin -- admin 'YourPass123'
npm start
```

<div dir="rtl">

سایت روی `http://localhost:3000` در دسترس است. اسکریپت یک کد دعوت برای کاربران جدید چاپ می‌کند و پنل مدیریت روی مسیر `ADMIN_PATH` است.

> **توجه:** مرحله دوم ورود ادمین کد را از طریق بله می‌فرستد؛ بدون تنظیم `BALE_API_TOKEN` و `ADMIN_CHAT_IDS` ورود کامل نمی‌شود.

## ⚙️ تنظیمات

| متغیر | توضیح |
|---|---|
| `PORT` ,`NODE_ENV` | پورت و محیط اجرا |
| `SESSION_SECRET` | رشته تصادفی حداقل ۳۲ کاراکتر |
| `COOKIE_SECURE` | روی HTTPS مقدار `true` |
| `TRUST_PROXY` | تعداد پروکسی‌های مورد اعتماد |
| `DB_*` | اتصال دیتابیس |
| `ADMIN_PATH` | آدرس مخفی پنل مدیریت |
| `ADMIN_USER_ID` | آیدی ادمین اصلی |
| `BALE_API_TOKEN` ,`ADMIN_CHAT_IDS` | بات بله برای کد ورود و لاگ‌ها |
| `REDIS_URL` | اختیاری |
| `TS_*` | تیم‌اسپیک (اختیاری) |
| `RANKSYSTEM_*` | سرویس ranksystem (اختیاری) |

## 🛠️ توسعه

</div>

```bash
npm run dev        # اجرای مجدد با هر تغییر
npm run build:css  # ساخت دوباره CSS
```

<div dir="rtl">

## 🤝 مشارکت و امنیت
راهنمای [مشارکت](CONTRIBUTING.md) و [گزارش امنیتی](SECURITY.md) را ببینید.

## ❤️ حمایت از پروژه

HinsonFM رایگان و متن‌باز است. اگر این پروژه برای شما مفید بوده است، می‌توانید با روش‌های زیر به رشد آن کمک کنید:

- ⭐ ستاره‌دار کردن مخزن — رایگان است و واقعاً به ما کمک می‌کند
- 🐛 گزارش مشکلات و ارسال درخواست‌ها و تغییرات
- ☕ کمک مالی (اطلاعات پرداخت در زیر را جایگزین کنید):

| Method | Link / address |
|---|---|
| Buy Me a Coffee | `https://coffeebede.com/cena` |
| Crypto Donate | `https://nowpayments.io/donation/cena` |
| USDT (TRC20) | `TPX8bBrZnAXD9sbHJYu1kUwTbKkdZfpXgH` |
| TRON (TRX) | `TPX8bBrZnAXD9sbHJYu1kUwTbKkdZfpXgH` |

<div dir="rtl" align="center">

## دربارهٔ پروژه

این سایت در دورهٔ [قطعی اینترنت در ایران](https://fa.wikipedia.org/wiki/%D9%82%D8%B7%D8%B9_%D8%A7%DB%8C%D9%86%D8%AA%D8%B1%D9%86%D8%AA_%D8%AF%D8%B1_%D8%A7%DB%8C%D8%B1%D8%A7%D9%86_(%D8%AE%D8%B1%D8%AF%D8%A7%D8%AF_%DB%B1%DB%B4%DB%B0%DB%B4)) به مدت ۸۸ روز و به‌صورت شبانه‌روزی (۲۴/۷) به مردم کمک کرد تا متصل بمانند و به خدمات آنلاین و رادیوهای خبری بین‌المللی دسترسی بدون وقفه داشته باشند. این پروژه بیش از ۲۵٬۰۰۰ نفر را روی شبکهٔ ملی متصل نگه داشت.

<img src="public/assets/banner.jpg" alt="بنر HinsonFM" />

</div>

## 📄 لایسنس
[MIT](LICENSE) © 2026 [S.Hinson](https://github.com/sinahinson) — [مجوزهای اجزای جانبی](THIRD_PARTY_NOTICES.md)

</div>
