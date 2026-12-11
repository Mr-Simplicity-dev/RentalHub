# Same-VPS resource separation: capacity retest (2026-12-11)

Production deployment: fc67356. VPS: 6 vCPU, approximately 12 GB RAM. Video rendering has an independent unprivileged systemd service, 2-core CPU ceiling, 2500 MiB soft/3500 MiB hard memory limit, low CPU/IO priority, one job at a time. Coturn, nginx, PostgreSQL, Redis and PM2 have elevated relative resource weights; existing TURN quotas and ports were not changed.

Isolated test: 100,000 synthetic properties, loopback-only TURN with live-equivalent limits, separate search, relay and renderer service cgroups using the same relative weights, 900 search requests per stage (25 concurrent). Media traffic was generated with turnutils_uclient (voice 160 bytes every 20 ms; video 1200 bytes every 10 ms, 500 packets per endpoint). This is not an end-to-end device or ISP quality test. The test was co-located on the VPS, not distributed. Successful pairs below count only complete zero-loss batches divided by two; quota/rejected batches may have attempted additional allocations. The renderer was active at the end of every stage.

| Stage | Requested voice/video pairs | Complete zero-loss voice/video pairs | Search HTTP 200 | Search p95 ms | Available RAM after (MB) |
|---|---:|---:|---:|---:|---:|
| 1 | 10/5 | 10/5 | 900/900 | 507 | 8440 |
| 2 | 20/10 | 18/4 | 900/900 | 393 | 8345 |
| 3 | 50/20 | 22/0 | 900/900 | 355 | 8302 |
| 4 | 100/50 | 24/0 | 900/900 | 375 | 8686 |

All 3,600 searches succeeded. All completed relay batches received every transmitted test packet. Stages 2–4 did not admit all requested media flows; the existing relay quota/bandwidth/port constraints and load generator limit the interpretation. Do not advertise stage 2–4 as supported capacity. The conservative observed fully successful mixed workload is stage 1; real external device tests remain necessary.

Actual render: eight images, two video clips, intro, outro and music; 1080p master generated in 173.721 seconds, 17,880,220 bytes; 43.2-second marketing copy generated in 23.658 seconds, 7,361,154 bytes. Total worker runtime 197.590 seconds, successful exit. Test services stopped after completion; no customer records or messages were generated.

Live verification: video worker enabled/active and updating heartbeat with no sweep errors; coturn, nginx, PostgreSQL, Redis and PM2 active; production health/browse/featured/search each returned HTTP 200. No database migration needed for resource separation (223 already applied). Full local backend suite 759 passed, 0 failed, 1 skipped; focused 24 passed. Production web build successful; no APK built. Prior resource settings backup retained on VPS.

Future vertical upgrade: use an eligible plan's live-migration option only after verified backup; never fresh install. After upgrading, remeasure CPU, RAM, network and TURN allocation/bandwidth limits, then safely raise worker limits/concurrency and relay capacity and repeat the four stages. A larger single server remains a single failure domain; do not infer 10,000 simultaneous calls/videos from this test.

