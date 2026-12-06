# RentalHub scalability and capacity roadmap — Phase 1

Baseline measured on the existing VPS, 6 December 2026. No production load test, artificial customer record, payment, message, schema change or configuration change was performed.

## Baseline and risks

- 6 CPU cores, approximately 12 GB RAM, 193 GB disk (135 GB available at measurement).
- Two online RentalHub Node workers. PostgreSQL has 100 connections allowed, 20 connections observed across all databases in one snapshot, and the configured application pool maximum is 20 per process. Do not increase worker count without budgeting connections for application pools, scheduled jobs, adapters, administration and other applications.
- Redis is installed, running and the configured endpoint answered PING. The generic Redis-compatible module was still process-local: workers could not share its OTP values or request counters. The new shared mode is explicitly opt-in, uses the existing Redis endpoint and existing encryption root key, hashes keys and encrypts stored values.
- Main database was approximately 215 MB, of which audit_logs accounted for 179 MB and roughly 310,741 estimated live rows. This is an early warning: generic request auditing adds a lookup and insert to each request. The current hash-chain append is not atomic across concurrent workers, and some other audit writers have their own conventions. A separate, reviewed audit-ledger design is needed; do not remove, rewrite or truncate current audit evidence.
- Property photo lookup lacked a property_id index. Notification history had user_id but no compound history index and no partial unread index. Existing message receiver/unread and review property/tenant indexes already cover those basic lookups; do not duplicate them.
- Properties had two identical GIN structured_features indexes. Review actual usage and migration dependencies before removing either one. No existing index was dropped.
- Socket.IO already has a PostgreSQL adapter. Background jobs already elect a single PostgreSQL advisory-lock leader. These are good foundations, but a single scheduler, PostgreSQL notification traffic and TURN relay must be benchmarked independently before large-scale operation.
- Mobile and web already receive realtime unread events. The 30-second fallback refresh on every connected client was unnecessarily frequent. The Phase 1 change uses 120-second fallback when connected and 30 seconds when disconnected, small random jitter, visibility checks and no overlapping periodic requests. Immediate notification, focus and reconnect events remain intact.
- Public property search had unbounded caller-supplied limit and OFFSET. Phase 1 caps page size at 100 and rejects invalid/deep offsets above 100,000. Cursor-based search is a later scaling step; do not change existing API response contracts without compatible clients.

## Phase 1 changes

1. Optional shared Redis adapter: SHARED_REDIS_ENABLED=true uses the existing REDIS_URL and existing 64-hex-character NIN_ENCRYPTION_KEY. No new secret is required. Default false retains old operation until a coordinated rollout. Rate-limit increments and expiry are atomic; decrement cannot create an immortal negative key. A live Redis health check is used when the shared mode is enabled. Existing database-backed account lockouts remain unchanged; Redis transport outage currently retains existing local limiter fallback behavior and must be monitored.
2. Bounded property browse/search/featured queries and five additive indexes in 2069_read_path_capacity_indexes.sql. Index creation does not alter any listing, approval, payment, identity or notification records.
3. Web and Android/iOS adaptive unread polling.
4. BACKGROUND_JOBS_ENABLED=false allows future API-only processes. The default is true. At least one healthy worker must remain eligible for the job leader; do not disable all workers.
5. A guarded read-only capacity runner. It cannot target rentalhub.com.ng, the public VPS IP, normal local port 5000 or another remote host.

## Isolated capacity test — before claiming a capacity number

Do not use the existing production database, credentials, real external notification/payment services or a previously used test database containing sensitive data. An approved dedicated synthetic database with a name ending _capacity_test, a separate source checkout/environment and an app bound only to 127.0.0.1 on a non-production port are required. Use synthetic properties/users only. Enable NODE_ENV=test, CAPACITY_TEST_MODE=true and BACKGROUND_JOBS_ENABLED=false on the isolated instance; disable external providers; verify a real isolated database is connected (not the demo fallback). Never copy the production .env into the test environment. The health marker is emitted only with these conditions and the isolated database name. Apply the schema/migrations only to that isolated database. The runner refuses to start without the marker.

Example, from that separate test checkout, after explicit approval and safe configuration:

    node scripts/runCapacityReadTest.js http://127.0.0.1:5501 1000 10
    node scripts/runCapacityReadTest.js http://127.0.0.1:5501 5000 25

Increase gradually, compare p50/p95/p99 request latency, error rates, application CPU/RAM, PostgreSQL connection queues, index scans, cache hit ratio and disk growth. Test write transactions, uploads, messages, registration, payment callbacks, notification fanout and calls separately in mocked/sandbox provider environments rather than adding them to the read runner. A high passing HTTP request rate does not establish the number of simultaneous WebRTC calls or signed-in users.

## Rollout sequence

- Review complete test output and query plans for the new indexes. Apply migration 2069 only after approval, using the existing runner and a rollback backup; no destructive migration. Today the affected tables are small. For future large tables, schedule index creation with an online/concurrent workflow appropriate to the migration runner, rather than blindly locking a large table.
- Code can be released without enabling shared Redis. Before enabling it, verify Redis network restriction, authentication, eviction policy, memory, persistence, encryption key consistency and failover behavior. Coordinate all workers to avoid mixed local/shared OTP state, expect old in-flight OTPs to require a new code, monitor sign-in and rollback if needed. Never expose Redis publicly.
- Begin isolated app workload measurements; record tested requests/second and concurrency with the dataset and workload. Do not use the test runner against production. Add production observability and alerts before increasing worker count.
- Mobile code takes effect only after a separately requested and tested APK/iOS release.

## Growth stages

- First 10k-100k registered users: validated indexes, bounded API work, connection budget, shared cache, audit/storage growth controls, and retention/backup policy. Baseline actual active-user patterns.
- Higher traffic: separate API workers from job workers; durable per-work-item queues and idempotency, rate-limit coordination and alert fanout; read replicas where measured queries benefit; connection proxy if compatible with advisory locks/LISTEN and transactions; dedicated object storage/CDN; independent media/face/AI workers.
- Millions: horizontal API and queue workers across fault domains; resilient cache, dedicated databases and read routing, incremental/cursor search and search service if needed, partitioned event/audit tables with approved retention and independently verifiable hash-chain strategy, independent TURN/video capacity and disaster recovery drills.
- 164 million concurrent: requires global-scale distributed architecture, multi-region traffic distribution, partitioned data and realtime gateways, provider/telecom capacity and a large operations organization. It is not a property of the current code or one VPS. Even one request per active person per minute would be about 2.73 million requests per second. The estimate is illustrative, not an observed load or capacity guarantee.

Do not buy or provision more servers merely because of a registered-user target. Scale when observed demand, measured bottlenecks and reliability requirements justify the next stage.
