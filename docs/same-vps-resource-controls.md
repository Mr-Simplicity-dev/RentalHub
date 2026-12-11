# Same-VPS resource separation

The production API remains under its existing PM2 cluster. A new systemd service, rentalhub-video.service, runs the existing durable tour queue independently, with one render at a time, a maximum of two CPU cores, low relative CPU and I/O weights, memory pressure at 2,500 MiB and hard safety cap 3,500 MiB. It has a dynamic unprivileged user, private scratch space, a read-only project filesystem, no extra network listener, separate logs and a heartbeat. It uses the existing private environment and a maximum of four DB connections. The embedded scheduler is disabled by PROPERTY_TOUR_EXTERNAL_WORKERS=true before the separate service starts.

Critical services use relative, persistent CPU/I/O weights and modest MemoryLow protection rather than fixed hard caps: Coturn CPU weight 300, PostgreSQL/Redis/nginx 250, PM2 200, video 25. PostgreSQL's parent slice is also weighted. PM2 includes other applications on this VPS, so its resource measurements are labelled shared; no other app process is restarted. Existing call relay ports, bandwidth limits and secrets remain unchanged. No fixed CPU pinning; unused CPU is available to other services up to their quotas. These weights are relative under contention, not additional CPU or a guaranteed throughput increase. The guard still defers new video jobs under call pressure and host load.

## Cutover

1. Verify cgroup v2, active named services, worker read-only preflight, and no processing property video jobs.
2. Run bash deploy/configure-resource-controls.sh --check. Review the exact service paths and limits.
3. Run bash deploy/configure-resource-controls.sh --apply. It saves private previous settings and changes the one video ownership flag. Record printed backup directory.
4. Build/publish web as usual and gracefully reload RentalHub only. After API ownership is disabled, systemctl enable --now rentalhub-video.service.
5. Verify worker heartbeat at /run/rentalhub-video/heartbeat.json, systemctl is-active, cgroup limits, and live HTTP health. Watch the Super Admin Background jobs page.
6. If cutover fails, use bash deploy/rollback-resource-controls.sh BACKUP_DIRECTORY to stop the new worker, restore prior weights and the previous ownership flag, and reload RentalHub. Do not restore the entire environment over unrelated updates.

The numeric local relay limits are copied to /etc/rentalhub-relay-capacity.conf (no credentials) so the restricted worker can enforce call pressure without reading Coturn's private configuration. Refresh this numeric file if live relay limits ever change. Cloudinary continues storing completed media, and scratch data is cleaned.

A larger VPS can use these same services without redesign. Review CPUQuota, video concurrency, memory caps, PostgreSQL pool sizes and TURN port/bandwidth limits after a controlled benchmark. Do not assume shared vCPUs, uplink, or GPU are upgraded proportionally. Separate physical hosts become useful when compute and network contention, failure isolation, or regional latency become limiting.
