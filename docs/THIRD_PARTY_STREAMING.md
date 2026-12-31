# VibeSync Third-Party Streaming Architecture & Compatibility Matrix

## Design Principle

VibeSync does **not** use screen capture (`MediaProjection`), UI accessibility scraping, or unauthorized stream extraction to simulate support for DRM-protected apps. Third-party platforms enforce OS sandboxing, per-user authentication, Hardware Widevine/FairPlay DRM, and API terms of service. VibeSync respects those boundaries explicitly and classifies every source under one of three honest integration modes:

1. **`direct-stream` (Synced Stream):** Direct HTTP(S) media streams (`.mp4`, `.m4v`, `.mov`, `.mp3`, `.m4a`, `.aac`, `.wav`, `.flac`, `.m3u8` HLS, `.mpd` DASH on Android) played via native ExoPlayer / AVPlayer with full host-authoritative NTP/monotonic clock synchronization (`play`, `pause`, `seek`, `setRate`).
2. **`official-embed-sync` (Official Embed Sync):** Platforms offering an official programmatic player SDK/embed bridge (`YouTube` IFrame Player API, `Vimeo` Player SDK, `SoundCloud` Widget API). Synchronized `play`, `pause`, and `seek` are supported where the content owner has allowed embedding; uploader restrictions (e.g., YouTube error `101`/`150`) degrade cleanly to an **"Open in App"** fallback.
3. **`external-handoff` (External Companion Reference):** Platforms whose audio/video streams require individual user credentials, proprietary native SDK playback policies, or hardware DRM (`Spotify`, `Apple Music`, `YouTube Music`, `Netflix`, `Prime Video`, `Disney+ / Hotstar`, `Twitch`). VibeSync dynamically discovers whether the app is installed, shares the verified content URL/metadata inside the room, and opens the native app via Android Intent / deep link with **`synchronizedPlayback: false`** accurately declared.

---

## Modular Architecture (`apps/mobile/src/thirdParty/`)

- `PlatformCapabilities.js`: Defines `INTEGRATION_MODES`, room-sync eligibility checks (`supportsRoomSync`, `requiresExternalLaunch`), and human-readable capability badges.
- `PlatformRegistry.js`: Authoritative platform registry, hostname matchers, URL content-ID extractors (`extractYouTubeVideoId`, `extractVimeoVideoId`), `identifyPlatformFromUrl()`, and `getPlatformCompatibilityMatrix()`.
- `ApplicationDiscovery.js`: Bridges to native Android `VibeSyncAppDiscoveryModule` (`PackageManager` queries bounded by `<queries>` in `AndroidManifest.xml` for Android 11+ visibility compliance) and safe scheme/intent launching (`launchThirdPartyApp()`).
- `PlaybackAdapters/embedHtml.js`: Isolated official HTML/JS SDK bridges for `youtube-embed`, `vimeo-embed`, and `soundcloud-embed` (`buildYouTubeHtml`, `buildVimeoHtml`, `buildSoundCloudHtml`).
- `ErrorHandling/ThirdPartyError.js`: Structured error classification including YouTube uploader embed restriction detection (`101`/`150` -> `EMBED_DISABLED` with external launch action).

Backend enforcement lives in `services/api/src/services/mediaProviders.js`, ensuring server-side validation rejects private IPs (SSRF prevention), malformed URLs, or unverified generic web pages (`400 UNSUPPORTED_MEDIA_SOURCE`) while persisting accurate `playbackCapabilities` descriptors.

---

## Platform Compatibility Matrix

