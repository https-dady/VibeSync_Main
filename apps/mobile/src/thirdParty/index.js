export {
  INTEGRATION_MODES,
  describeIntegrationMode,
  requiresExternalLaunch,
  supportsRoomSync,
} from './PlatformCapabilities';

export {
  PLATFORM_REGISTRY,
  extractVimeoVideoId,
  extractYouTubeVideoId,
  findPlatformById,
  getPlatformCompatibilityMatrix,
  identifyPlatformFromUrl,
} from './PlatformRegistry';

export {
  discoverInstalledMediaPlayers,
  discoverSupportedApplications,
  launchThirdPartyApp,
} from './ApplicationDiscovery';

export {
  THIRD_PARTY_ERROR_CODES,
  classifyYouTubeError,
} from './ErrorHandling/ThirdPartyError';

export {
  buildSoundCloudHtml,
  buildVimeoHtml,
  buildYouTubeHtml,
} from './PlaybackAdapters/embedHtml';
