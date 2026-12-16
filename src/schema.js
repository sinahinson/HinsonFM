const pool = require('./db');

// سازگار با نسخه‌های قدیمی‌تر MySQL/MariaDB که از «ADD COLUMN IF NOT EXISTS» پشتیبانی نمی‌کنند
// (این syntax فقط در MySQL 8.0.29+ اضافه شده). به‌جایش خودمان وجود ستون را چک می‌کنیم.
async function addColumnIfNotExists(conn, table, column, definition) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (rows[0].c === 0) {
    await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  }
}

// دقیقاً معادل ساختار جداول دیتابیس اصلی (از دامپ phpMyAdmin استخراج شده).
// اجرای این تابع کاملاً امن است چون از IF NOT EXISTS استفاده می‌کند و
// در صورتی که جداول از قبل (مثلاً از طریق phpMyAdmin) وجود داشته باشند، دست نمی‌خورند.
async function ensureSchema() {
  const conn = await pool.getConnection();
  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`users\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`ts_id\` varchar(120) DEFAULT NULL,
        \`cldbid\` varchar(255) DEFAULT NULL,
        \`referred_by\` int(11) DEFAULT NULL,
        \`validated\` tinyint(1) DEFAULT 0,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        \`username\` varchar(50) DEFAULT NULL,
        \`password\` varchar(255) DEFAULT NULL,
        \`ban\` tinyint(1) NOT NULL DEFAULT 0,
        \`rank\` int(11) DEFAULT NULL,
        \`max_sessions\` tinyint(3) unsigned NOT NULL DEFAULT 1,
        \`point\` int(10) unsigned NOT NULL DEFAULT 0,
        \`last_point_time\` datetime DEFAULT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`username\` (\`username\`),
        KEY \`referred_by\` (\`referred_by\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`referral_codes\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`user_id\` int(11) NOT NULL,
        \`code\` varchar(10) NOT NULL,
        \`max_count\` int(11) DEFAULT 2,
        \`used_count\` int(11) DEFAULT 0,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`code\` (\`code\`),
        KEY \`user_id\` (\`user_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`referral_uses\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`referral_code_id\` int(11) NOT NULL,
        \`referrer_user_id\` int(11) NOT NULL,
        \`new_user_id\` int(11) NOT NULL,
        \`used_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`),
        KEY \`referral_code_id\` (\`referral_code_id\`),
        KEY \`referrer_user_id\` (\`referrer_user_id\`),
        KEY \`new_user_id\` (\`new_user_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`user_sessions\` (
        \`session_id\` varchar(128) NOT NULL,
        \`user_id\` int(10) unsigned DEFAULT NULL,
        \`session_data\` text DEFAULT NULL,
        \`ip_address\` varchar(45) DEFAULT NULL,
        \`user_agent\` varchar(255) DEFAULT NULL,
        \`last_activity\` int(10) unsigned NOT NULL,
        \`created_at\` int(10) unsigned NOT NULL,
        PRIMARY KEY (\`session_id\`),
        KEY \`idx_user_id\` (\`user_id\`),
        KEY \`idx_last_activity\` (\`last_activity\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`admin_security\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`ip\` varchar(45) NOT NULL,
        \`type\` varchar(20) NOT NULL,
        \`identifier\` varchar(255) DEFAULT NULL,
        \`data\` text NOT NULL,
        \`created_at\` int(11) NOT NULL,
        \`expires_at\` int(11) DEFAULT NULL,
        \`used\` tinyint(1) DEFAULT 0,
        \`attempts\` int(11) DEFAULT 0,
        PRIMARY KEY (\`id\`),
        KEY \`idx_ip_type\` (\`ip\`,\`type\`),
        KEY \`idx_expires\` (\`expires_at\`),
        KEY \`idx_identifier\` (\`identifier\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_persian_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`donates\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`transaction_id\` varchar(50) NOT NULL,
        \`username\` varchar(255) DEFAULT NULL,
        \`amount\` varchar(100) DEFAULT NULL,
        \`amount_numeric\` decimal(15,0) DEFAULT 0,
        \`full_datetime\` varchar(100) DEFAULT NULL,
        \`is_read\` tinyint(1) DEFAULT 0,
        \`donated_at\` datetime DEFAULT NULL,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uk_transaction_id\` (\`transaction_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_persian_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`radio_settings\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`title\` varchar(255) NOT NULL,
        \`stream_url\` varchar(500) DEFAULT NULL,
        \`mp3_url\` varchar(500) DEFAULT NULL,
        \`icon\` varchar(50) DEFAULT '?',
        \`color\` varchar(7) DEFAULT '#ffd700',
        \`is_active\` tinyint(1) DEFAULT 1,
        \`sort_order\` int(11) DEFAULT 0,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        \`updated_at\` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`payments\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`user_id\` int(11) NOT NULL,
        \`payment_date\` datetime DEFAULT NULL,
        \`payment_hash\` varchar(255) DEFAULT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`payment_hash\` (\`payment_hash\`),
        KEY \`user_id\` (\`user_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`site_settings\` (
        \`setting_key\` varchar(64) NOT NULL,
        \`setting_value\` text DEFAULT NULL,
        \`updated_at\` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
        PRIMARY KEY (\`setting_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    // پروفایل کاربر (بایو + آواتار) - افزوده شده به جدول users موجود
    await addColumnIfNotExists(conn, 'users', 'bio', 'VARCHAR(160) DEFAULT NULL');
    await addColumnIfNotExists(conn, 'users', 'avatar_file', 'VARCHAR(255) DEFAULT NULL');
    await addColumnIfNotExists(conn, 'users', 'active_shop_avatar_id', 'INT DEFAULT NULL');
    await addColumnIfNotExists(conn, 'users', 'bio_unlocked', 'TINYINT(1) NOT NULL DEFAULT 0');

    // -------------------- فروشگاه پروفایل (آواتارهای قابل خرید) --------------------
    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`shop_avatars\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`title\` varchar(100) DEFAULT NULL,
        \`stored_name\` varchar(255) NOT NULL,
        \`price\` int(11) NOT NULL DEFAULT 0,
        \`is_active\` tinyint(1) NOT NULL DEFAULT 1,
        \`sort_order\` int(11) NOT NULL DEFAULT 0,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`user_shop_avatars\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`user_id\` int(11) NOT NULL,
        \`shop_avatar_id\` int(11) NOT NULL,
        \`purchased_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uk_user_avatar\` (\`user_id\`, \`shop_avatar_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    // -------------------- پیام‌رسان --------------------
    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`messenger_topics\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`title\` varchar(100) NOT NULL,
        \`icon\` varchar(10) DEFAULT '💬',
        \`post_mode\` enum('everyone','admin_only') NOT NULL DEFAULT 'everyone',
        \`rate_limit_seconds\` int(11) NOT NULL DEFAULT 5,
        \`clear_interval_hours\` int(11) DEFAULT NULL COMMENT 'اگر ست شود، پیام‌ها هر N ساعت خودکار پاک می‌شوند',
        \`last_cleared_at\` timestamp NULL DEFAULT NULL,
        \`is_active\` tinyint(1) NOT NULL DEFAULT 1,
        \`sort_order\` int(11) NOT NULL DEFAULT 0,
        \`created_by\` int(11) DEFAULT NULL,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`messenger_attachments\` (
        \`id\` bigint(20) NOT NULL AUTO_INCREMENT,
        \`user_id\` int(11) NOT NULL,
        \`original_name\` varchar(255) DEFAULT NULL,
        \`stored_name\` varchar(255) NOT NULL,
        \`mime_type\` varchar(100) DEFAULT NULL,
        \`file_kind\` enum('image','voice','video','audio','file') NOT NULL DEFAULT 'file',
        \`size_bytes\` bigint(20) unsigned DEFAULT 0,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uk_stored_name\` (\`stored_name\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`messenger_messages\` (
        \`id\` bigint(20) NOT NULL AUTO_INCREMENT,
        \`topic_id\` int(11) NOT NULL,
        \`user_id\` int(11) NOT NULL,
        \`content\` text DEFAULT NULL,
        \`attachment_id\` bigint(20) DEFAULT NULL,
        \`reply_to_id\` bigint(20) DEFAULT NULL,
        \`is_pinned\` tinyint(1) NOT NULL DEFAULT 0,
        \`is_deleted\` tinyint(1) NOT NULL DEFAULT 0,
        \`deleted_by\` int(11) DEFAULT NULL,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`),
        KEY \`idx_topic_created\` (\`topic_id\`, \`created_at\`),
        KEY \`idx_topic_pinned\` (\`topic_id\`, \`is_pinned\`),
        KEY \`idx_user\` (\`user_id\`),
        KEY \`idx_attachment\` (\`attachment_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`messenger_bans\` (
        \`id\` int(11) NOT NULL AUTO_INCREMENT,
        \`user_id\` int(11) NOT NULL,
        \`banned_by\` int(11) NOT NULL,
        \`reason\` varchar(255) DEFAULT NULL,
        \`expires_at\` datetime NOT NULL,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`),
        KEY \`idx_user_expires\` (\`user_id\`, \`expires_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    await addColumnIfNotExists(conn, 'messenger_topics', 'reaction_emojis', "TEXT DEFAULT NULL COMMENT 'آرایه JSON از اموجی‌های مجاز برای ری‌اکشن در این تاپیک'");
    await conn.query(`ALTER TABLE messenger_topics MODIFY COLUMN post_mode ENUM('everyone','admin_only','specific_users') NOT NULL DEFAULT 'everyone';`);
    await addColumnIfNotExists(conn, 'messenger_topics', 'allowed_user_ids', "TEXT DEFAULT NULL COMMENT 'آرایه JSON آیدی کاربرانی که در حالت specific_users اجازه ارسال دارند'");
    await addColumnIfNotExists(conn, 'messenger_topics', 'is_pinned', 'TINYINT(1) NOT NULL DEFAULT 0');
    await addColumnIfNotExists(conn, 'messenger_topics', 'image_file', "VARCHAR(255) DEFAULT NULL COMMENT 'عکس پروفایل تاپیک، توسط ادمین قابل تنظیم'");
    await addColumnIfNotExists(conn, 'radio_settings', 'mp3_stored_name', "VARCHAR(255) DEFAULT NULL COMMENT 'نام فایل MP3 دانلودشده و ذخیره‌شده محلی'");
    await addColumnIfNotExists(conn, 'radio_settings', 'mp3_size_bytes', 'BIGINT UNSIGNED DEFAULT NULL');
    await addColumnIfNotExists(conn, 'radio_settings', 'mp3_downloaded_at', 'TIMESTAMP NULL DEFAULT NULL');
    await addColumnIfNotExists(conn, 'radio_settings', 'user_editable', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'آیا کاربران مشخص‌شده اجازه‌ی تغییر لینک MP3 این رادیو را دارند'");
    await addColumnIfNotExists(conn, 'radio_settings', 'editor_user_ids', "TEXT DEFAULT NULL COMMENT 'آرایه‌ی JSON آیدی کاربرانی که اجازه‌ی ویرایش لینک MP3 این رادیو را دارند'");
    await addColumnIfNotExists(conn, 'messenger_topics', 'description', "VARCHAR(300) DEFAULT NULL COMMENT 'توضیح کوتاه درباره این روم، زیر عنوان در لیست تاپیک‌ها نمایش داده می‌شود'");

    // -------------------- محدودیت خرید آواتار فروشگاه --------------------
    await addColumnIfNotExists(conn, 'shop_avatars', 'purchase_limit', "INT DEFAULT NULL COMMENT 'حداکثر تعداد خرید کل (NULL = نامحدود)'");
    await addColumnIfNotExists(conn, 'shop_avatars', 'allowed_ranks', "TEXT DEFAULT NULL COMMENT 'آرایه JSON رنک‌های مجاز به خرید (خالی/NULL = همه رنک‌ها)'");

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`messenger_reactions\` (
        \`id\` bigint(20) NOT NULL AUTO_INCREMENT,
        \`message_id\` bigint(20) NOT NULL,
        \`user_id\` int(11) NOT NULL,
        \`emoji\` varchar(20) NOT NULL,
        \`created_at\` timestamp NOT NULL DEFAULT current_timestamp(),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uk_msg_user\` (\`message_id\`, \`user_id\`),
        KEY \`idx_message\` (\`message_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    `);

    console.log('✅ Database schema verified/created.');
  } finally {
    conn.release();
  }
}

module.exports = { ensureSchema };
