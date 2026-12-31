# VibeSync Remaining Limitations & Acceptance Gates

## Release Build & Verification Status

- Backend automated verification (`43/43` tests), mobile unit/regression/UI component verification (`124/124` tests), Android Kotlin JUnit tests (`5/5`), ESLint (`0` errors / `0` warnings), JS AST check (`163` files), and Android native Release APK compilation (`apps/mobile/android/app/build/outputs/apk/release/app-release.apk`, `125,374,630` bytes) **completed and passed**.
- **Release Signing Key:** No upload keystore is shipped inside this source repository. `assembleRelease` built cleanly using fallback signing config unless `VIBESYNC_UPLOAD_STORE_FILE`, `VIBESYNC_UPLOAD_STORE_PASSWORD`, `VIBESYNC_UPLOAD_KEY_ALIAS`, and `VIBESYNC_UPLOAD_KEY_PASSWORD` are supplied in Gradle properties for Play Store / distribution release.

## Unverified Physical Hardware & Environment Boundaries (`NOT EXECUTED`)

1. **Physical Android Device Validation (`adb devices -l` returned 0 connected devices):**
   - On-device APK installation, runtime cold-start time, MediaStore scoped storage permission dialogs on real Android 10–15 handsets, SAF multi-selection across OEM document providers, `PackageManager` discovery against real installed streaming apps, physical BLE/GATT + Wi-Fi hotspot Nearby queues (`2`, `5`, `10`, `20` phones), hardware video decoder memory/battery impact, and acoustic speaker drift remain **UNVERIFIED on physical phones**.
2. **iOS / macOS Build:** Xcode, CocoaPods, and Swift native modules were **NOT EXECUTED** on this Windows host. `VibeSyncMedia` (`MediaStore`) and `VibeSyncAppDiscovery` (`PackageManager`) are implemented natively for Android; iOS safely degrades to `@react-native-documents/picker` (`allowMultiSelection: true`), `Linking.canOpenURL`, and `PlatformRegistry` links unless native iOS equivalents (`PHPhotoLibrary` / `MPMediaLibrary`) are added on macOS.
3. **External Infrastructure:** Live multi-instance Redis failover, remote S3 bucket CORS/Range transfer, LiveKit SFU `revokeTokenTs` cutoff enforcement, coturn UDP relay, and production TLS proxy remain dependent on operator deployment.

## Honest Platform & Legal Boundaries

- **DRM & Third-Party App Sandboxing:** Android OS sandboxing and hardware Widevine L1 / FairPlay DRM prevent VibeSync (or any unprivileged third-party app) from reading internal streams or programmatically seeking inside Spotify, Apple Music, YouTube Music, Netflix, Prime Video, or Disney+ / Hotstar without official partner SDK credentials and per-user subscriptions. VibeSync explicitly discloses these as `external-companion` (`synchronizedPlayback: false`) handoffs and does **not** capture the screen (`MediaProjection`).
- **Embeddable Third-Party Platforms:** YouTube (`youtube-embed`), Vimeo (`vimeo-embed`), and SoundCloud (`soundcloud-embed`) rely on their official HTML/JS player SDKs. Uploaders may disable external embedding (e.g. YouTube error `101`/`150`), in which case VibeSync exposes an explicit **"Open in App"** fallback.
- **Nearby Offline Transport:** Local HTTP LAN transport uses `usesCleartextTraffic` for dynamic private LAN IPv4 addresses (`192.168.x.x`, hotspot gateways), protected by random 24-byte `X-VibeSync-Token` headers (`MessageDigest.isEqual` comparison) and private-subnet checks, rather than per-IP TLS certificates. Operate Nearby mode on trusted private Wi-Fi / WPA2+ hotspots.
- **Mobile Tooling Dev Dependency Notice:** React Native CLI / Metro tooling (`@react-native-community/cli` toolchain) historically flagged transitive `picomatch` advisories in `npm audit`; keep developer build environments isolated from untrusted inputs.
