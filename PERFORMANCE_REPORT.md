# VibeSync Performance & Benchmark Report

## Loopback Server & Multi-Client Synchronization Benchmark (2026-12-23)

Measured via `npm --prefix services/api run benchmark -- --output tests/benchmark-results.json` (`services/api/tests/benchmark.js` raw JSON saved in `services/api/tests/benchmark-results.json`):
- **Environment:** Windows loopback Node `v24.18.1`, independent Socket.IO clients (`2`, `5`, `10`, `20`), single-node wiredTiger `MongoMemoryReplSet` (`8.0.14`), Redis disabled, test rate limits disabled.
- **Total run duration:** `8905 ms`
- **Node process resource snapshot at exit:** `cpu_user_ms: 6859`, `cpu_system_ms: 922`, `rss_bytes: 223154176` (`~212.8 MiB`), `heap_used_bytes: 65551032` (`~62.5 MiB`), `sampled_response_json_bytes: 14314`.

| Metric | Samples | p50 (ms) | p95 (ms) | min (ms) | max (ms) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `registration` | 20 | 215.01 | 252.93 | 204.63 | 261.03 | Bcrypt 12 + Mongo transaction |
| `login` | 8 | 207.47 | 224.32 | 205.53 | 224.32 | Bcrypt verify + refresh family creation |
| `room_create` | 4 | 14.89 | 31.76 | 14.80 | 31.76 | Room + host membership transaction |
| `media_add_url` | 4 | 14.25 | 30.76 | 12.86 | 30.76 | Provider validation + Mongo write |
| `join_2_clients` (`1 host + 1 guest`) | 1 | 39.49 | 39.49 | 39.49 | 39.49 | REST join + WS room subscription |
| `playback_2_clients` | 5 | 9.61 | 26.22 | 8.39 | 26.22 | Host command ACK -> guest `playback:state` |
| `chat_2_clients` | 5 | 8.51 | 26.23 | 7.83 | 26.23 | Host message -> guest `chat:message` |
| `join_5_clients` (`1 host + 4 guests`) | 4 | 82.17 | 104.61 | 82.01 | 104.61 | Concurrent join transactions |
| `playback_5_clients` | 5 | 8.91 | 25.57 | 7.89 | 25.57 | Play + seek fan-out |
| `chat_5_clients` | 5 | 8.88 | 26.21 | 6.99 | 26.21 | Fan-out under 5 clients |
| `join_10_clients` (`1 host + 9 guests`) | 9 | 231.52 | 268.84 | 129.64 | 268.84 | Concurrent join transactions |
| `playback_10_clients` | 5 | 8.22 | 23.58 | 7.61 | 23.58 | Play + seek fan-out |
| `chat_10_clients` | 5 | 6.28 | 8.89 | 5.05 | 8.89 | Fan-out under 10 clients |
| `join_20_clients` (`1 host + 19 guests`) | 19 | 406.82 | 589.63 | 172.38 | 589.63 | Concurrent join transactions (`maxParticipants: 50`) |
| `playback_20_clients` | 5 | 7.22 | 7.67 | 5.30 | 7.67 | Play + seek fan-out under 20 clients |
| `chat_20_clients` | 5 | 6.46 | 27.85 | 5.00 | 27.85 | Fan-out under 20 clients |
| `socket_reconnect` | 4 | 18.89 | 21.34 | 16.56 | 21.34 | Disconnect -> reconnect -> `room:join` catch-up |
| `clock_roundtrip` | 10 | 0.06 | 0.63 | 0.05 | 0.63 | Bounded 2s socket session cache (`assertSocketSession`) eliminated 2 MongoDB queries per ping (down from 0.95ms p50 / 1.88ms p95 prior) |

### Room Membership Scaling Verification (Loopback)
- 2 simulated clients: reported `memberCount: 2` (`consistent: true`)
- 5 simulated clients: reported `memberCount: 5` (`consistent: true`)
- 10 simulated clients: reported `memberCount: 10` (`consistent: true`)
- 20 simulated clients: reported `memberCount: 20` (`consistent: true`)

---

## Frontend & Native Optimizations Implemented (Code-Verified)

1. **Eliminated 250–400ms Screen Re-Render Storms (`PlaybackScrubber` + `Animated.Value` hairline):**
   - Previously `RoomScreen` and `NearbyScreen` updated React `positionMs` state every `250–400ms` inside `onProgress`, forcing full re-renders of video containers, icon SVGs (`24`-bar `Waveform`), participant avatars, and controls.
   - Now `PlaybackScrubber` owns progress/duration UI imperatively via ref (`setPosition` / `setDuration`), and `SyncedMediaPlayer` drives its progress bar via `Animated.Value` without JS re-renders.
2. **Eliminated `ExoPlayerImpl` 5-Second Recreation Loops:**
   - Fixed `SyncedMediaPlayer` `source` memoization to depend strictly on primitive metadata values and resolved `Authorization` headers, preventing new JS object wrappers on 5s heartbeats from reloading native video decoders.
3. **Eliminated Rubber-Banding Command Latency (`RoomContext`):**
   - Lowered `playback:command` socket ACK fallback timeout from `12000ms` to `4500ms`.
   - Added safe immediate UI state transition (`play`, `pause`, `seek`, `setRate`) with automatic snapshot rollback if the server rejects or fails.
4. **Native Off-Main-Thread Queries & Virtualized Rendering:**
   - Android `VibeSyncMediaModule` (`MediaStore`) and `VibeSyncAppDiscoveryModule` (`PackageManager`) execute on dedicated single-thread background executors so scrolling libraries of hundreds of files does not drop UI frames.
   - `LocalMediaBrowser` uses `FlatList` with fixed 68px `getItemLayout`, `initialNumToRender={14}`, and `removeClippedSubviews`. `DiscoverRoomsScreen` and `RoomCard` use `React.memo`.
5. **Eliminated 20-Second Offline Boot Block (`AuthContext`):**
   - Releases `SplashScreen` (`setBooting(false)`) immediately when a cached profile + session exist and skips blocking `authApi.me()` wait when `NetInfo` reports offline.

---

## Unverified Physical Device & Network Conditions

Because no physical Android device or emulator was attached (`adb devices -l` empty), the following hardware/network metrics were **NOT EXECUTED**:
- Cold app startup latency, ANR / crash telemetry on real handsets
- Hardware decoder startup & buffering behavior over cellular / congested Wi-Fi
- Physical Bluetooth LE scan/advertise discovery latency & LAN media transfer throughput for 2, 5, 10, 20 physical phones
- Acoustic speaker playback drift (hardware audio latency)
- CPU/GPU/Battery consumption during long playback + voice sessions
