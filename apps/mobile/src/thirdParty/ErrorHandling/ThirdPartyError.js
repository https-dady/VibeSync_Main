export const THIRD_PARTY_ERROR_CODES = {
  EMBED_DISABLED: 'EMBED_DISABLED',
  APP_NOT_INSTALLED: 'APP_NOT_INSTALLED',
  DRM_RESTRICTED: 'DRM_RESTRICTED',
  UNSUPPORTED_SYNC_PLATFORM: 'UNSUPPORTED_SYNC_PLATFORM',
  INVALID_MEDIA_URL: 'INVALID_MEDIA_URL',
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  CONTENT_UNAVAILABLE: 'CONTENT_UNAVAILABLE',
};

export function classifyYouTubeError(errorCode) {
  const numeric = Number(errorCode);
  if (numeric === 101 || numeric === 150) {
    return {
      code: THIRD_PARTY_ERROR_CODES.EMBED_DISABLED,
      title: 'Embedding disabled by uploader',
      message:
        'The video owner turned off embedded playback outside YouTube. Open it directly in the YouTube app instead.',
      canOpenExternal: true,
    };
  }
  if (numeric === 100) {
    return {
      code: THIRD_PARTY_ERROR_CODES.CONTENT_UNAVAILABLE,
      title: 'Video unavailable',
      message: 'This YouTube video was removed or marked private.',
      canOpenExternal: true,
    };
  }
  if (numeric === 2) {
    return {
      code: THIRD_PARTY_ERROR_CODES.INVALID_MEDIA_URL,
      title: 'Invalid YouTube video ID',
      message: 'Check that the YouTube link contains a valid 11-character video ID.',
      canOpenExternal: false,
    };
  }
  return {
    code: THIRD_PARTY_ERROR_CODES.CONTENT_UNAVAILABLE,
    title: 'YouTube playback error',
    message: `The embedded YouTube player reported error code ${errorCode}. You can retry or open it in the YouTube app.`,
    canOpenExternal: true,
  };
}
