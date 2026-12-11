# Full HD tour capacity test — 11 December 2026

The 6-vCPU, approximately 12 GB RAM Contabo VPS ran the existing isolated test app and database. No real listings, provider uploads, messages, or payments were used. The synthetic assets were eight still photographs, two motion clips, the branded intro and outro, and music.

| Render | Elapsed seconds | Output |
| --- | ---: | --- |
| Previous 4K test | 882.221 | 38,423,376 bytes |
| First 1080p test | 173.976 | 17,686,747 bytes |
| Concurrent 1080p render A | 203.101 | 17,684,061 bytes |
| Concurrent 1080p render B | 205.555 | 17,684,047 bytes |

Each 1080p file passed strict verification and independent ffprobe: 1920×1080, 43.20 seconds, video and audio. One job was about 5.07× faster than the previous 4K result. Two jobs completed in about 206 seconds wall time. A continuous theoretical ceiling would be about 841 finished videos/day, not a guaranteed production capacity; actual media complexity, voice, network, Cloudinary and capacity pauses add time.

A temporary, isolated PostgreSQL queue inserted 10,000 synthetic jobs with two declared clips each in 0.411 seconds. The actual claim and completion SQL, with a simulated successful renderer in place of encoding, completed all 10,000 unique jobs in 52.828 seconds (zero duplicates). This is a queue test, not 10,000 video files.

Five 900-request waves (25 concurrent clients) ran beside the queue and real render test. All 4,500 calls returned HTTP 200. P95 per wave: 1400.92, 478.38, 648.63, 451.51, 427.89 ms. Early waves overlapped the two real renders; later waves included the queue only or normal isolated searches. The initially unadjusted test-only rate limit returned 429 after the first wave, so the isolated rate limit was raised and the test repeated; live rate limits were not changed. Live health checks stayed OK. Observed available RAM remained above ~7.8 GB during the dual renders; load briefly exceeded the normal admission limit when both renders and synthetic load were forced at once. The guard prevents further jobs from starting under pressure. No claim of zero slowdown or of 10,000 simultaneous renders is made.

No production configuration change or APK build is required. Existing installed app versions may not show the new owner status until their next release.

