#!/usr/bin/env bash
set -euo pipefail
umask 077
backup="$1"
root=/var/www/rentalhub
unit=/etc/systemd/system/rentalhub-video.service
meta=/etc/rentalhub-relay-capacity.conf
[[ "$backup" == /var/backups/rentalhub-resource-controls.* && -d "$backup" && -f "$backup/env.before" ]] || { echo "Invalid backup path"; exit 1; }
systemctl stop rentalhub-video.service || true
systemctl disable rentalhub-video.service || true
if [[ -f "$backup/worker.before" ]]; then install -m 644 "$backup/worker.before" "$unit"; else rm -f "$unit"; fi
if [[ -f "$backup/relay.before" ]]; then install -m 644 "$backup/relay.before" "$meta"; else rm -f "$meta"; fi
for u in coturn.service nginx.service system-postgresql.slice postgresql@16-main.service redis-server.service pm2-root.service; do
  [[ -f "$backup/$u.properties" ]] || continue
  cpu=$(sed -n 's/^CPUWeight=//p' "$backup/$u.properties"); io=$(sed -n 's/^IOWeight=//p' "$backup/$u.properties"); mem=$(sed -n 's/^MemoryLow=//p' "$backup/$u.properties")
  [[ "$cpu" =~ ^[0-9]+$ ]] || cpu=100
  [[ "$io" =~ ^[0-9]+$ ]] || io=100
  [[ "$mem" =~ ^[0-9]+$ ]] || mem=0
  systemctl set-property "$u" CPUWeight="$cpu" IOWeight="$io" MemoryLow="$mem"
done
# Restore only the one flag, preserving unrelated environment changes.
sed -i '/^PROPERTY_TOUR_EXTERNAL_WORKERS=/d' "$root/.env"
grep '^PROPERTY_TOUR_EXTERNAL_WORKERS=' "$backup/env.before" >> "$root/.env" || true
chmod 600 "$root/.env"
systemctl daemon-reload
cd "$root"
pm2 reload rentalhub
printf 'Restored prior resource controls and API video ownership.\n'
