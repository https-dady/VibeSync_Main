import { INTEGRATION_MODES } from './PlatformCapabilities';

export function extractYouTubeVideoId(rawUrl) {
  if (!rawUrl) return null;
  const trimmed = String(rawUrl).trim();
  const patterns = [
    /(?:(?:www\.|m\.)?youtube\.com\/watch\?.*v=|youtu\.be\/|(?:www\.|m\.)?youtube\.com\/embed\/|(?:www\.|m\.)?youtube\.com\/v\/|(?:www\.|m\.)?youtube\.com\/shorts\/|(?:www\.|m\.)?youtube\.com\/live\/|youtube-nocookie\.com\/embed\/)([A-Za-z0-9_-]{11})/,
  ];
  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function extractVimeoVideoId(rawUrl) {
  if (!rawUrl) return null;
  const match = String(rawUrl)
    .trim()
    .match(/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?(\d{4,14})(?:[/?#]|$)/i);
  return match?.[1] || null;
}

export const PLATFORM_REGISTRY = [
  {
    id: 'youtube',
    name: 'YouTube',
    category: 'video',
    icon: 'video',
    accent: '#FF4E45',
    androidPackages: ['com.google.android.youtube'],
    iosSchemes: ['youtube://'],
    webUrl: 'https://www.youtube.com',
    hosts: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'],
    mediaType: 'video',
    sampleUrl: 'https://www.youtube.com/watch?v=',
    integrationMode: INTEGRATION_MODES.OFFICIAL_EMBED_SYNC,
    providerId: 'youtube-embed',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: true,
      playPauseControl: true,
      seekControl: true,
      synchronizedPlayback: true,
      drmRestricted: false,
      requiresIndividualAuth: false,
    },
    limitation:
      'Synced via the official YouTube IFrame Player API. Videos whose uploader disabled embedding (error 101/150) fall back to opening the YouTube app.',
    parseUrl(urlObj) {
      const videoId = extractYouTubeVideoId(urlObj.toString());
      if (!videoId) {
        return { error: 'Paste a specific YouTube video, Shorts, Live, or youtu.be link containing a video ID.' };
      }
      return { mediaIdentifier: videoId, titleHint: `YouTube (${videoId})` };
    },
  },
  {
    id: 'vimeo',
    name: 'Vimeo',
    category: 'video',
    icon: 'video',
    accent: '#1AB7EA',
    androidPackages: ['com.vimeo.android.videoapp'],
    iosSchemes: ['vimeo://'],
    webUrl: 'https://vimeo.com',
    hosts: ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'],
    mediaType: 'video',
    sampleUrl: 'https://vimeo.com/',
    integrationMode: INTEGRATION_MODES.OFFICIAL_EMBED_SYNC,
    providerId: 'vimeo-embed',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: true,
      playPauseControl: true,
      seekControl: true,
      synchronizedPlayback: true,
      drmRestricted: false,
      requiresIndividualAuth: false,
    },
    limitation: 'Synced via Vimeo Player SDK for public or domain-permitted embeds.',
    parseUrl(urlObj) {
      const videoId = extractVimeoVideoId(urlObj.toString());
      if (!videoId) {
        return { error: 'Paste a Vimeo link ending in a numeric video ID (e.g. https://vimeo.com/76979871).' };
      }
      return { mediaIdentifier: videoId, titleHint: `Vimeo #${videoId}` };
    },
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    category: 'music',
    icon: 'music',
    accent: '#FF5500',
    androidPackages: ['com.soundcloud.android'],
    iosSchemes: ['soundcloud://'],
    webUrl: 'https://soundcloud.com',
    hosts: ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com'],
    mediaType: 'audio',
    sampleUrl: 'https://soundcloud.com/',
    integrationMode: INTEGRATION_MODES.OFFICIAL_EMBED_SYNC,
    providerId: 'soundcloud-embed',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: true,
      playPauseControl: true,
      seekControl: true,
      synchronizedPlayback: true,
      drmRestricted: false,
      requiresIndividualAuth: false,
    },
    limitation: 'Synced via SoundCloud Widget SDK; Go+ subscription tracks play 30s previews without sign-in.',
    parseUrl(urlObj) {
      const parts = urlObj.pathname.split('/').filter(Boolean);
      if (parts.length < 2 && urlObj.hostname !== 'on.soundcloud.com') {
        return { error: 'Paste a specific SoundCloud artist/track URL.' };
      }
      return { mediaIdentifier: urlObj.toString(), titleHint: parts[parts.length - 1] || 'SoundCloud Track' };
    },
  },
  {
    id: 'spotify',
    name: 'Spotify',
    category: 'music',
    icon: 'music',
    accent: '#1DB954',
    androidPackages: ['com.spotify.music'],
    iosSchemes: ['spotify://'],
    webUrl: 'https://open.spotify.com',
    hosts: ['open.spotify.com', 'spotify.link'],
    mediaType: 'audio',
    sampleUrl: 'https://open.spotify.com/track/',
    integrationMode: INTEGRATION_MODES.EXTERNAL_HANDOFF,
    providerId: 'external-companion',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: false,
      playPauseControl: false,
      seekControl: false,
      synchronizedPlayback: false,
      drmRestricted: true,
      requiresIndividualAuth: true,
    },
    limitation:
      'Spotify tracks are DRM-encrypted and gated to individual accounts; opens natively in Spotify as a shared room reference without automated seek sync.',
    parseUrl(urlObj) {
      return { mediaIdentifier: urlObj.toString(), titleHint: 'Spotify Track' };
    },
  },
  {
    id: 'youtube-music',
    name: 'YouTube Music',
    category: 'music',
    icon: 'music',
    accent: '#FF0000',
    androidPackages: ['com.google.android.apps.youtube.music'],
    iosSchemes: ['youtubemusic://'],
    webUrl: 'https://music.youtube.com',
    hosts: ['music.youtube.com'],
    mediaType: 'audio',
    sampleUrl: 'https://music.youtube.com/watch?v=',
    integrationMode: INTEGRATION_MODES.EXTERNAL_HANDOFF,
    providerId: 'external-companion',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: false,
      playPauseControl: false,
      seekControl: false,
      synchronizedPlayback: false,
      drmRestricted: true,
      requiresIndividualAuth: true,
    },
    limitation:
      'YouTube Music requires its native app and user account for audio playback; VibeSync shares the link and launches the app.',
    parseUrl(urlObj) {
      return { mediaIdentifier: urlObj.toString(), titleHint: 'YouTube Music' };
    },
  },
  {
    id: 'apple-music',
    name: 'Apple Music',
    category: 'music',
    icon: 'music',
    accent: '#FA243C',
    androidPackages: ['com.apple.android.music'],
    iosSchemes: ['music://'],
    webUrl: 'https://music.apple.com',
    hosts: ['music.apple.com'],
    mediaType: 'audio',
    sampleUrl: 'https://music.apple.com/',
    integrationMode: INTEGRATION_MODES.EXTERNAL_HANDOFF,
    providerId: 'external-companion',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: false,
      playPauseControl: false,
      seekControl: false,
      synchronizedPlayback: false,
      drmRestricted: true,
      requiresIndividualAuth: true,
    },
    limitation:
      'Protected by FairPlay DRM and subscriber sign-in; opens in Apple Music as a companion handoff.',
    parseUrl(urlObj) {
      return { mediaIdentifier: urlObj.toString(), titleHint: 'Apple Music' };
    },
  },
  {
    id: 'netflix',
    name: 'Netflix',
    category: 'video',
    icon: 'video',
    accent: '#E50914',
    androidPackages: ['com.netflix.mediaclient'],
    iosSchemes: ['nflx://'],
    webUrl: 'https://www.netflix.com',
    hosts: ['netflix.com', 'www.netflix.com'],
    mediaType: 'video',
    sampleUrl: 'https://www.netflix.com/title/',
    integrationMode: INTEGRATION_MODES.EXTERNAL_HANDOFF,
    providerId: 'external-companion',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: false,
      playPauseControl: false,
      seekControl: false,
      synchronizedPlayback: false,
      drmRestricted: true,
      requiresIndividualAuth: true,
    },
    limitation:
      'Protected by hardware Widevine L1 DRM and Android app sandboxing; opens in Netflix without external playback control or screen capture.',
    parseUrl(urlObj) {
      return { mediaIdentifier: urlObj.toString(), titleHint: 'Netflix Title' };
    },
  },
  {
    id: 'prime-video',
    name: 'Prime Video',
    category: 'video',
    icon: 'video',
    accent: '#00A8E1',
    androidPackages: ['com.amazon.avod.thirdpartyclient'],
    iosSchemes: ['aiv://'],
    webUrl: 'https://www.primevideo.com',
    hosts: ['primevideo.com', 'www.primevideo.com'],
    mediaType: 'video',
    sampleUrl: 'https://www.primevideo.com/',
    integrationMode: INTEGRATION_MODES.EXTERNAL_HANDOFF,
    providerId: 'external-companion',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: false,
      playPauseControl: false,
      seekControl: false,
      synchronizedPlayback: false,
      drmRestricted: true,
      requiresIndividualAuth: true,
    },
    limitation:
      'Protected by Widevine DRM and individual Prime login; launches natively in Prime Video as a companion link.',
    parseUrl(urlObj) {
      return { mediaIdentifier: urlObj.toString(), titleHint: 'Prime Video' };
    },
  },
  {
    id: 'disney-hotstar',
    name: 'Disney+ / Hotstar',
    category: 'video',
    icon: 'video',
    accent: '#113CCF',
    androidPackages: ['com.disney.disneyplus', 'in.startv.hotstar'],
    iosSchemes: ['disneyplus://', 'hotstar://'],
    webUrl: 'https://www.disneyplus.com',
    hosts: ['disneyplus.com', 'www.disneyplus.com', 'hotstar.com', 'www.hotstar.com'],
    mediaType: 'video',
    sampleUrl: 'https://www.disneyplus.com/',
    integrationMode: INTEGRATION_MODES.EXTERNAL_HANDOFF,
    providerId: 'external-companion',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: false,
      playPauseControl: false,
      seekControl: false,
      synchronizedPlayback: false,
      drmRestricted: true,
      requiresIndividualAuth: true,
    },
    limitation:
      'Protected by Widevine DRM and individual account auth; launches the native streaming app cleanly.',
    parseUrl(urlObj) {
      return { mediaIdentifier: urlObj.toString(), titleHint: 'Disney+ / Hotstar' };
    },
  },
  {
    id: 'twitch',
    name: 'Twitch',
    category: 'video',
    icon: 'video',
    accent: '#9146FF',
    androidPackages: ['tv.twitch.android.app'],
    iosSchemes: ['twitch://'],
    webUrl: 'https://www.twitch.tv',
    hosts: ['twitch.tv', 'www.twitch.tv', 'm.twitch.tv'],
    mediaType: 'video',
    sampleUrl: 'https://www.twitch.tv/',
    integrationMode: INTEGRATION_MODES.EXTERNAL_HANDOFF,
    providerId: 'external-companion',
    capabilities: {
      discovery: true,
      contentIdentification: true,
      playbackInitiation: true,
      stateRetrieval: false,
      playPauseControl: false,
      seekControl: false,
      synchronizedPlayback: false,
      drmRestricted: false,
      requiresIndividualAuth: false,
    },
    limitation: 'Live streams follow per-viewer CDN edge buffering; shared and opened in Twitch as a companion stream.',
    parseUrl(urlObj) {
      return { mediaIdentifier: urlObj.toString(), titleHint: 'Twitch Channel' };
    },
  },
];

export function findPlatformById(platformId) {
  return PLATFORM_REGISTRY.find((entry) => entry.id === platformId) || null;
}

export function identifyPlatformFromUrl(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value) {
    return { platform: null, error: 'Enter a media stream URL or supported platform link.' };
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { platform: null, error: 'That URL is not valid. Check the address and try again.' };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { platform: null, error: 'Only HTTP or HTTPS URLs are supported.' };
  }
  const host = parsed.hostname.toLowerCase();
  const matched = PLATFORM_REGISTRY.find((entry) => entry.hosts.includes(host));
  if (!matched) {
    return { platform: null, url: parsed.toString(), error: null };
  }
  const extra = matched.parseUrl(parsed);
  if (extra.error) {
    return { platform: matched, error: extra.error };
  }
  return {
    platform: matched,
    url: parsed.toString(),
    mediaIdentifier: extra.mediaIdentifier,
    titleHint: extra.titleHint,
    error: null,
  };
}

export function getPlatformCompatibilityMatrix() {
  return PLATFORM_REGISTRY.map((entry) => ({
    id: entry.id,
    name: entry.name,
    category: entry.category,
    integrationMode: entry.integrationMode,
    capabilities: { ...entry.capabilities },
    limitation: entry.limitation,
  }));
}
