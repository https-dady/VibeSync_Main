export const INTEGRATION_MODES = {
  DIRECT_STREAM: 'direct-stream',
  OFFICIAL_EMBED_SYNC: 'official-embed-sync',
  EXTERNAL_HANDOFF: 'external-handoff',
};

export function supportsRoomSync(capabilities) {
  return Boolean(capabilities?.synchronizedPlayback);
}

export function requiresExternalLaunch(capabilities) {
  return capabilities?.integrationMode === INTEGRATION_MODES.EXTERNAL_HANDOFF;
}

export function describeIntegrationMode(modeOrCaps) {
  const mode = typeof modeOrCaps === 'string' ? modeOrCaps : modeOrCaps?.integrationMode;
  switch (mode) {
    case INTEGRATION_MODES.DIRECT_STREAM:
      return {
        label: 'Direct Stream · Synced',
        shortLabel: 'Synced Stream',
        tone: 'green',
        description: 'Native ExoPlayer / AVPlayer synchronized playback across host and all guests.',
      };
    case INTEGRATION_MODES.OFFICIAL_EMBED_SYNC:
      return {
        label: 'Official Embed · Synced',
        shortLabel: 'Embed Sync',
        tone: 'yellow',
        description: 'Uses the provider official player API for synchronized play, pause, and seek where permitted.',
      };
    case INTEGRATION_MODES.EXTERNAL_HANDOFF:
    default:
      return {
        label: 'External App · Companion Only',
        shortLabel: 'App Handoff',
        tone: 'orange',
        description: 'Shares link and metadata with the room and opens the native app cleanly. Position sync is disabled due to DRM/platform sandboxing.',
      };
  }
}
