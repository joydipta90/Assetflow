# AssetFlow

**Enterprise IT Asset Request, Allocation, Tracking, Monitoring, and Management System**

AssetFlow is a lightweight, modern, self-hosted, containerized web application built for organizations that want complete control over IT asset inventory, employee requests, supervisor approval workflows, physical handover tracking, deployment duration monitoring, real-time internal messaging, audit logging, and reporting — without relying on a third-party SaaS platform.

---

## Features

- **First-Time Setup Wizard** — Automatically detects an uninitialized database, configures organization branding (name, logo, timezone, date/time format), creates the initial Super Administrator account, applies application defaults, and permanently locks setup routes.
- **Role-Based Access Control (RBAC)** — Four roles (`SUPER_ADMIN`, `ADMIN`, `SUPERVISOR`, `EMPLOYEE`) with fine-grained permissions and per-user overrides.
- **Asset Inventory Management** — Configurable categories with auto-generated Asset ID prefixes (`LT-0001`, `DT-0001`, etc.), duplicate Asset ID & serial number prevention, status lifecycle tracking, image/attachment uploads, and maintenance logs.
- **Dual Request & Approval Workflows** —
  - *Available Asset Requests*: Employee → Supervisor Approval → Admin Approval → Physical Handover → Assigned.
  - *Already-Deployed Asset Reassignment*: Privacy-safe current holder summary → Reassignment Request → Supervisor Approval (does **not** transfer ownership) → Admin Handover Transaction (closes previous deployment, creates new one, preserves full history, notifies both employees).
- **Deployment Duration Monitoring** — Tracks exact days/months/years assigned from real timestamps without overwriting previous assignments.
- **Supervisor Monitoring Scopes** — Configure each supervisor independently for **Global Monitoring**, **Restricted Group Monitoring** (multiple teams/departments + direct reports), or **Disabled**, strictly enforced on backend APIs.
- **Real-Time Messaging & Notifications** — Cookie-authenticated Socket.IO chat with direct & group conversations, online presence, typing indicators, read/unread badges, message search, attachments, and live admin-configurable messaging permissions (`employee_to_employee`, `tl_to_tl`, `tl_to_admin`, `user_to_admin`, `user_to_tl`, group chat, attachment size limit).
- **Audit Trail & Exports** — Immutable audit logs, interactive Recharts dashboards, and one-click CSV / Excel (`.xlsx`) exports across inventory, deployments, employee/department allocations, requests, and maintenance.
- **Persistent SQLite Backups** — Hot consistent backups via `VACUUM INTO` from the Admin Panel or CLI scripts, stored in persistent Docker volumes.
- **Modern Enterprise UI** — Linear/Vercel-inspired design with Light, Dark, and System themes, responsive mobile drawers/tables, skeleton loaders, and debounced search.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Radix UI (shadcn/ui style), Recharts, TanStack Query, Socket.IO Client |
| Backend | Node.js 22 LTS, Express 4, TypeScript, Socket.IO, Zod |
| Database | SQLite (WAL mode + partial unique indexes) + Prisma ORM |
| Security | `bcryptjs` (cost 12), DB-backed `httpOnly` sessions, CSRF tokens, Helmet CSP, Rate Limiting, Account Lockout |
| Exports | `exceljs` (`.xlsx`) & injection-safe CSV |
| Deployment | Docker, Docker Compose, optional Nginx reverse proxy |

---

## Quick Start (Docker Compose)

```bash
git clone https://github.com/joydipta90/assetflow.git
cd assetflow
cp .env.example .env
# Edit .env and set a strong SESSION_SECRET (e.g. openssl rand -hex 32)
docker compose up -d --build
```

Open `http://localhost:3000` in your browser. On first launch, AssetFlow automatically launches the **First-Time Setup Wizard**.

> **Persistent Data**: SQLite database files, uploaded assets/logos/attachments, and backups are persisted under `./storage/database`, `./storage/uploads`, and `./storage/backups` via Docker volumes. Rebuilding or restarting containers never deletes data.

---

## Local Development

```bash
npm install
npm run db:generate
npm run db:push
npm run dev
```

- Frontend dev server: `http://localhost:5173` (proxies `/api` and `/socket.io` to backend)
- Backend API server: `http://localhost:3000`

### Running Tests & Production Build

```bash
npm test
npm run build
```

---

## Common Operations

### View Logs
```bash
docker compose logs -f assetflow
```

### Update Application
```bash
git pull origin main
docker compose up -d --build
```

### Emergency Admin Recovery (CLI)
There is no public setup-reset endpoint. To recover a locked or forgotten admin account:
```bash
docker compose exec assetflow node /app/backend/dist/scripts/recovery.js unlock <username>
docker compose exec assetflow node /app/backend/dist/scripts/recovery.js reset-password <username> <newPassword>
```

### Backups & Restore
See [docs/BACKUP_AND_RESTORE.md](docs/BACKUP_AND_RESTORE.md).

---

## Browser Extension — AssetFlow Companion

AssetFlow includes a lightweight, cross-browser extension under [`browser-extension/`](browser-extension/) supporting **Google Chrome**, **Chromium**, **Microsoft Edge**, and **Mozilla Firefox**.

- **Dynamic Server Connection**: Enter any self-hosted AssetFlow URL (HTTPS domain or local IP). Origin host permissions are requested strictly for the configured server.
- **Token Security**: Short-lived access tokens + rotating refresh tokens stored in `browser.storage.local` (never `localStorage` or plaintext passwords). Changing the server URL wipes credentials immediately.
- **Role-Aware Popup**: Quick access to My Assets, Available Assets, Requests, Reassignment Requests, Supervisor Approvals (respecting monitoring scope), Team Overview, Quick Chat (respecting messaging policy), and native browser notifications with icon badge counts.

### Build & Install

```bash
cd browser-extension
npm install
npm run build
```

- **Chrome / Edge / Chromium**: Open `chrome://extensions` (or `edge://extensions`) → enable **Developer mode** → **Load unpacked** → select `browser-extension/build/chromium`.
- **Firefox**: Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on...** → select `browser-extension/build/firefox/manifest.json`.
- Packaged archives are generated at `browser-extension/build/assetflow-chromium.zip` and `browser-extension/build/assetflow-firefox.zip`.

See [browser-extension/README.md](browser-extension/README.md) for full details.

---

## Documentation

- [Architecture & Design](docs/ARCHITECTURE.md)
- [API Reference](docs/API.md)
- [Security Guide](docs/SECURITY.md)
- [Backup & Restore](docs/BACKUP_AND_RESTORE.md)
- [Contributing](CONTRIBUTING.md)

## License

MIT License — see [LICENSE](LICENSE).
