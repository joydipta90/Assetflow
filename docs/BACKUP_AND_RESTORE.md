# Backup & Restore Guide

## Option 1: Admin Panel (Recommended)
1. Navigate to **Settings → Backups & Retention**.
2. Click **Create Backup Now** — executes SQLite `VACUUM INTO` for a hot, consistent snapshot.
3. Download backups to off-site storage as needed.

## Option 2: CLI Backup Script
```bash
sh docker/backup.sh
```
Snapshots `./storage/database/assetflow.db` into `./storage/backups/` cleanly using `sqlite3` / container API.

## Restoring a Backup
1. Stop the container:
   ```bash
   docker compose stop assetflow
   ```
2. Replace `./storage/database/assetflow.db` (and remove stale `-wal`/`-shm` files):
   ```bash
   cp ./storage/backups/<backup-file>.db ./storage/database/assetflow.db
   rm -f ./storage/database/assetflow.db-wal ./storage/database/assetflow.db-shm
   ```
3. Start AssetFlow:
   ```bash
   docker compose start assetflow
   ```
