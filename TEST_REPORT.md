# VibeSync Test Report

Executed on Windows (`Node v24.18.1`, npm `11.16.0`, OpenJDK `17.0.21`, Android SDK Build-Tools `35.0.0`/`36.0.0`, Gradle `8.14.3`, `Kotlin 2.1.20`). All numbers below come directly from executed test runs in this repository; tests isolated at hardware/device boundaries are explicitly marked.

## Automated & Build Verification Summary

| Check | Result | Scope / Counts | Status / Notes |
| --- | --- | --- | --- |
| Backend Jest (`services/api`) | PASS | **4 suites, 43 tests passed, 0 failed** (`32.447s`) | Real Express HTTP, Socket.IO, MongoDB `8.0.14` replica set (`MongoMemoryReplSet`), disk Multer uploads |
| Mobile Jest (`apps/mobile`) | PASS | **12 suites, 124 tests passed, 0 failed** (`3.182s`) | Playback sync/reset regressions, multi-selection (`1/2/5/10/50`), offline queue, `PackageManager` discovery mocks, Voice/Session |
| Android Kotlin JUnit (`:app:testDebugUnitTest`) | PASS | **1 suite, 5 tests passed, 0 failed** (`0.109s`) | Real JVM test (`NearbyProtocolTest`: RFC 9110 byte ranges, RFC 4231 HMAC, constant-time compare) |
| Repo ESLint (`npm run lint`) | PASS | **0 errors, 0 warnings** | Covers both `services/api` and `apps/mobile` (`RoomScreen`, `NearbyScreen`, `SyncedMediaPlayer`, `src/thirdParty/*`, etc.) |
| Source AST Parse (`npm run check:source`) | PASS | **163 JS files parsed cleanly** | Zero syntax errors |
| Production JS Bundle (`bundle:android`) | PASS | Exit 0 (`index.android.bundle` + 19 assets) | Release environment configured via `apply-env.js --production` (`https://vibesync-main.onrender.com`) |
| Android Kotlin + Release APK (`:app:assembleRelease`) | PASS | Exit 0 (`6m 44s`, `639` tasks) | Produced `apps/mobile/android/app/build/outputs/apk/release/app-release.apk` (`125,374,630` bytes, SHA-256 `97F35E44782818498D932A3375DEA694A52C5313FE5F97526F7B3DEE1E56340A`); `:app:lintVitalRelease` passed |
| Physical Android Device / Emulator (`adb devices -l`) | NOT EXECUTED | 0 attached devices | Device install, launch logcat, physical BLE/Wi-Fi transfer, acoustic drift, hardware DRM, and battery remain **UNVERIFIED on physical hardware** |
| iOS Xcode Build | NOT EXECUTED | Windows host | macOS/Xcode unavailable |

---

## Suite-by-Suite Breakdown

### Backend (`services/api/tests/`)
| Suite | Passed | Failed | Key Verified Scenarios |
| --- | --- | --- | --- |
| `tests/integration.test.js` | 10 | 0 | Auth registration/refresh reuse/revocation, room creation/join/approval/passwords, host playback auth, HTTP byte-range media streaming, chat replay, speak moderation |
| `tests/reliability.test.js` | 18 | 0 | Concurrent room joins/capacity, transactional playback sequences, scheduled starts, `youtube-embed` / `external-companion` / DASH / HLS / FairPlay capability contracts, SSRF private IP rejection, MIME spoof rejection |
| `tests/streaming-audit.test.js` | 3 | 0 | 10-track Android MIME alias uploads (`audio/x-m4a`, `audio/mp3`), `setMedia` track switching with `autoplay`, YouTube/Vimeo/Netflix capability contracts, 20-guest concurrent `playback:state` broadcasts, 10 rapid sequential seeks, disconnected guest reconnect catch-up, host-only security (`403 HOST_ONLY`) |
| `tests/transport.test.js` | 12 | 0 | Socket origins, presence & bridge contracts |

### Mobile (`apps/mobile/__tests__/`)
| Suite | Passed | Failed | Key Verified Scenarios |
| --- | --- | --- | --- |
| `__tests__/local-media.test.js` | 11 | 0 | `pickMultipleMediaFiles` preserving `1`, `2`, `5`, `10`, and `50` files; `0`-byte file filtering & cancel handling; `mergeSelectedMedia` dedupe; Android MIME inference; offline queue `AsyncStorage` persistence; `VibeSyncMedia` permission/MediaStore mocks; `LocalMediaBrowser` multi-select checkbox UI |
| `__tests__/third-party.test.js` | 6 | 0 | Dynamic `PackageManager` app discovery (no hardcoded installed list), honest compatibility matrix (`synchronizedPlayback: false` on DRM platforms), URL content-ID parsing, YouTube `101`/`150` error classification, `ThirdPartySourcePicker` UI submission |
| `__tests__/sync-regression.test.js` | 5 | 0 | **2–5s playback reset regression** (`===` reference stability of `Video.source` across 5s heartbeat clones, zero spurious `seek`), `upload` auth header gating before mount (eliminates HTTP 401), `ClockSync.markStale()` retaining offset on resume, DRM `COMPANION HANDOFF` UI without `<Video>`, YouTube error `101` external launch fallback |
| `__tests__/player.test.js` | 5 | 0 | Load gating, scheduled starts, buffer pause gating, load timeout retry, external DRM header isolation |
| `__tests__/nearby.test.js` | 24 | 0 | Nearby address validation, `/vibesync/media` & `?id=` path allowlist, timeouts, HMAC recovery proof, playback timelines |
| `__tests__/sync.test.js` | 8 | 0 | ClockSync NTP filtering, PlaybackSync `120ms`/`850ms` rate & seek correction decisions, sequence guards |
| `__tests__/room-lifecycle.test.js` | 5 | 0 | Room entry deduplication, cancellation, stale snapshot guards, reconnect recovery |
| `__tests__/voice.test.js` | 11 | 0 | LiveKit/mesh WebRTC teardown & moderation |
| `__tests__/session.test.js` | 8 | 0 | Refresh rotation races, origin binding, session clearing |
| `__tests__/core-regression.test.js` | 25 | 0 | Invite code normalization, message merge ordering, reduced-motion & error paths |
| `__tests__/layout-config.test.js` | 13 | 0 | Layout & origin config validation |
| `__tests__/accessibility.test.js` | 3 | 0 | Touch targets & accessibility roles |

### Android Native JUnit (`apps/mobile/android/app/src/test/`)
| Suite | Tests | Skipped | Failures |
| --- | --- | --- | --- |
| `com.vibesync.nearby.NearbyProtocolTest` | 5 | 0 | 0 |
