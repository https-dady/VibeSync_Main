'use strict';
const net = require('node:net');
const config = require('../config/env');
const ApiError = require('../utils/ApiError');

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || (!host.includes('.') && !net.isIP(host))) return true;
  if (net.isIP(host) === 4) {
    const [a, b] = host.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIP(host) === 6) return host === '::' || host === '::1' || /^f[cd]|^fe[89ab]/i.test(host) || host.startsWith('::ffff:');
  return false;
}

function validateUrl(value) {
  let url;
  try {
    url = new URL(String(value || '').trim());
  } catch {
    throw ApiError.badRequest('Media URL is not valid', 'INVALID_MEDIA_URL');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw ApiError.badRequest('Use an HTTP(S) URL without embedded credentials', 'INVALID_MEDIA_URL');
  }
  if (isPrivateHost(url.hostname)) {
    throw ApiError.badRequest('Use a public media host; local files belong in Nearby mode', 'PRIVATE_MEDIA_URL');
  }
  if (config.isProduction && url.protocol !== 'https:') {
    throw ApiError.badRequest('Production media URLs must use HTTPS', 'INSECURE_MEDIA_URL');
  }
  const allowed = config.MEDIA_ALLOWED_HOSTS?.split(',').map((host) => host.trim().toLowerCase()).filter(Boolean) || [];
  if (allowed.length && !allowed.includes(url.hostname.toLowerCase())) {
    throw ApiError.badRequest('This media host is not enabled by this deployment', 'MEDIA_HOST_NOT_ALLOWED');
  }
  return url;
}

const providers = [
  { id: 'direct-hls', formats: ['m3u8'], mime: ['application/vnd.apple.mpegurl', 'application/x-mpegurl'], platforms: ['android', 'ios'] },
  { id: 'direct-dash', formats: ['mpd'], mime: ['application/dash+xml'], platforms: ['android'] },
  {
    id: 'direct-audio',
    formats: ['mp3', 'm4a', 'aac', 'wav', 'flac', 'opus'],
    mime: ['audio/mpeg', 'audio/mp3', 'audio/x-mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/flac', 'audio/x-flac', 'audio/opus'],
    platforms: ['android', 'ios'],
  },
  {
    id: 'direct-video',
    formats: ['mp4', 'mov', 'm4v', '3gp'],
    mime: ['video/mp4', 'video/x-m4v', 'video/3gpp', 'video/quicktime'],
    platforms: ['android', 'ios'],
  },
  { id: 'direct-android', formats: ['webm', 'mkv', 'ogg', 'ogv'], mime: ['video/webm', 'audio/webm', 'video/x-matroska', 'audio/ogg', 'video/ogg'], platforms: ['android'] },
];

const COMPANION_PLATFORMS = [
  {
    platformId: 'youtube-music',
    platformName: 'YouTube Music',
    hosts: ['music.youtube.com'],
    authentication: 'individual-subscription',
    drmRestricted: true,
    limitation: 'YouTube Music playback requires the YouTube Music app and individual user login; synchronized playback is not available.',
  },
  {
    platformId: 'spotify',
    platformName: 'Spotify',
    hosts: ['open.spotify.com', 'spotify.link'],
    authentication: 'individual-premium-account',
    drmRestricted: true,
    limitation: 'Spotify streams are DRM-protected and restricted to official Spotify SDK/App playback; opening hands off to Spotify without room seek sync.',
  },
  {
    platformId: 'apple-music',
    platformName: 'Apple Music',
    hosts: ['music.apple.com'],
    authentication: 'individual-subscription',
    drmRestricted: true,
    limitation: 'Apple Music uses FairPlay DRM and individual user authentication; VibeSync launches Apple Music as a companion reference.',
  },
  {
    platformId: 'netflix',
    platformName: 'Netflix',
    hosts: ['netflix.com', 'www.netflix.com'],
    authentication: 'individual-subscription',
    drmRestricted: true,
    limitation: 'Netflix enforces hardware Widevine DRM and does not expose third-party playback control or position sync.',
  },
  {
    platformId: 'prime-video',
    platformName: 'Prime Video',
    hosts: ['primevideo.com', 'www.primevideo.com'],
    authentication: 'individual-subscription',
    drmRestricted: true,
    limitation: 'Prime Video enforces Widevine DRM and opens natively in the Prime Video app without external playback control.',
  },
  {
    platformId: 'disney-hotstar',
    platformName: 'Disney+ / Hotstar',
    hosts: ['disneyplus.com', 'www.disneyplus.com', 'hotstar.com', 'www.hotstar.com'],
    authentication: 'individual-subscription',
    drmRestricted: true,
    limitation: 'Disney+ and Hotstar streams are DRM-protected and cannot be controlled or position-synced by third-party apps.',
  },
  {
    platformId: 'twitch',
    platformName: 'Twitch',
    hosts: ['twitch.tv', 'www.twitch.tv', 'm.twitch.tv'],
    authentication: 'optional-user-account',
    drmRestricted: false,
    limitation: 'Live Twitch streams have independent per-viewer HLS edge latency; VibeSync opens the channel cleanly as a companion link.',
  },
];

