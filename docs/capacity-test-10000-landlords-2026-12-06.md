# Capacity test: 10,000 fictional landlords

Date: 6 December 2026. Existing VPS, no new servers. The production application was not load tested. No real user accounts, messages, payments or notifications were created or sent.

## Dataset and method

The previously approved isolated database rentalhub_capacity_test was extended in small batches from 100 to **10,000 synthetic landlord accounts**. Each of all 10,000 landlords has fictional property records. Final counts: 100,000 properties, 400,000 photo references (not actual media files), database size 148 MB after testing. This is not a measurement of live photo/video storage.

The local-only isolated app at 127.0.0.1:5501 used one Node worker and a pool of four PostgreSQL connections, with reduced OS priority. The public read runner used the actual browse, featured and search routes. A second guarded runner used separate synthetic native session JWTs, signed only with the isolated test key, for the actual landlord my-properties and dashboard/stats routes. Each landlord request used a distinct synthetic account; property rows were checked against that account's ID. It did not exercise real identity verification, login OTP, payments, upload or calls.

Each wave used a fresh isolated worker; no rate limits were bypassed. Production health and available memory were checked before and after each wave. Escalation stopped when p95 exceeded 1,500 ms or an error was observed. The test listener was confirmed stopped afterward.

## Public property read results

| Concurrent clients | Requests | HTTP 200 | Requests/s | p50 ms | p95 ms | p99 ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 300 | 300 | 30.79 | 146.71 | 349.19 | 520.64 |
| 10 | 600 | 600 | 17.73 | 384.69 | 1644.12 | 2484.41 |

The 10-client wave exceeded the conservative latency safety threshold; higher public read loads were not attempted.

## Authenticated landlord read results

| Concurrent clients | Requests / distinct synthetic landlords | HTTP 200 | Requests/s | p50 ms | p95 ms | p99 ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 300 | 300 | 43.25 | 75.05 | 269.13 | 1023.00 |
| 10 | 600 | 600 | 41.28 | 165.44 | 602.55 | 1305.97 |
| 25 | 900 | 900 | 63.36 | 316.60 | 822.83 | 1436.04 |
| 50 | 900 | 900 | 75.91 | 577.12 | 1443.95 | 1793.17 |
| 100 | 900 | 900 | 44.55 | 1839.45 | 3839.16 | 4503.42 |

All 3,600 authenticated reads succeeded across 3,600 distinct test identities, with no property ownership failures observed. The 100-client wave exceeded the latency threshold. Combined workloads: 4,500 requests, zero errors. The live health endpoint returned OK throughout; approximately 9 GB memory remained available. No claim is made about 10,000 simultaneous clients or the absolute maximum of the VPS.

## Confirmed bottleneck and next steps

An isolated PostgreSQL EXPLAIN ANALYZE of the public exact count query on the 100,000-listing dataset used a parallel sequential scan and hash join, taking 63.238 ms even with warm cache before application and network overhead. An indexed individual landlord's listing lookup took 0.158 ms. The comparison is of individual query plans, not complete endpoint latency.

This shows registered account count is not the first bottleneck in the measured workload; repeated public listing counts and other per-request work are. Optimize the public pagination/count approach (preserving filters, permissions and visibility), reduce redundant lookup work, and separate routine access telemetry from the security/financial audit ledger without deleting any existing history. Profile query and connection-pool time; repeat the same dataset and waves before expanding to 200,000 or one million property rows. Separately test real registration/payment state machines with sandbox providers, uploads, push delivery, WebSocket and TURN capacity. The current test is read-only and reduced-priority; use it as a baseline, not a production SLA.
