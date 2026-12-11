#!/usr/bin/env bash
set -euo pipefail
umask 077
root=/var/www/rentalhub
unit=/etc/systemd/system/rentalhub-video.service
meta=/etc/rentalhub-relay-capacity.conf
[[ "$(id -u)" = 0 && "$(stat -fc %T /sys/fs/cgroup)" = cgroup2fs ]] || { echo "Root and cgroup v2 required"; exit 1; }
[[ -s "$root/.env" && -s "$root/deploy/rentalhub-video.service" ]] || { echo "Missing deployment source"; exit 1; }
for u in coturn.service nginx.service system-postgresql.slice postgresql@16-main.service redis-server.service pm2-root.service; do
  systemctl is-active --quiet "$u" || { echo "Required unit not active: $u"; exit 1; }
done
if [[ "${1:-}" != --apply ]]; then
  echo "Ready: a dedicated video worker, 2-core maximum, 3.5 GB hard memory cap, weighted shared critical services. No critical service restart."
  exit 0
fi
backup=$(mktemp -d /var/backups/rentalhub-resource-controls.XXXXXXXX)
cp -p "$root/.env" "$backup/env.before"
[[ ! -f "$unit" ]] || cp -p "$unit" "$backup/worker.before"
[[ ! -f "$meta" ]] || cp -p "$meta" "$backup/relay.before"
for u in coturn.service nginx.service system-postgresql.slice postgresql@16-main.service redis-server.service pm2-root.service; do
  systemctl show "$u" -p CPUWeight -p MemoryLow -p IOWeight > "$backup/$u.properties"
done
awk '/^[[:space:]]*(min-port|max-port|total-quota|bps-capacity)[[:space:]]*=[[:space:]]*[0-9]+[[:space:]]*$/ {print}' /etc/turnserver.conf > "$backup/relay.numeric"
grep -q '^min-port=' "$backup/relay.numeric"
grep -q '^max-port=' "$backup/relay.numeric"
install -m 644 "$backup/relay.numeric" "$meta"
install -m 644 "$root/deploy/rentalhub-video.service" "$unit"
systemd-analyze verify "$unit"
systemctl daemon-reload
systemctl set-property coturn.service CPUWeight=300 MemoryLow=256M IOWeight=200
systemctl set-property nginx.service CPUWeight=250 MemoryLow=128M IOWeight=200
systemctl set-property system-postgresql.slice CPUWeight=250 MemoryLow=1G IOWeight=250
systemctl set-property postgresql@16-main.service CPUWeight=250 MemoryLow=1G IOWeight=250
systemctl set-property redis-server.service CPUWeight=250 MemoryLow=256M IOWeight=200
systemctl set-property pm2-root.service CPUWeight=200 MemoryLow=768M IOWeight=200
if grep -q '^PROPERTY_TOUR_EXTERNAL_WORKERS=' "$root/.env"; then
  sed -i 's/^PROPERTY_TOUR_EXTERNAL_WORKERS=.*/PROPERTY_TOUR_EXTERNAL_WORKERS=true/' "$root/.env"
else
  printf '\nPROPERTY_TOUR_EXTERNAL_WORKERS=true\n' >> "$root/.env"
fi
chmod 600 "$root/.env"
printf 'Configured service weights and prepared video cutover. Backup: %s\n' "$backup"
