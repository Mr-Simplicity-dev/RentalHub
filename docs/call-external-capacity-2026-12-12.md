# Call quality and external capacity check — 2026-12-12

## Live web/backend and mobile source

- Keep direct ICE paths available, with authenticated TURN as a fallback; do not force calls through the VPS. Measure a relay candidate on either end; never label a missing candidate as direct.
- Web and mobile share 240p/360p/480p/720p adaptation, slower recovery than downgrade, graduated screen-share frame-rate/bitrate limits, an existing audio-only suggestion, and best-effort speech priority on platforms that support it. Keep existing echo cancellation, automatic gain, noise processing and device-supported codecs. Pausing the web camera detaches its sender track; the mobile pause already detached it. Do not interrupt the microphone or require a fresh call.
- A burst of active relay traffic or poor relay quality holds new video jobs. Running renders are not stopped. The dedicated worker waits for a 60-second quiet period before accepting another job. Direct-media call volume alone is no longer counted as relay pressure; the disk, RAM and CPU gates still apply.
- Super Admin Background Jobs now distinguishes directly connected and relayed samples and shows Linux UDP buffer counters since boot (not an individual call's lost packets).
- The deployed relay remains at 120 allocations, 256 ports, and 32 MiB/s. No evidence justified raising its limit, changing the network buffer settings, or disabling any security protections.

## Windows-to-VPS benchmark

Separate authenticated TURN listener limited to the computer's IP, with temporary credentials, synthetic calls, isolated property search database, and dedicated test renderer. The Windows computer generated voice-shaped and video-shaped UDP traffic; no real calls or production records were created. The first render used eight photos, two clips, intro, outro and music and produced a 1080p master and 43.2-second marketing copy.

The staged targets were 10/5, 20/10, 50/20, 100/50, 200/100 and 500/250 voice/video pairs. Progression required complete admissions, at most 3% loss, on-time load generation, HTTP search success and an active render. The last two stages also need independent proof of adequate uplink bandwidth. This is synthetic network evidence, not an end-to-end support guarantee for a device, network or codec.

| Attempt | Voice pairs | Video pairs | Voice / video packet loss | Search result | Timing |
| --- | ---: | ---: | --- | --- | --- |
| First diagnostic | 10/10 | 5/5 | 2.61% / 1.36% | 900/900, p95 321 ms | Windows generator was up to 58.8 s late; search and renderer active, but the delayed media window did not fully overlap searches |
| Second diagnostic | 10/10 | 5/5 | 0.44% / 20.04% | 900/900, p95 281 ms | 1,130 late send slots omitted; search started with media, render active |

VPS receive and send buffer-error counters did not rise in the second measured search window. These tests cannot tell whether the observed loss was caused by the Windows computer, its internet path, the test scheduler, or a combination. No higher limits should be inferred from them.

| Final paced run | 10/10 | 5/5 | 18.01% / 19.99% | 900/900, p95 789 ms | 221 late send slots omitted; the test listener recorded 120 receive-buffer drops |
| Repeat after recreating test sockets | 10/10 | 5/5 | 12.93% / 2.98% | 900/900, p95 255 ms | 158 late slots omitted; no Linux buffer counter increase in this window |

All 3,600 searches returned HTTP 200. The final production-shaped render took 166.122 seconds for the 17,880,220-byte master and 22.303 seconds for the 7,361,225-byte marketing copy. Four separate attempts at stage 1 did not consistently meet the external gate. Stages 2–6 were not run externally; progressing would not produce a sound capacity measurement. The public port 13478 was used only for the source-restricted isolated relay and was removed after testing.

A temporary Linux receive-ceiling trial was restored to 212,992 bytes. The observed test socket buffer did not change, so it was not a valid larger-buffer performance comparison. Production sockets, kernel settings and relay quota were unchanged. A renewed buffer test should use another newly generated temporary test credential, verify socket buffers before traffic starts, and run only after a reliable wired uplink and paced sender meet stage 1.

## Checks

Full backend suite: 762 passed, zero failed, one skipped. Native call scripts: 36 passed. Web production build succeeded. The live health, browse, featured and search endpoints returned HTTP 200; capacity without sign-in returned 401. Database dry run found all 223 migrations already applied. RentalHub API reloaded and idle video worker restarted; production Coturn was not restarted. No APK or IPA built.
