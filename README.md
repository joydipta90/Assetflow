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

Open `http://localhost:3000` (or the `PORT` you set in `.env`) in your browser. On first launch, AssetFlow automatically launches the **First-Time Setup Wizard**.

> **Persistent Data**: SQLite database files, uploaded assets/logos/attachments, and backups are persisted under `./storage/database`, `./storage/uploads`, and `./storage/backups` via Docker volumes. Rebuilding or restarting containers never deletes data.

---

## First-Time Setup Wizard

On a fresh database, AssetFlow redirects automatically to `/setup` instead of the login screen:

1. **Step 1 — Organization Configuration**
   - Enter Organization Name, Short Name, Contact Email (optional), Timezone, Date/Time Format, and Description.
   - Optionally upload a PNG/JPG/WebP/GIF organization logo (displayed across the sidebar, login page, and extension).
2. **Step 2 — Initial Super Administrator**
   - Create the first **Super Admin** account (Full Name, Username, Email, Password min 8 characters).
   - No default credentials exist anywhere in the codebase.
3. **Step 3 — Application Configuration**
   - Set Application Name, Session Timeout, Max Concurrent Sessions per User, Default Supervisor Monitoring Mode (`RESTRICTED` or `GLOBAL`), Notification Preferences, and whether to include the 11 default IT asset categories.
4. **Step 4 — Review & Finish**
   - Saves configuration atomically to SQLite, permanently locks setup routes, signs you in, and redirects to the Admin Dashboard.

> Organization branding, workflow rules, messaging policies, and security settings can all be modified later under **Settings**.

---

## How to Use AssetFlow

### For Super Admins & Admins
1. **Set Up Structure (`Organization`)**: Create Departments, Teams/Groups, Office Locations, and customize Asset Categories (each category has a short prefix like `LT` or `MN` used to auto-generate Asset IDs such as `LT-0001`).
2. **Create Users & Scopes (`Users & Scopes`)**:
   - Add Employees, Supervisors/TLs, and Admins (only Super Admin can create Admins or customize individual Admin permission overrides via the lock icon).
   - Assign each employee's Department, Team, and Supervisor.
   - Click the shield icon on any **Supervisor** to choose **Global Monitoring** (all employees & assets), **Restricted Group Monitoring** (multiple assigned teams/departments + direct reports), or **Disabled**.
3. **Manage Assets (`Assets`)**:
   - Click **Register Asset** (leave Asset ID blank to auto-generate, or enter a custom unique ID).
   - Upload photos/attachments, update statuses (`Available`, `Reserved`, `Assigned`, `Pending Return`, `Under Maintenance`, `Damaged`, `Retired`), log maintenance records, or directly **Assign / Reassign / Confirm Return** from an asset's detail page.
4. **Process Requests & Handovers (`Requests → Admin Allocation Queue`)**:
   - Review supervisor-approved requests, click **Approve** (marks available assets as `Reserved`), and once the device is physically handed over click **Confirm Handover**.
   - Reassignment handovers atomically close the previous employee's deployment record, create a linked new deployment, preserve the full history, and notify both employees.
5. **Configure Messaging & Policies (`Settings`)**:
   - Toggle live chat rules (`Employee-to-Employee`, `TL-to-TL`, `TL-to-Admin`, `Employee-to-Admin`, `Employee-to-TL`, Group Chats, Attachments, Max Attachment MB).
   - Create and download hot SQLite backups under **Settings → Backups & Retention** or run data retention cleanup.
6. **Monitor & Report (`Deployments`, `Reports`, `Audit Logs`)**:
   - Track exact assignment durations (years/months/days), preview 6 built-in reports, export **CSV** or **Excel (`.xlsx`)**, and review the immutable system audit trail.

### For Supervisors / Team Leaders
1. **Dashboard & Deployments**: View active deployments and asset usage duration within your assigned visibility scope (`Global` or `Restricted`).
2. **Approve Requests (`Requests → Supervisor Queue`)**: Open pending requests from your team, review the asset and reason, and **Approve** or **Reject** with an optional comment. *Approving forwards the request to Admin — ownership never changes until Admin confirms physical handover.*
3. **Messages**: Chat with employees in your scope, Admins, and other supervisors (if enabled by policy).

### For Employees
1. **Browse & Request an Available Asset (`Assets`)**: Filter by status (`Available`), search by name/brand/category, click **Request**, enter your reason and priority, and submit.
2. **Request Reassignment of a Deployed Asset**: Open an already-assigned asset to view non-private status info (holder name, department if enabled, deployment duration) and click **Request Reassignment** with a reason.
3. **Track Requests & Assets (`Requests`, `Dashboard`)**: Monitor request timelines (`Pending Supervisor` → `Pending Admin` → `Allocation in Progress` → `Completed`), view equipment currently assigned to you, or request a return.
4. **Messages**: Communicate directly with your assigned supervisor and IT Admins (employee-to-employee messaging is disabled unless enabled by Admin).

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

### How to Use the Browser Extension

1. **Connect to Server**: Click the **AssetFlow Companion** toolbar icon, enter your server URL (e.g. `https://assetflow.company.com` or `http://localhost:3100`), click **Connect to Server**, and approve the browser host permission prompt for that origin.
2. **Sign In**: Enter your existing AssetFlow username/email and password. Optionally enable **Remember login (30 days)**.
3. **Use Role Tabs**:
   - **Home**: Role-specific stats, quick actions, and deep links to the web portal.
   - **Assets**: Switch between `My Assets`, `Available`, and `All`; search and submit **Request** or **Reassignment** forms inline.
   - **Approvals / Requests**: Employees track request status; Supervisors/Admins review and **Approve / Reject** pending requests with optional comments.
   - **Chat**: View unread counts, start authorized direct conversations, read threads, and reply inline.
   - **Bell Icon (Notifications)**: View alerts, mark read/all read, or click to open the related item in AssetFlow.
4. **Change Server or Preferences**: Click the **gear icon** to open Extension Settings, change the AssetFlow Server URL (automatically clears old credentials and resets badges), toggle browser notifications, switch Light/Dark/System theme, or sign out.

See [browser-extension/README.md](browser-extension/README.md) for full details.

---

## Troubleshooting

- **Port `3000` already in use**: Set `PORT=3100` (or another free port) and `APP_URL=http://localhost:3100` in `.env`, then run `docker compose up -d`.
- **Serving behind HTTPS reverse proxy**: Set `COOKIE_SECURE=true`, `TRUST_PROXY=1`, and `APP_URL=https://assetflow.company.com` in `.env` (see [docker/nginx.conf](docker/nginx.conf)).
- **Extension says server unreachable**: Confirm the URL includes `http://` or `https://`, no trailing `/api`, and that `<server-url>/api/extension/health` returns JSON with `"extensionCompatible": true`.
- **Locked out of Admin account**: Use the CLI recovery command under *Common Operations → Emergency Admin Recovery* above.

---

## Documentation

- [Architecture & Design](docs/ARCHITECTURE.md)
- [API Reference](docs/API.md)
- [Security Guide](docs/SECURITY.md)
- [Backup & Restore](docs/BACKUP_AND_RESTORE.md)
- [Contributing](CONTRIBUTING.md)

## License

MIT License — see [LICENSE](LICENSE).
