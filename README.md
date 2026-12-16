<div align="center">
  <img src="public/assets/readme.jpg" alt="Project Logo" width="150" />

# 📻 HinsonFM
**A self-hosted community platform: online radio, real-time messenger, points shop and admin dashboard.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18.11-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express)
![MySQL](https://img.shields.io/badge/MySQL%20%2F%20MariaDB-4479A1?logo=mysql&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio)

**English** · [فارسی](README.fa.md)

</div>

> The user interface is in Persian (right-to-left).

## ✨ Features

**Radio and community**
- Online radio with a persistent player that keeps playing while you browse
- Invite-only registration with referral codes
- Automatic points for online time, plus a shop (referral slots, sessions, avatars, bio, supporter content)
- Donation page and TeamSpeak ServerQuery integration

**Real-time messenger**
- Topics with posting permissions, rate limits and automatic cleanup
- Text, voice recording, image, audio and video messages
- Replies, pins, reactions, paid ⭐ star reaction, typing indicator
- Moderation: delete, ban, clear chat

**Admin dashboard**
- Users, sessions, donations, radios, avatar shop and uploads
- Site settings, announcements and maintenance mode

**Security**
- bcrypt password hashing, CSRF tokens, offline SVG captcha
- Two-step admin login (password + one-time code via a Bale bot)
- Custom admin URL and IP lockout after failed attempts
- Login-protected messenger files with random names and file-signature checks

## 🧰 Tech stack
Node.js · Express · EJS · MySQL/MariaDB · Socket.IO · Tailwind CSS · Redis (optional)

## 🚀 Quick start

Requirements: Node.js 18.11+, MySQL or MariaDB, and optionally Redis.

```bash
git clone https://github.com/sinahinson/HinsonFM.git
cd HinsonFM
npm ci
cp .env.example .env
```

Create an empty database, then edit `.env`:

```sql
CREATE DATABASE referral_system CHARACTER SET utf8mb4;
```

Create the first admin account and start the server. Tables are created automatically.

```bash
npm run create-admin -- admin 'YourPass123'
npm start
```

Open `http://localhost:3000`. The script prints an invite code for new users. The admin panel lives at the `ADMIN_PATH` you chose.

> **Note:** admin login sends a one-time code through [Bale](https://bale.ai). Set `BALE_API_TOKEN` and `ADMIN_CHAT_IDS`, otherwise you cannot complete the second step.

## ⚙️ Configuration

| Variable | Description |
|---|---|
| `PORT`, `NODE_ENV` | Server port and environment |
| `SESSION_SECRET` | Random string, 32+ characters |
| `COOKIE_SECURE` | `true` when served over HTTPS |
| `TRUST_PROXY` | Number of trusted proxy hops |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Database connection |
| `ADMIN_PATH` | Secret URL of the admin panel |
| `ADMIN_USER_ID` | User ID of the main admin |
| `BALE_API_TOKEN`, `ADMIN_CHAT_IDS`, `BALE_ADMIN_ID` | Bale bot for codes and logs |
| `REDIS_URL` | Optional; in-memory fallback without it |
| `TS_HOST`, `TS_PORT`, `TS_USER`, `TS_PASS`, `TS_SERVER_PORT`, `TS_RANK_ID` | TeamSpeak (optional) |
| `RANKSYSTEM_API_URL`, `RANKSYSTEM_API_KEY` | Ranksystem API (optional) |

## 📁 Project structure

```text
server.js      Entry point
src/           Routes, services, middleware, schema, real-time
views/         EJS templates
public/        CSS, client scripts, assets
scripts/       Setup utilities
db/            Schema reference
storage/       User uploads (git-ignored)
```

## 🛠️ Development

```bash
npm run dev        # restart on change
npm run build:css  # rebuild Tailwind CSS
```

## 🤝 Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## ❤️ Support the project

HinsonFM is free and open source. If it keeps your pet (or your peace of mind) safe, you can help it grow:

- ⭐ **Star the repo** — it's free and it really helps
- 🐛 Open issues and pull requests
- ☕ Donate (replace the placeholders below with your own details):

| Method | Link / address |
|---|---|
| Buy Me a Coffee | `https://coffeebede.com/cena` |
| Crypto Donate | `https://nowpayments.io/donation/cena` |
| USDT (TRC20) | `TPX8bBrZnAXD9sbHJYu1kUwTbKkdZfpXgH` |
| TRON (TRX) | `TPX8bBrZnAXD9sbHJYu1kUwTbKkdZfpXgH` |

<div dir="rtl" align="center">

## Project Info

During the [internet blackout in Iran](https://en.wikipedia.org/wiki/2025_internet_blackout_in_Iran), this site helped people stay connected 24/7 for 88 days and have uninterrupted access to online services and international news radio. The project kept over 25,000 people connected on the national network.

<img src="public/assets/banner.jpg" alt="بنر HinsonFM" />

</div>

## 📄 License
[MIT](LICENSE) © 2026 [S.Hinson](https://github.com/sinahinson). Bundled assets: [third-party notices](THIRD_PARTY_NOTICES.md).
