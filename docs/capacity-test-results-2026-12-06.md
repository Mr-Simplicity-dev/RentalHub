# Phase 2 — Controlled RentalHub read-capacity test

Date: 6 December 2026. Test source commit: e8e176d. Mobile source commit: 750886b.

## Isolation and dataset

Existing Contabo VPS only. Six CPU cores and about 12 GB RAM. No new hosting. The live website was not load tested.

A dedicated PostgreSQL database named rentalhub_capacity_test and a non-superuser test role were created. Only the production schema was copied, not production rows, customer data, settings or credentials. The isolated database contains 100 synthetic landlords, 10 synthetic states, 10,000 fictional listings and 40,000 fictional photo references. Its measured size after testing was 37 MB.

The isolated app uses a separate restricted local workspace, a separate .env with generated test secrets, no production provider credentials, no background jobs, a four-connection database pool and HTTP bound to 127.0.0.1:5501. It ran one Node process with reduced OS scheduling priority, rather than exposing a new public endpoint. The performance runner checked its isolated database marker before sending requests. Each wave used a fresh isolated process to preserve the normal route rate limits. Live health was checked before/after every wave and the test process stopped after completion. No test SMS, WhatsApp, email, payment or push notification was sent.

## Actual results

The workload mixed existing browse, featured and search property endpoints. The smoke test verified the expected 20, 10 and 20 result records respectively.

| Concurrent read clients | Requests | Successful responses | Requests/second | Median ms | p95 ms | p99 ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 300 | 300 | 101.70 | 44.44 | 87.53 | 128.07 |
| 10 | 600 | 600 | 106.44 | 81.36 | 190.48 | 270.88 |
| 25 | 900 | 900 | 101.84 | 224.74 | 438.33 | 490.88 |

Total 1,800 load requests, zero errors. Available VPS memory was about 9.1 GB during and after load waves, and live health returned OK throughout. These are measured results for the synthetic read workload, not a guarantee of total production throughput, maximum simultaneous users, large-scale registration or simultaneous calls. The throughput plateau near 100 requests/s in this **one-worker, four-connection, reduced-priority** experiment warrants further investigation before raising load. Concurrent clients are not the same as unique registered users or simultaneous calls.

## Database indexes

Production migration 2069 was run by the owner; all five new indexes were verified present. It was not reapplied by this test.

On the isolated database, PostgreSQL used idx_property_photos_property_primary for a primary photo lookup (0.713 ms measured execution time) and idx_properties_market_recent via an index-only scan for the first 20 listings (0.359 ms). These are individual warm-cache query plans, not end-to-end API timings.

The test database accumulated 1,812 audit rows during 1,800 load requests and the additional health/smoke probes. This confirms the global request ledger is a significant write workload, even for reads. Production audit history must be preserved. Prioritize a reviewed design for separating routine access telemetry from tamper-evident security/financial audit events, time partitioning and archival retention; then benchmark again. Do not remove existing audit records or relax security controls to improve a benchmark.

## Next tests

1. Profile slow query and pool-wait time on the isolated database. Inspect the exact count query per property page, repeated feature-flag/user checks and audit writes. Use larger fictional datasets (e.g. 100,000/1,000,000 listings) after checking resource headroom.
2. Benchmark two and more isolated API workers after measuring the production PostgreSQL connection budget. Verify shared Redis state, cache failure behavior and independent session/OTP isolation; do not use live verification providers in a test.
3. Add separate controlled workloads for account creation, payment state-machine idempotency, notification queues, property media uploads, socket connections and WebRTC relay bandwidth. Never equate the present HTTP read workload with those workloads.
4. Add persistent operational measurements and alerts, then grow application workers, background workers, database/storage and media/call infrastructure only as demand requires.

The isolated database is available for subsequent approved tests; it is not connected to the production app. The isolated HTTP test listener was confirmed stopped.

## Production rollout

The owner separately approved shared Redis activation and the graceful backend reload. The website build was published using the readable staging procedure; migration 2069 was not rerun. SHARED_REDIS_ENABLED is now true, the existing local Redis endpoint responded PONG, both RentalHub workers reloaded, public homepage and property browse returned HTTP 200, API health reported OK, and the elected job leader heartbeat was fresh. A private rollback copy of the prior server configuration was kept. In-flight one-time codes issued before the rollout can require a new request. No APK was built or changed.
