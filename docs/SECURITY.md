# Security Architecture

- **No Default Credentials**: AssetFlow never seeds default usernames, passwords, organizations, or assets.
- **Password Hashing**: `bcryptjs` with cost factor 12.
- **Opaque Database Sessions**: 32-byte cryptographically random tokens stored as SHA-256 hashes in SQLite `sessions`.
- **Cookies**: `httpOnly: true`, `SameSite=Lax`. Set `COOKIE_SECURE=true` in `.env` behind HTTPS.
- **CSRF Protection**: Per-session CSRF token validated with constant-time comparison (`crypto.timingSafeEqual`) on every authenticated mutating request.
- **Account Lockout & Rate Limiting**: Configurable failed attempt lockout (`MAX_FAILED_LOGIN_ATTEMPTS`, `LOCKOUT_DURATION_MINUTES`) and API/login rate limiters.
- **Server-Side RBAC & Scope Filtering**: Permissions, supervisor monitoring scopes (`GLOBAL`/`RESTRICTED`/`DISABLED`), and messaging policies are enforced exclusively on the backend REST API and Socket.IO handshake/events.
- **Safe File Uploads**: Strict MIME/extension allowlists, SVG uploads blocked to mitigate stored XSS, randomized filenames, authenticated serving for private attachments with `X-Content-Type-Options: nosniff`.
- **CSV Formula Injection Protection**: Exports prefix cells starting with `=`, `+`, `-`, `@`, tab, or CR.
- **No Public Setup Reset**: First-time setup permanently locks after completion.