| Platform | Integration Mode | Dynamic App Discovery | Content Identification | Programmatic Play/Pause | Programmatic Seek & Sync | DRM / Sandboxing | Authentication | Limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Direct Streams (MP4/HLS/DASH/Audio)** | `direct-stream` | N/A | File/URL + MIME | Yes | Yes (Full NTP + Drift) | Optional licensed Widevine (Android) / FairPlay (iOS) | Public or provider-signed URL | Provider-signed URLs expire externally; DASH is Android-only. |
| **YouTube** (`com.google.android.youtube`) | `official-embed-sync` | Yes (`<queries>`) | Video ID (`watch?v=`, `youtu.be/`, `/shorts/`, `/live/`) | Yes (IFrame API) | Yes (IFrame API) | No DRM bypass | Optional Google account | Uploaders/rightsholders can block embeds (`101`/`150`); VibeSync launches YouTube app as fallback. Ads/age gates follow each viewer's account. |
| **Vimeo** (`com.vimeo.android.videoapp`) | `official-embed-sync` | Yes (`<queries>`) | Numeric Video ID | Yes (Vimeo Player SDK) | Yes (Vimeo Player SDK) | Domain privacy respected | Public or domain whitelist | Domain-restricted private videos fail embed playback unless whitelisted by owner. |
| **SoundCloud** (`com.soundcloud.android`) | `official-embed-sync` | Yes (`<queries>`) | Artist/Track URL | Yes (Widget SDK) | Yes (Widget SDK) | Go+ rights respected | Optional SoundCloud account | SoundCloud Go+ tracks play 30s previews without subscriber sign-in. |
| **YouTube Music** (`com.google.android.apps.youtube.music`) | `external-handoff` | Yes (`<queries>`) | Share URL | No (`false`) | No (`false`) | Account/DRM gated | Individual subscription | No third-party sync API; shares reference & opens YouTube Music app. |
| **Spotify** (`com.spotify.music`) | `external-handoff` | Yes (`<queries>`) | Track/Album/Playlist URL | No (`false`) | No (`false`) | Widevine / App remote SDK restricted | Individual Spotify account | Shared multi-user audio sync violates unapproved developer terms and requires Spotify Premium/SDK app registration; VibeSync performs honest app handoff only. |
| **Apple Music** (`com.apple.android.music`) | `external-handoff` | Yes (`<queries>`) | Share URL | No (`false`) | No (`false`) | FairPlay DRM | Individual subscription | Launches Apple Music as companion reference without room seek sync. |
| **Netflix** (`com.netflix.mediaclient`) | `external-handoff` | Yes (`<queries>`) | Title URL | No (`false`) | No (`false`) | Hardware Widevine L1 DRM | Individual subscription | No public third-party playback/sync API; opens native Netflix title cleanly. |
| **Prime Video** (`com.amazon.avod.thirdpartyclient`) | `external-handoff` | Yes (`<queries>`) | Share URL | No (`false`) | No (`false`) | Hardware Widevine DRM | Individual Prime account | Launches Prime Video natively as companion reference. |
| **Disney+ / Hotstar** (`com.disney.disneyplus`, `in.startv.hotstar`) | `external-handoff` | Yes (`<queries>`) | Share URL | No (`false`) | No (`false`) | Hardware Widevine DRM | Individual subscription | Launches native app cleanly without playback control claims. |
| **Twitch** (`tv.twitch.android.app`) | `external-handoff` | Yes (`<queries>`) | Channel/VOD URL | No (`false`) | No (`false`) | Low-latency CDN edge | Optional Twitch login | Live broadcasts vary in per-viewer HLS buffer edge latency; opened as companion channel link. |

---

## Pending External Requirements for Commercial Native App-Remote SDKs

If future product releases seek programmatic control inside companion apps (rather than link handoff):
- **Spotify:** Register an OAuth application on the Spotify Developer Dashboard, obtain Extended Quota / commercial partnership approval, configure Android SHA-1 fingerprints & redirect URIs, and note Spotify Premium is required on each listener device for App Remote SDK remote playback.
- **Apple Music (MusicKit):** Obtain Apple Developer Membership, enable MusicKit App Identifier & developer JWT signing keys on the backend, and require an active Apple Music subscription per participant.
- **DRM Subscription Video Services (Netflix, Prime Video, Disney+):** No public SDK exists for synchronized third-party control; companion deep-linking remains the only compliant, non-MediaProjection integration path.
