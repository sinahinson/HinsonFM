# Security Policy

## Reporting a vulnerability
Please do **not** open a public issue. Use GitHub's **Security → Report a vulnerability** (private advisory) on this repository.

Include the affected file or route, steps to reproduce, and the impact.

## Deployment checklist
- Set a long random `SESSION_SECRET` and a unique `ADMIN_PATH`.
- Serve over HTTPS and set `COOKIE_SECURE=true`.
- Set `TRUST_PROXY` only when running behind a trusted reverse proxy.
- Use a dedicated MySQL user, not `root`.
- Never commit `.env`, database dumps, or the contents of `storage/`.
