# AssetFlow Architecture

## Single-Origin Container Design
In production, AssetFlow runs as a single lightweight container serving:
- REST API: `/api/*`
- Real-Time WebSockets: `/socket.io/*`
- Built React SPA: `/*` (fallback to `frontend/dist/index.html`)

This eliminates cross-origin cookie complications for self-hosted deployments while remaining easy to place behind Nginx/Traefik/Caddy for TLS termination.

## Database Architecture (SQLite + Prisma)
SQLite is configured on startup with:
- `PRAGMA journal_mode = WAL;` (concurrent reads alongside writes)
- `PRAGMA foreign_keys = ON;` (strict referential integrity)
- `PRAGMA busy_timeout = 5000;` (graceful lock contention handling)
- Partial unique index `asset_assignments_one_active_per_asset` enforcing at most one `ACTIVE` or `PENDING_RETURN` deployment per asset at the database layer.

### Core Entities (23 Tables)
- **Organization & Config**: `organizations`, `app_settings`
- **RBAC**: `roles`, `permissions`, `role_permissions`, `user_permission_overrides`
- **Structure**: `departments`, `teams`, `locations`
- **Identity**: `users`, `supervisor_scopes`, `sessions`
- **Assets**: `asset_categories`, `assets`, `asset_assignments`, `asset_maintenance`
- **Workflows**: `asset_requests`, `request_approvals`
- **Communication**: `conversations`, `conversation_members`, `messages`, `notifications`
- **Compliance**: `audit_logs`

## Transactional Integrity
Critical lifecycle mutations run inside `prisma.$transaction`:
- First-time setup (org + super admin + initial session)
- Direct asset assignment & reassignment (close previous deployment, create linked new deployment, update asset holder)
- Request handover confirmation (close previous assignment, create new assignment linked to `requestId`, update request status, write approval timeline)
- Password reset / account deactivation (update account + revoke active sessions)
