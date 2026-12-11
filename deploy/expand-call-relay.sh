#!/usr/bin/env bash
# Expand only the tested relay profile. Existing credentials, peers, and all other services remain untouched.
set -Eeuo pipefail
umask 077
conf=/etc/turnserver.conf
meta=/etc/rentalhub-relay-capacity.conf
[[ $(id -u) == 0 ]] || { echo "Root required"; exit 1; }
systemctl is-active --quiet coturn.service
systemctl is-active --quiet rentalhub-video.service
ufw status | grep -q '^Status: active'
for entry in min-port=49160 max-port=49260 total-quota=100 user-quota=6 max-bps=1048576 bps-capacity=20971520; do
  [[ $(grep -cFx "$entry" "$conf") == 1 ]] || { echo "Unexpected existing relay profile: $entry"; exit 1; }
done
# Inspect local relay ports owned by coturn, not all ephemeral sockets.
idle() {
  local sockets
  sockets=$(ss -H -uanp) || return 1
  ! awk '$0 ~ /turnserver/ { n=split($4,a,":"); p=a[n]+0; if(p>=49160 && p<=49260) found=1 } END{exit !found}' <<< "$sockets"
}
idle || { echo "Active relay allocations; defer change until idle"; exit 1; }
if ufw status | grep -q '49261:49415/udp'; then echo "Expanded firewall rule already exists; inspect manually"; exit 1; fi
if [[ ${1:-} != --apply ]]; then echo "Ready for 120 allocations, 256 UDP ports, 32 MiB/s aggregate bandwidth. A relay-only restart is required."; exit 0; fi
backup=$(mktemp -d /var/backups/rentalhub-relay-expansion.XXXXXXXX)
cp -p "$conf" "$backup/turnserver.before"
if [[ -f "$meta" ]]; then cp -p "$meta" "$backup/metadata.before"; fi
firewall_added=0
config_changed=0
rollback() {
  status=$?
  trap - ERR
  if ((config_changed)); then
    cp -p "$backup/turnserver.before" "$conf"
    if [[ -f "$backup/metadata.before" ]]; then cp -p "$backup/metadata.before" "$meta"; else rm -f "$meta"; fi
    systemctl restart coturn.service || true
  fi
  if ((firewall_added)); then ufw --force delete allow 49261:49415/udp || true; fi
  echo "Relay expansion failed; attempted restoration. Backup: $backup" >&2
  exit "$status"
}
trap rollback ERR
ufw allow 49261:49415/udp comment 'RentalHub call media expansion'
firewall_added=1
idle || { echo "New allocation appeared; deferring restart"; false; }
config_changed=1
sed -i -e 's/^max-port=49260$/max-port=49415/' -e 's/^total-quota=100$/total-quota=120/' -e 's/^bps-capacity=20971520$/bps-capacity=33554432/' "$conf"
awk '/^[[:space:]]*(min-port|max-port|total-quota|bps-capacity)[[:space:]]*=[[:space:]]*[0-9]+[[:space:]]*$/ {print}' "$conf" > "$backup/relay.numeric"
install -m 644 "$backup/relay.numeric" "$meta"
systemctl restart coturn.service
sleep 2
systemctl is-active --quiet coturn.service
ss -H -lun | grep -q ':3478 '
ss -H -ltn | grep -q ':3478 '
trap - ERR
echo "Relay expanded. Backup: $backup"