function extractYouTubeVideoId(url) {
  const host = url.hostname.toLowerCase();
  const isYouTube = /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host);
  if (!isYouTube) return null;

  const validId = (id) => (/^[A-Za-z0-9_-]{11}$/.test(String(id || '')) ? String(id) : null);
  if (host === 'youtu.be') {
    const seg = url.pathname.split('/').filter(Boolean)[0];
    return validId(seg);
  }
  const vParam = validId(url.searchParams.get('v'));
  if (vParam) return vParam;
  const parts = url.pathname.split('/').filter(Boolean);
  if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
    return validId(parts[1]);
  }
  return null;
}

function extractVimeoVideoId(url) {
  const host = url.hostname.toLowerCase();
  if (!/^(?:www\.|player\.)?vimeo\.com$/.test(host)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const candidate = parts[0] === 'video' ? parts[1] : parts[parts.length - 1];
  return /^\d{4,14}$/.test(String(candidate || '')) ? String(candidate) : null;
}

function isSoundCloudTrackUrl(url) {
  const host = url.hostname.toLowerCase();
  if (!/^(?:www\.|m\.|on\.)?soundcloud\.com$/.test(host)) return false;
  const parts = url.pathname.split('/').filter(Boolean);
  return parts.length >= 2 || (host === 'on.soundcloud.com' && parts.length >= 1);
}

function matchCompanionPlatform(host) {
  return COMPANION_PLATFORMS.find((entry) => entry.hosts.includes(host)) || null;
}

function resolveMediaSource(input) {
  const url = validateUrl(input.url);
  const host = url.hostname.toLowerCase();
  const scheme = input.drmScheme || '';

  // 1. Registered external companion platforms (honest non-synced handoff)
  const companion = matchCompanionPlatform(host);
  if (companion) {
    return {
      url: url.toString(),
      provider: 'external-companion',
      mimeType: 'application/x-vibesync-companion',
      playbackCapabilities: {
        providerId: 'external-companion',
        platformId: companion.platformId,
        platformName: companion.platformName,
        integrationMode: 'external-handoff',
        supportedPlatforms: ['android', 'ios'],
        authentication: companion.authentication,
        drmRequired: companion.drmRestricted,
        drmRestricted: companion.drmRestricted,
        synchronizedPlayback: false,
        seeking: false,
        playPauseControl: false,
        stateRetrieval: false,
        metadataSource: 'user-supplied',
        urlResolution: 'deep-link',
        deepLinkUrl: url.toString(),
        limitations: [companion.limitation],
      },
    };
  }

  // 2. Official YouTube IFrame API embed (requires concrete video ID)
  if (/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) {
    const videoId = extractYouTubeVideoId(url);
    if (!videoId) {
      throw ApiError.badRequest(
        'Enter a specific YouTube watch, youtu.be, Shorts, or Live link containing a video ID',
        'INVALID_MEDIA_CONTENT',
      );
    }
    return {
      url: url.toString(),
      provider: 'youtube-embed',
      mimeType: 'text/html',
      playbackCapabilities: {
        providerId: 'youtube-embed',
        platformId: 'youtube',
        platformName: 'YouTube',
        integrationMode: 'official-embed-sync',
        mediaIdentifier: videoId,
        supportedPlatforms: ['android', 'ios'],
        authentication: 'optional-user-account',
        drmRequired: false,
        drmRestricted: false,
        synchronizedPlayback: true,
        seeking: true,
        playPauseControl: true,
        stateRetrieval: true,
        metadataSource: 'url-identifier',
        urlResolution: 'official-iframe-api',
        limitations: [
          'Uploaders or rightsholders may disable external embedding (error 101/150); VibeSync opens the YouTube app if blocked.',
        ],
      },
    };
  }

  // 3. Official Vimeo Player SDK embed
  if (/^(?:www\.|player\.)?vimeo\.com$/.test(host)) {
    const vimeoId = extractVimeoVideoId(url);
    if (!vimeoId) {
      throw ApiError.badRequest('Enter a specific Vimeo video link with a numeric video ID', 'INVALID_MEDIA_CONTENT');
    }
    return {
      url: url.toString(),
      provider: 'vimeo-embed',
      mimeType: 'text/html',
      playbackCapabilities: {
        providerId: 'vimeo-embed',
        platformId: 'vimeo',
        platformName: 'Vimeo',
        integrationMode: 'official-embed-sync',
        mediaIdentifier: vimeoId,
        supportedPlatforms: ['android', 'ios'],
        authentication: 'public-or-provider-signed-url',
        drmRequired: false,
        drmRestricted: false,
        synchronizedPlayback: true,
        seeking: true,
        playPauseControl: true,
        stateRetrieval: true,
        metadataSource: 'url-identifier',
        urlResolution: 'official-iframe-api',
        limitations: ['Private Vimeo videos restricted by domain require owner whitelist permission.'],
      },
    };
  }

  // 4. SoundCloud Official Widget Embed
  if (/^(?:www\.|m\.|on\.)?soundcloud\.com$/.test(host)) {
    if (!isSoundCloudTrackUrl(url)) {
      throw ApiError.badRequest('Enter a specific SoundCloud track or playlist link', 'INVALID_MEDIA_CONTENT');
    }
    return {
      url: url.toString(),
      provider: 'soundcloud-embed',
      mimeType: 'text/html',
      playbackCapabilities: {
        providerId: 'soundcloud-embed',
        platformId: 'soundcloud',
        platformName: 'SoundCloud',
        integrationMode: 'official-embed-sync',
        mediaIdentifier: url.toString(),
        supportedPlatforms: ['android', 'ios'],
        authentication: 'optional-user-account',
        drmRequired: false,
        drmRestricted: false,
        synchronizedPlayback: true,
        seeking: true,
        playPauseControl: true,
        stateRetrieval: true,
        metadataSource: 'url-identifier',
        urlResolution: 'official-widget-api',
        limitations: ['SoundCloud Go+ licensed tracks may play as 30-second previews without a subscriber login.'],
      },
    };
  }

  // 5. Direct authorized media stream URLs (.mp4, .m3u8, .mpd, .mp3, etc.)
  const extension = url.pathname.split('.').pop().toLowerCase();
  const mime = String(input.mimeType || '').toLowerCase().split(';')[0].trim();
  const directProvider =
    providers.find((item) => item.formats.includes(extension)) ||
    providers.find((item) => item.mime.includes(mime));

  if (directProvider) {
    let platforms = [...directProvider.platforms];
    if (scheme === 'widevine') platforms = platforms.filter((item) => item === 'android');
    if (scheme === 'fairplay') platforms = platforms.filter((item) => item === 'ios');
    if ((scheme && !['widevine', 'fairplay'].includes(scheme)) || !platforms.length) {
      throw ApiError.badRequest('This DRM and stream combination is not supported by the selected native players', 'UNSUPPORTED_DRM');
    }

    return {
      url: url.toString(),
      provider: directProvider.id,
      mimeType: mime || directProvider.mime[0],
      playbackCapabilities: {
        providerId: directProvider.id,
        platformId: directProvider.id,
        integrationMode: 'direct-stream',
        supportedPlatforms: platforms,
        authentication: 'public-or-provider-signed-url',
        drmRequired: Boolean(scheme),
        drmRestricted: Boolean(scheme),
        synchronizedPlayback: true,
        seeking: true,
        playPauseControl: true,
        stateRetrieval: true,
        metadataSource: 'user-supplied',
        urlResolution: 'direct',
        limitations: [],
      },
    };
  }

  throw ApiError.badRequest(
    'Unsupported media URL. Use a direct stream (.mp4, .m3u8, .mpd, .mp3) or a supported third-party integration (YouTube, Vimeo, SoundCloud, Spotify, Apple Music, Netflix, Prime Video, Disney+, Twitch).',
    'UNSUPPORTED_MEDIA_SOURCE',
  );
}

module.exports = {
  providers,
  COMPANION_PLATFORMS,
  validateUrl,
  resolveMediaSource,
  extractYouTubeVideoId,
  extractVimeoVideoId,
  isPrivateHost,
};