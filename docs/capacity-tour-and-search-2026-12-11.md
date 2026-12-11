# Capacity follow-up: public searches and property tour video rendering

The VPS has six CPU cores and about 12 GB RAM. The test environment is the separate 10,000-landlord / 100,000-listing / 400,000-photo-reference database from the previous report. No production load test, live property media, provider upload, payment, message or notification was used.

## Public read performance

The repeat test used the bounded anonymous property count cache (10 seconds, per worker; only counts, never returned property details) and the optional separation of successful anonymous public reads from the audit ledger. Authenticated reads, errors, mutations and security/financial/admin actions retain their existing audit behavior.

| Concurrent clients | Requests | HTTP 200 | Prior p95 ms | Optimized p95 ms | Optimized requests/s |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 300 | 300 | 349.19 | 113.91 | 71.57 |
| 10 | 600 | 600 | 1644.12 | 160.79 | 119.69 |
| 25 | 900 | 900 | not attempted previously | 307.48 | 125.75 |

All 1,800 optimized reads succeeded. These are limited isolated trials, not production capacity guarantees. The live website health remained OK.

## Video pipeline

The actual configured master is 3840x2160, 30 fps. The bundled FFmpeg selected originally did not have drawtext; the system FFmpeg supports it. The existing production tour queue had one failed job exhausted after three attempts. No old live job was reset or re-run during testing.

The compatible encoder selector, two-thread filter and encoding cap, lower CPU priority, one-job-at-a-time queue, interruption recovery, clip duration reference fix and audio output retention are present in the current code. One earlier synthetic eight-photo master with audio rendered at 4K in 508.544 seconds, 28,239,926 bytes, with H.264 video and AAC audio, 35.9 seconds of playback. The process reported 3,490,280 KB maximum RSS. The motion clip was omitted from that first master because FFmpeg rejected stabilization radius 24: the radius must be a multiple of 16.

The correction is radius 32 and setpts=2*PTS for the intended half-speed effect. The real isolated four-second source clip then rendered successfully: 51.914 seconds, output 3840x2160 H.264, duration 3.966667 seconds, 5,491,955 bytes. The targeted tour/capacity tests passed 9/9.

4K rendering is CPU-heavy; the production queue remains sequential while using this VPS. Never infer simultaneous large-scale video render or upload capacity from a public read benchmark. For large campaigns, separate rendering workers from application workers and measure entire upload/render/download/provider throughput before raising concurrency. Preserve current quality unless the owner approves different profiles.

## Final complete render and mixed workload

A second end-to-end synthetic 4K render used two photos, the corrected motion clip and test music. It completed with zero warnings in 322.541 seconds (5 minutes 23 seconds); FFprobe confirmed 3840x2160 H.264 video, AAC audio, 22.066667 seconds playback and 16,249,836 bytes. Maximum resident set size was 2,127,640 KB. This verifies the full photo/clip/audio path at the configured quality, not the older failed job or a Cloudinary upload.

During that render a separate isolated read wave of 600 requests and 10 concurrent clients returned 600 HTTP 200, zero errors, 156.42 requests/s and p95 97.23 ms; production health remained OK. The test app and renderer both stopped. These are short, controlled measurements, not guaranteed simultaneous user capacity.

## Approved production rollout

Clip fix commit b19e715 was pushed and fast-forwarded to the VPS. The owner explicitly approved PUBLIC_READ_ACCESS_LOG_ENABLED=true. A private rollback backup was kept and both RentalHub workers gracefully reloaded. Live checks confirmed /usr/bin/ffmpeg, 4K, two encoder threads, healthy API, HTTP 200 public browse, fresh background-job leader heartbeat, and successful anonymous read access records in the ordinary log without a matching audit-ledger row. Existing audit rows were not deleted. No APK was built. The previously failed real tour job was not requeued.
