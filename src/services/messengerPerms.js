// نگاشت رنک کاربر به تگ نمایشی در پیام‌رسان (طبق درخواست: رنک۱=VIP، رنک۲=ادمین پیام‌رسان، رنک۳=بنیان‌گذار)
const RANK_TAGS = {
  1: { label: 'VIP', color: '#ffd700', bg: 'rgba(255,215,0,.15)' },
  2: { label: 'ادمین پیام‌رسان', color: '#4fc3f7', bg: 'rgba(79,195,247,.15)' },
  3: { label: 'بنیان‌گذار', color: '#ba68c8', bg: 'rgba(186,104,200,.15)' },
};

function getRankTag(rank) {
  return RANK_TAGS[rank] || null;
}

// فقط رنک ۲ و ۳ اجازه مدیریت پیام‌رسان (ساخت تاپیک، پین، حذف پیام دیگران، بن، کلیر چت) را دارند
function isMessengerAdmin(rank) {
  return rank === 2 || rank === 3;
}

module.exports = { RANK_TAGS, getRankTag, isMessengerAdmin };
