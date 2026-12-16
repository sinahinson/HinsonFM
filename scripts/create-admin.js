// Creates the first (admin) account and an invite code for a fresh install.
// Usage: npm run create-admin -- <username> <password>
require('dotenv').config();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const pool = require('../src/db');
const { ensureSchema } = require('../src/schema');

async function main() {
  const [username, password] = process.argv.slice(2);
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(username || '') || !password || password.length < 8 || password.length > 14) {
    throw new Error('Usage: npm run create-admin -- <username: 3-30 [a-zA-Z0-9_]> <password: 8-14 chars>');
  }
  await ensureSchema();

  const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
  if (existing.length) throw new Error(`User "${username}" already exists.`);

  const hash = await bcrypt.hash(password, 10);
  const [user] = await pool.query(
    'INSERT INTO users (username, password, ban, `rank`, created_at) VALUES (?, ?, 0, 3, NOW())',
    [username, hash]
  );
  const code = crypto.randomBytes(4).toString('hex');
  await pool.query('INSERT INTO referral_codes (user_id, code, max_count, used_count) VALUES (?, ?, 10, 0)', [user.insertId, code]);

  console.log(`Admin created. Set ADMIN_USER_ID=${user.insertId} in .env`);
  console.log(`Invite code (10 uses): ${code}`);
}

main()
  .catch((err) => { console.error(err.message); process.exitCode = 1; })
  .finally(() => pool.end());
