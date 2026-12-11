# Call relay expansion benchmark (2026-12-11)

Existing VPS: 6 vCPU, approx. 12 GB RAM. Resource controls from fc67356 remain enabled. No APK, database migration or external messaging.

## Method
The same isolated workload as the previous four-stage benchmark was used with 100,000 synthetic properties. Per stage: 900 property searches at 25 concurrent requests, synthetic voice (160 bytes/20 ms) and video (1200 bytes/10 ms) 500 packets per endpoint, TURN loopback only, simultaneous FFmpeg render of eight images, two clips, intro/outro and music. The generator shares the same CPU as the relay. Neither real internet bandwidth nor end-to-end WebRTC quality is measured. Each stage launches all requested groups; quota failures must not count as successful. Percent loss is based on packets actually sent, not rejected streams.

## Larger stress profile
400 allocations, 1024 ports, 32 MiB/s configured aggregate reservation, existing six per user and one MiB/s per allocation.

| Stage | Requested voice/video | Voice sent/received | Video sent/received | Search 200 / p95 ms |
| --- | --- | --- | --- | --- |
| 1 | 10/5 | 10000/10000 | 5000/5000 | 900/868 |
| 2 | 20/10 | 20000/20000 | 10000/10000 | 900/394 |
| 3 | 50/20 | 50000/46516 | 20000/18375 | 900/674 |
| 4 | 100/50 | 100000/88683 | 32000/26437 | 900/596 |

30 mixed calls completed without loss in stage 2. Stage 3 voice loss 6.97%, video loss 8.13%; stage 4 voice loss 11.32%, video loss 17.38% among admitted packets and nine video batches rejected. This stress profile is not safe as the live admission ceiling. All 3600 searches succeeded. The full-HD master took 230.481 seconds, 17,880,220 bytes; marketing copy 22.595 seconds, 7,360,137 bytes, 43.2 seconds; total 253.293 seconds.

## Conservative expanded profile
120 allocations, 256 UDP ports (49160–49415 in production), 32 MiB/s reservation, same per-user and per-allocation limits. No authentication or peer restrictions relaxed.

| Stage | Requested voice/video | Voice sent/received | Video sent/received | Search 200 / p95 ms |
| --- | --- | --- | --- | --- |
| 1 | 10/5 | 10000/9704 | 5000/5000 | 900/1392 |
| 2 | 20/10 | 20000/19919 | 10000/9915 | 900/865 |
| 3 | 50/20 | 40000/39070 | 0/0 | 900/899 |
| 4 | 100/50 | 38000/38000 | 0/0 | 900/487 |

All 3600 searches returned 200. Render was active at the end of every stage. Stage 2 admitted all 30 mixed calls with 0.405% voice and 0.85% video packet loss; stage 1 voice loss was 2.96%, showing run-to-run variability. Stage 3 had five rejected voice batches and ten rejected video batches; stage 4 had 31 rejected voice batches and 25 rejected video batches, with 38 admitted voice pairs completing without loss. These are not consistent zero-loss guarantees. The modest production quota increase avoids knowingly admitting the high-loss larger stress stage. Admission is not a fixed number of calls; a call may consume multiple allocations. The actual VPS internet uplink speed was not established.

Deploy with deploy/expand-call-relay.sh --check then --apply only when idle; backup includes original secret-bearing config restricted to root, never committed. Only Coturn restarts. If startup fails, the script attempts restoration. The additional firewall rule covers only UDP 49261–49415. Monitor relay utilisation, quality samples, and search latency; repeat external-device tests before raising limits again. Manual rollback: when no calls are active, restore the recorded backup turnserver.before and metadata.before to their original locations, delete only the added UDP rule, and restart coturn. Do not expose credentials.

Focused call/resource tests: eight passed. No application code was changed; no web or APK build needed.


## Verified live deployment
The conservative run finished the 1080p master in 245.968 seconds (17,880,220 bytes), and marketing copy in 48.906 seconds (7,361,200 bytes, 43.2 seconds); total service runtime 295.182 seconds. Both rounds produced complete output and together returned 7,200 successful isolated searches. Test units stopped.

Deployment ac377f2 was fast-forwarded to the VPS. Preflight found no active relay allocations. Only coturn restarted; new limits and firewall rule confirmed, previous config backed up privately. Health, browse, featured and search endpoints all returned HTTP 200; coturn, dedicated video worker, nginx, PostgreSQL, Redis and PM2 remained active. Authenticated live relay smoke sent and received all 50 test packets (no customer call). Monitoring reported 120 configured allocations and 33,554,432 bytes/second reservation. No APK built.
