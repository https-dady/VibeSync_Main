import { Linking, NativeModules, Platform } from 'react-native';
import { PLATFORM_REGISTRY, findPlatformById } from './PlatformRegistry';

function getNativeDiscovery() {
  return NativeModules.VibeSyncAppDiscovery;
}

function getAllAndroidPackages() {
  const set = new Set();
  for (const platform of PLATFORM_REGISTRY) {
    for (const pkg of platform.androidPackages || []) {
      set.add(pkg);
    }
  }
  return Array.from(set);
}

let cachedDiscovery = null;
let cachedDiscoveryAt = 0;
const DISCOVERY_CACHE_TTL_MS = 30000;

/**
 * Dynamically queries the host OS (Android PackageManager + Manifest <queries>
 * on API 30+, or iOS scheme checks) without hardcoding installed status.
 */
export async function discoverSupportedApplications({ forceRefresh = false } = {}) {
  if (
    !forceRefresh &&
    cachedDiscovery &&
    Date.now() - cachedDiscoveryAt < DISCOVERY_CACHE_TTL_MS &&
    !(typeof process !== 'undefined' && process.env?.JEST_WORKER_ID)
  ) {
    return cachedDiscovery;
  }
  const installedApps = [];
  const availablePlatforms = [];
  const notInstalledPlatforms = [];
  let nativeDiscoveryUsed = false;

  const nativeDiscovery = getNativeDiscovery();
  if (Platform.OS === 'android' && nativeDiscovery?.getInstalledApps) {
    nativeDiscoveryUsed = true;
    try {
      const detected = await nativeDiscovery.getInstalledApps(getAllAndroidPackages());
      const byPkg = new Map((detected || []).map((item) => [item.packageName, item]));

      for (const entry of PLATFORM_REGISTRY) {
        const match = (entry.androidPackages || [])
          .map((pkg) => byPkg.get(pkg))
          .find(Boolean);
        if (match?.installed) {
          const resolved = {
            ...entry,
            installed: true,
            detectedPackage: match.packageName,
            detectedAppName: match.appName || entry.name,
            versionName: match.versionName || '',
            launchable: match.launchable !== false,
          };
          installedApps.push(resolved);
          availablePlatforms.push(resolved);
        } else {
          notInstalledPlatforms.push({ ...entry, installed: false });
        }
      }
      const payload = {
        installedApps,
        availablePlatforms,
        notInstalledPlatforms,
        nativeDiscoveryUsed,
      };
      cachedDiscovery = payload;
      cachedDiscoveryAt = Date.now();
      return payload;
    } catch {
      // Fall through gracefully if native call failed on an unsupported build.
    }
  }

  for (const entry of PLATFORM_REGISTRY) {
    let canOpen = false;
    if (Platform.OS === 'ios' && entry.iosSchemes?.length) {
      for (const scheme of entry.iosSchemes) {
        try {
          if (await Linking.canOpenURL(scheme)) {
            canOpen = true;
            break;
          }
        } catch {
          // Ignore unavailable custom URL schemes on iOS.
        }
      }
    }
    if (canOpen) {
      const resolved = { ...entry, installed: true, detectedAppName: entry.name };
      installedApps.push(resolved);
      availablePlatforms.push(resolved);
    } else {
      notInstalledPlatforms.push({ ...entry, installed: false });
    }
  }

  return {
    installedApps,
    availablePlatforms,
    notInstalledPlatforms,
    nativeDiscoveryUsed,
  };
}

export async function discoverInstalledMediaPlayers() {
  const nativeDiscovery = getNativeDiscovery();
  if (Platform.OS !== 'android' || !nativeDiscovery?.discoverMediaCapableApps) {
    return [];
  }
  try {
    const items = await nativeDiscovery.discoverMediaCapableApps();
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function launchThirdPartyApp({ platformId, packageName, url } = {}) {
  const nativeDiscovery = getNativeDiscovery();
  const entry = platformId ? findPlatformById(platformId) : null;
  const targetUrl = url || entry?.webUrl || '';
  const targetPkg = packageName || entry?.detectedPackage || entry?.androidPackages?.[0] || null;

  if (Platform.OS === 'android' && nativeDiscovery?.openAppOrUrl) {
    return nativeDiscovery.openAppOrUrl(targetPkg, targetUrl);
  }

  if (targetUrl) {
    await Linking.openURL(targetUrl);
    return { opened: true };
  }
  return { opened: false, reason: 'APP_NOT_INSTALLED' };
}
