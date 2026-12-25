# AssetFlow API Reference

All endpoints are served under `/api`. Mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) on authenticated sessions require the `x-csrf-token` header matching the session's `assetflow_csrf` cookie.

| Module | Endpoint Prefix | Key Endpoints |
|---|---|---|
| Health | `/api/system/health` | `GET /health` |
| Setup | `/api/setup` | `GET /status`, `POST /logo`, `POST /complete` (locked after init) |
| Auth | `/api/auth` | `POST /login`, `POST /logout`, `GET /me`, `PATCH /profile`, `POST /avatar`, `POST /change-password`, `GET /sessions`, `DELETE /sessions/:id` |
| Organization | `/api/org` | `GET/PATCH /`, `POST /logo`, CRUD `/departments`, `/teams`, `/locations` |
| Users & RBAC | `/api/users` | `GET /roles`, `GET /supervisors-list`, CRUD `/`, `POST /:id/reset-password`, `PUT /:id/monitoring-scope`, `PUT /:id/permissions` |
| Assets | `/api/assets` | `GET /summary`, `GET /my-assets`, CRUD `/categories`, CRUD `/`, `POST /:id/upload`, `POST /:id/assign`, `POST /:id/return`, `POST/PATCH /:id/maintenance` |
| Requests | `/api/requests` | `GET /?scope=mine|supervisor-queue|admin-queue|default`, `POST /`, `POST /:id/supervisor-decision`, `POST /:id/admin-decision`, `POST /:id/confirm-handover`, `POST /:id/cancel` |
| Deployments | `/api/deployments` | `GET /`, `GET /asset/:assetId/history` |
| Messaging | `/api/messaging` | `GET /policy`, `GET /contacts`, `GET /conversations`, `GET /unread-count`, `POST /conversations/direct`, `POST /conversations/group`, `GET/POST /conversations/:id/messages`, `POST /conversations/:id/read` |
| Notifications | `/api/notifications` | `GET /`, `PATCH /:id/read`, `POST /read-all`, `DELETE /:id` |
| Audit Logs | `/api/audit` | `GET /` (filter by action, entityType, actorId, date range, search) |
| Reports | `/api/reports` | `GET /dashboard`, `GET /data/:type`, `GET /export/:type?format=csv|xlsx` |
| System | `/api/system` | `GET/PUT /settings`, `GET/POST /backups`, `GET /backups/:file/download`, `DELETE /backups/:file`, `POST /retention/cleanup`, `POST /reset-settings` |
