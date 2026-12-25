# AssetFlow Companion — Browser Extension

Lightweight cross-browser companion extension for **AssetFlow** supporting:

- **Google Chrome** (Manifest V3)
- **Chromium / Brave / Arc** (Manifest V3)
- **Microsoft Edge** (Manifest V3)
- **Mozilla Firefox** (WebExtensions MV3 with `background.scripts`, Firefox 115+)

## Features

- **Dynamic Server URL Setup** — Connects to any self-hosted AssetFlow domain or local IP, verifies `/api/extension/health` compatibility, requests host permission **only** for that origin, and clears credentials immediately when the server URL changes.
- **Short-Lived Token Auth + Refresh Rotation** — Uses `/api/extension/auth/*` against the existing AssetFlow backend & database. Stores session tokens only in `browser.storage.local` (never `localStorage`, never plaintext passwords).
- **Role-Aware Popup (`390 × 580 px`)** —
  - *Employee*: My Assets, Available Assets, Quick Asset Request, Reassignment Request, My Requests.
  - *Supervisor*: My Team, Team Assets, Pending Approvals (Approve/Reject with comment — never transfers ownership directly).
  - *Admin*: Fleet stats, Pending Requests, Quick Web Portal access.
- **Quick Chat & Notifications** — Live messaging policy enforcement, unread badge counter on the extension icon, native browser notifications (deduplicated via `browser.alarms`).
- **Light, Dark & System Themes**.

## Build from Source

```bash
cd browser-extension
npm install
npm run typecheck
npm run build
```

Outputs created under `browser-extension/build/`:

- `chromium/` — Unpacked Chrome/Edge/Chromium build
- `firefox/` — Unpacked Firefox build
- `assetflow-chromium.zip` — Packaged Chromium/Edge zip
- `assetflow-firefox.zip` — Packaged Firefox zip

## Installation

### Chrome / Edge / Chromium
1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `browser-extension/build/chromium`.

### Mozilla Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select `browser-extension/build/firefox/manifest.json`.
   *(For permanent installation, sign `assetflow-firefox.zip` via AMO.)*

## First-Time Configuration
1. Click the **AssetFlow Companion** toolbar icon.
2. Enter your server URL (e.g., `https://assetflow.company.com` or `http://localhost:3100`).
3. Approve the browser permission prompt for that origin.
4. Sign in with your existing AssetFlow username/email and password.

## Security
- Zero duplicate databases or separate auth systems.
- Changing the server URL wipes stored tokens and resets notification state.
- All RBAC, supervisor monitoring scopes, and chat permissions are enforced server-side.
