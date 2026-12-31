# Media provider contract

`services/api/src/services/mediaProviders.js` validates and resolves source descriptors; `media.service.js` persists metadata and `SyncedMediaPlayer.js` inspects `playbackCapabilities` before initializing native ExoPlayer/AVPlayer, official embed SDKs, or honest external companion handoff cards. VibeSync never scrapes arbitrary HTML pages or uses screen capture (`MediaProjection`).

| Provider | Formats / Scope | Platforms | Integration Mode | Capabilities & Limitations |
| --- | --- | --- | --- | --- |
| `direct-video` | MP4 / M4V / MOV / 3GPP | Android / iOS | `direct-stream` | Full room sync (`play`/`pause`/`seek`/`rate`); optional licensed Widevine (Android) or FairPlay (iOS). |
| `direct-audio` | MP3 / M4A / AAC / WAV / FLAC / OPUS | Android / iOS | `direct-stream` | Full room sync; handles Android `audio/x-m4a`, `audio/mp3`, `audio/x-mpeg` MIME aliases. |
| `direct-hls` | M3U8 / HLS MIME | Android / iOS | `direct-stream` | Full room sync; supports Widevine (Android) and FairPlay (iOS with cert + content ID). |
| `direct-dash` | MPD / DASH MIME | Android | `direct-stream` | Android ExoPlayer synchronized playback; iOS receives clear platform-unsupported guidance. |
| `direct-android` | WEBM / MKV / OGG / OGV | Android | `direct-stream` | Native Android codec playback & sync. |
| `youtube-embed` | YouTube watch, `youtu.be`, `/shorts/`, `/live/` (valid 11-char ID required) | Android / iOS | `official-embed-sync` | Official YouTube IFrame API (`synchronizedPlayback: true`, `seeking: true`). Error `101`/`150` falls back to native YouTube app handoff. |
| `vimeo-embed` | Vimeo numeric video URLs | Android / iOS | `official-embed-sync` | Official Vimeo Player SDK (`synchronizedPlayback: true`, `seeking: true`), subject to owner domain allowlists. |
| `soundcloud-embed` | SoundCloud track / playlist URLs | Android / iOS | `official-embed-sync` | Official SoundCloud Widget API (`synchronizedPlayback: true`); Go+ tracks play 30s previews without sign-in. |
| `external-companion` | Spotify, Apple Music, YouTube Music, Netflix, Prime Video, Disney+/Hotstar, Twitch | Android / iOS | `external-handoff` | **`synchronizedPlayback: false`**, `seeking: false`. Shares metadata & opens native app without claiming DRM-bypassed sync. |

Arbitrary non-media web pages (e.g. `https://media.example.com/page`), local private IPs (`127.0.0.1`, `[::1]`, RFC1918), non-HTTP(S) schemes, and URLs with embedded credentials are strictly rejected with HTTP `400`. Cloud JWT tokens are never forwarded to third-party media hosts or license servers.

See [THIRD_PARTY_STREAMING.md](./THIRD_PARTY_STREAMING.md) for the complete compatibility matrix and [DEVICE_VALIDATION.md](./DEVICE_VALIDATION.md) for hardware validation steps.
