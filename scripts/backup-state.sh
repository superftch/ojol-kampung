#!/usr/bin/env bash
# Backup runtime state Kampung Ojol (/data/runtime) dari container app yang sedang jalan.
#
# Database SQLite disalin dengan online backup API (aman saat worker menulis), file lain
# apa adanya. Secret yang diturunkan dari Docker secrets (/data/config.env, token
# cloudflared) tidak ikut, karena berada di luar /data/runtime.
# Arsip tetap berisi data sensitif (cookie sesi akun, identitas browser), jadi file
# dibuat dengan izin 600 dan direktori 700.
#
# Pemakaian (dari folder repo di server):
#   scripts/backup-state.sh
# Cron harian 03:15 (buat folder log dulu: mkdir -p ~/backups/ojol):
#   15 3 * * * cd /home/ubuntu/ojol-kampung && scripts/backup-state.sh >> "$HOME/backups/ojol/backup.log" 2>&1
#
# Variabel opsional:
#   OJOL_BACKUP_DIR               tujuan arsip lokal (default: ~/backups/ojol)
#   OJOL_BACKUP_KEEP_DAYS         hapus arsip lokal lebih tua dari N hari (default: 14)
#   OJOL_BACKUP_RCLONE_REMOTE     salin juga ke remote rclone (offsite). Pakai remote `crypt`,
#                                 mis. "ojol-crypt:", karena arsip berisi cookie sesi akun.
#   OJOL_BACKUP_REMOTE_KEEP_DAYS  bila diisi, hapus arsip ojol-state-* di remote yang lebih tua
#                                 dari N hari. Kosong = remote tidak pernah dipangkas.
#
# Restore (worker dan app harus berhenti dulu). File yang tidak ada di arsip tidak dihapus;
# kepemilikan file (uid app) ikut dipulihkan karena tar berjalan sebagai root:
#   docker compose stop app worker
#   docker compose run --rm --no-deps -T --entrypoint sh app -c \
#     'find /data/runtime \( -name "*-wal" -o -name "*-shm" \) -delete && tar -xzf - -C /data/runtime' < ARSIP.tar.gz
#   (WAL/SHM lama wajib dihapus agar tidak ditimpakan ke database hasil restore.)
#   docker compose up -d app worker
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${OJOL_BACKUP_DIR:-$HOME/backups/ojol}"
KEEP_DAYS="${OJOL_BACKUP_KEEP_DAYS:-14}"
REMOTE="${OJOL_BACKUP_RCLONE_REMOTE:-}"

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

out="$BACKUP_DIR/ojol-state-$(date +%Y%m%d-%H%M%S).tar.gz"
tmp="$out.partial"
trap 'rm -f "$tmp"' EXIT

cd "$DIR"
docker compose exec -T app python - /data/runtime < scripts/backup_state.py > "$tmp"
tar -tzf "$tmp" > /dev/null
mv "$tmp" "$out"
echo "$(date -Is) Backup OK: $out ($(du -h "$out" | cut -f1))"

find "$BACKUP_DIR" -maxdepth 1 -name 'ojol-state-*.tar.gz' -mtime +"$KEEP_DAYS" -delete

if [ -n "$REMOTE" ]; then
    rclone copy "$out" "$REMOTE"
    echo "$(date -Is) Tersalin ke $REMOTE"
    if [ -n "${OJOL_BACKUP_REMOTE_KEEP_DAYS:-}" ]; then
        rclone delete "$REMOTE" --include 'ojol-state-*.tar.gz' --min-age "${OJOL_BACKUP_REMOTE_KEEP_DAYS}d"
    fi
fi
