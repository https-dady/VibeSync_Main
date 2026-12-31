import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import Video from 'react-native-video';
import { WebView } from 'react-native-webview';
import { mediaApi } from '../api/endpoints';
import { absoluteMediaUrl } from '../api/client';
import { getValidAccessToken } from '../api/session';
import { subscribeAuthEvents } from '../services/authEvents';
import { colors, radius } from '../theme';
import AppText from '../components/AppText';
import Icon, { Waveform } from '../components/Icon';
import { decideCorrection, expectedPosition } from '../sync/PlaybackSync';
import { HOST_HEARTBEAT_INTERVAL_MS } from '../config';
import { formatDuration } from '../utils/format';
import { logDiag } from '../utils/diagnostics';
import {
  buildSoundCloudHtml,
  buildVimeoHtml,
  buildYouTubeHtml,
  classifyYouTubeError,
  extractVimeoVideoId,
  extractYouTubeVideoId,
  findPlatformById,
  launchThirdPartyApp,
} from '../thirdParty';

const DRM_SCHEMES = new Set(['widevine', 'fairplay']);
const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const RESIZE_MODES = [
  { key: 'contain', label: 'FIT' },
  { key: 'cover', label: 'FILL' },
  { key: 'stretch', label: 'STRETCH' },
];

const ANDROID_BUFFER_CONFIG = {
  minBufferMs: 8000,
  maxBufferMs: 30000,
  bufferForPlaybackMs: 1500,
  bufferForPlaybackAfterRebufferMs: 2500,
  maxHeapAllocationPercent: 0.2,
};

const IOS_VIDEO_CONFIG = {
  preferredForwardBufferDuration: 6,
};

const VideoControlsOverlay = React.memo(
  forwardRef(function VideoControlsOverlay(
    {
      title,
      fullscreen,
      isHost,
      paused,
      loaded,
      buffering,
      synchronizing,
      connectionState,
      playbackStatus,
      rate,
      volume,
      muted,
      resizeMode,
      initialDurationMs,
      onTogglePlayPause,
      onSkip,
      onSeekCommit,
      onSelectRate,
      onCycleResizeMode,
      onToggleMute,
      onChangeVolume,
      onToggleFullscreen,
      onGuestBlocked,
      onResetHideTimer,
      onBackgroundTap,
    },
    ref,
  ) {
    const [posMs, setPosMs] = useState(0);
    const [durMs, setDurMs] = useState(initialDurationMs || 0);
    const [scrubbing, setScrubbing] = useState(false);
    const [scrubMs, setScrubMs] = useState(0);
    const [showSpeeds, setShowSpeeds] = useState(false);
    const [showVolume, setShowVolume] = useState(false);
    const scrubbingRef = useRef(false);

    useEffect(() => {
      if (initialDurationMs > 0 && durMs <= 0) {
        setDurMs(initialDurationMs);
      }
    }, [durMs, initialDurationMs]);

    useImperativeHandle(
      ref,
      () => ({
        setProgress(nextPosMs, nextDurMs) {
          if (!scrubbingRef.current && Number.isFinite(nextPosMs)) {
            setPosMs(Math.max(0, nextPosMs));
          }
          if (Number.isFinite(nextDurMs) && nextDurMs > 0) {
            setDurMs(nextDurMs);
          }
        },
        reset() {
          scrubbingRef.current = false;
          setScrubbing(false);
          setPosMs(0);
          setDurMs(0);
          setShowSpeeds(false);
          setShowVolume(false);
        },
      }),
      [],
    );

    const maxDuration = Math.max(durMs || initialDurationMs || 0, 1);
    const displayMs = scrubbing ? scrubMs : Math.min(posMs, maxDuration);
    const currentResizeMeta =
      RESIZE_MODES.find((item) => item.key === resizeMode) || RESIZE_MODES[0];

    const statusBadge = !loaded
      ? 'LOADING'
      : buffering
        ? 'BUFFERING'
        : connectionState !== 'connected'
          ? 'RECONNECTING'
          : synchronizing
            ? 'SYNCING'
            : paused
              ? playbackStatus === 'ended'
                ? 'ENDED'
                : 'PAUSED'
              : 'LIVE';

    return (
      <Pressable
        onPress={onBackgroundTap}
        style={[styles.overlayBackdrop, fullscreen && styles.overlayBackdropFullscreen]}
      >
        {/* Top Bar */}
        <View style={[styles.overlayTop, fullscreen && styles.overlayTopFullscreen]}>
          <View style={styles.overlayTopLeft}>
            {fullscreen ? (
              <Pressable
                onPress={() => onToggleFullscreen?.(false)}
                accessibilityRole="button"
                accessibilityLabel="Exit fullscreen"
                hitSlop={10}
                style={({ pressed }) => [
                  styles.overlayIconBtn,
                  pressed && styles.pressedBtn,
                ]}
              >
                <Icon name="arrowLeft" size={18} color={colors.offWhite} />
              </Pressable>
            ) : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              {fullscreen && title ? (
                <AppText variant="label" weight="800" numberOfLines={1}>
                  {title}
                </AppText>
              ) : null}
              <View style={styles.overlayStatusRow}>
                <View style={styles.statusChip}>
                  <View
                    style={[
                      styles.statusDot,
                      paused || buffering || !loaded ? styles.statusDotIdle : null,
                    ]}
                  />
                  <AppText variant="micro" color={colors.offWhite}>
                    {statusBadge}
                  </AppText>
                </View>
                {!isHost ? (
                  <View style={styles.hostSyncTag}>
                    <Icon name="lock" size={10} color={colors.yellow} />
                    <AppText variant="micro" color={colors.yellow}>
                      HOST SYNC
                    </AppText>
                  </View>
                ) : null}
              </View>
            </View>
          </View>

          <View style={styles.overlayTopRight}>
            <Pressable
              onPress={() => {
                onResetHideTimer?.();
                onCycleResizeMode?.();
              }}
              accessibilityRole="button"
              accessibilityLabel={`Aspect ratio ${currentResizeMeta.label}`}
              hitSlop={6}
              style={({ pressed }) => [
                styles.overlayPillBtn,
                pressed && styles.pressedBtn,
              ]}
            >
              <AppText variant="micro" color={colors.offWhite}>
                {currentResizeMeta.label}
              </AppText>
            </Pressable>

            <Pressable
              onPress={() => {
                onResetHideTimer?.();
                setShowVolume(false);
                if (!isHost) {
                  onGuestBlocked?.('Only the host controls playback speed');
                  return;
                }
                setShowSpeeds((prev) => !prev);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Playback speed ${rate}x`}
              hitSlop={6}
              style={({ pressed }) => [
                styles.overlayPillBtn,
                showSpeeds && styles.overlayPillBtnActive,
                pressed && styles.pressedBtn,
              ]}
            >
              <AppText
                variant="micro"
                color={showSpeeds ? colors.black : colors.offWhite}
              >
                {rate}×
              </AppText>
            </Pressable>

            <Pressable
              onPress={() => {
                onResetHideTimer?.();
                setShowSpeeds(false);
                onToggleMute?.();
              }}
              onLongPress={() => {
                onResetHideTimer?.();
                setShowSpeeds(false);
                setShowVolume((prev) => !prev);
              }}
              accessibilityRole="button"
              accessibilityLabel={muted ? 'Unmute audio' : 'Mute audio'}
              hitSlop={6}
              style={({ pressed }) => [
                styles.overlayIconBtn,
                pressed && styles.pressedBtn,
              ]}
            >
              <Icon
                name={muted || volume <= 0 ? 'volumeOff' : 'volume'}
                size={16}
                color={muted || volume <= 0 ? colors.orange : colors.offWhite}
              />
            </Pressable>

            <Pressable
              onPress={() => {
                onResetHideTimer?.();
                setShowSpeeds(false);
                setShowVolume((prev) => !prev);
              }}
              accessibilityRole="button"
              accessibilityLabel="Adjust volume"
              hitSlop={6}
              style={({ pressed }) => [
                styles.overlayPillBtn,
                showVolume && styles.overlayPillBtnActive,
                pressed && styles.pressedBtn,
              ]}
            >
              <AppText
                variant="micro"
                color={showVolume ? colors.black : colors.textMuted}
              >
                {muted ? '0%' : `${Math.round(volume * 100)}%`}
              </AppText>
            </Pressable>
          </View>
        </View>

        {/* Optional Popovers (Speed / Volume) */}
        {showSpeeds ? (
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={styles.inlinePopover}
          >
            {SPEED_OPTIONS.map((opt) => {
              const active = Math.abs(rate - opt) < 0.01;
              return (
                <Pressable
                  key={opt}
                  accessibilityRole="button"
                  accessibilityLabel={`Speed ${opt}x`}
                  onPress={() => {
                    onResetHideTimer?.();
                    onSelectRate?.(opt);
                    setShowSpeeds(false);
                  }}
                  style={[styles.popoverChip, active && styles.popoverChipActive]}
                >
                  <AppText
                    variant="micro"
                    color={active ? colors.black : colors.offWhite}
                  >
                    {opt}×
                  </AppText>
                </Pressable>
              );
            })}
          </Pressable>
        ) : null}

        {showVolume ? (
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={styles.inlineVolumePopover}
          >
            <Icon
              name={muted || volume <= 0 ? 'volumeOff' : 'volume'}
              size={15}
              color={colors.offWhite}
            />
            <Slider
              style={styles.volumeSlider}
              minimumValue={0}
              maximumValue={1}
              step={0.05}
              value={muted ? 0 : volume}
              minimumTrackTintColor={colors.orange}
              maximumTrackTintColor={colors.borderStrong}
              thumbTintColor={colors.yellow}
              onValueChange={(val) => {
                onResetHideTimer?.();
                onChangeVolume?.(val);
              }}
              accessibilityLabel="Volume level"
            />
            <AppText variant="micro" color={colors.offWhite} style={{ width: 34, textAlign: 'right' }}>
              {muted ? '0%' : `${Math.round(volume * 100)}%`}
            </AppText>
          </Pressable>
        ) : null}

        {/* Center Transport Controls */}
        <View style={styles.overlayCenter}>
          <Pressable
            onPress={() => {
              onResetHideTimer?.();
              onSkip?.(-10000);
            }}
            accessibilityRole="button"
            accessibilityLabel="Seek back 10 seconds"
            hitSlop={10}
            style={({ pressed }) => [
              styles.centerSmallBtn,
              !isHost && styles.centerBtnLocked,
              pressed && styles.pressedBtn,
            ]}
          >
            <Icon name="skipBack" size={18} color={colors.offWhite} />
            <AppText variant="micro" color={colors.textMuted} style={styles.skipBadge}>
              10
            </AppText>
          </Pressable>

          <Pressable
            onPress={() => {
              onResetHideTimer?.();
              onTogglePlayPause?.();
            }}
            accessibilityRole="button"
            accessibilityLabel={paused ? 'Play video' : 'Pause video'}
            hitSlop={8}
            style={({ pressed }) => [
              styles.centerPlayBtn,
              !isHost && styles.centerBtnLocked,
              pressed && { transform: [{ scale: 0.94 }] },
            ]}
          >
            {buffering || !loaded ? (
              <ActivityIndicator color={colors.black} size="small" />
            ) : (
              <Icon
                name={paused ? 'play' : 'pause'}
                size={24}
                color={colors.black}
              />
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              onResetHideTimer?.();
              onSkip?.(10000);
            }}
            accessibilityRole="button"
            accessibilityLabel="Seek forward 10 seconds"
            hitSlop={10}
            style={({ pressed }) => [
              styles.centerSmallBtn,
              !isHost && styles.centerBtnLocked,
              pressed && styles.pressedBtn,
            ]}
          >
            <Icon name="skipForward" size={18} color={colors.offWhite} />
            <AppText variant="micro" color={colors.textMuted} style={styles.skipBadge}>
              10
            </AppText>
          </Pressable>
        </View>

        {/* Bottom Scrubber & Time + Fullscreen */}
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[styles.overlayBottom, fullscreen && styles.overlayBottomFullscreen]}
        >
          <View style={styles.scrubRow}>
            <AppText variant="micro" color={colors.offWhite} style={styles.timeText}>
              {formatDuration(displayMs)}
            </AppText>
            <Slider
              style={styles.overlaySlider}
              minimumValue={0}
              maximumValue={maxDuration}
              value={displayMs}
              disabled={!isHost}
              minimumTrackTintColor={colors.orange}
              maximumTrackTintColor="rgba(241,243,245,0.28)"
              thumbTintColor={isHost ? colors.yellow : colors.textFaint}
              onSlidingStart={() => {
                if (!isHost) return;
                onResetHideTimer?.();
                scrubbingRef.current = true;
                setScrubbing(true);
                setScrubMs(posMs);
              }}
              onValueChange={(val) => {
                if (!isHost) return;
                setScrubMs(val);
              }}
              onSlidingComplete={(val) => {
                scrubbingRef.current = false;
                setScrubbing(false);
                if (!isHost) {
                  onGuestBlocked?.('Only the host can seek');
                  return;
                }
                const target = Math.round(val);
                setPosMs(target);
                onResetHideTimer?.();
                onSeekCommit?.(target);
              }}
              accessibilityLabel="Video progress scrubber"
            />
            <AppText variant="micro" color={colors.textMuted} style={styles.timeText}>
              {formatDuration(durMs || initialDurationMs)}
            </AppText>
            <Pressable
              onPress={() => {
                onResetHideTimer?.();
                onToggleFullscreen?.(!fullscreen);
              }}
              accessibilityRole="button"
              accessibilityLabel={fullscreen ? 'Exit fullscreen' : 'Play video fullscreen'}
              hitSlop={10}
              style={({ pressed }) => [
                styles.fullscreenToggleBtn,
                pressed && styles.pressedBtn,
              ]}
            >
              <Icon
                name={fullscreen ? 'minimize' : 'maximize'}
                size={17}
                color={colors.offWhite}
              />
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    );
  }),
);

const SyncedMediaPlayer = forwardRef(function SyncedMediaPlayer(
  {
    playback,
    media,
    isHost,
    serverNow,
    onCommand,
    reportPosition,
    style,
    onPosition,
    onDuration,
    fullscreen = false,
    onToggleFullscreen,
    onGuestControlBlocked,
    reduceMotion = false,
    connectionState = 'connected',
  },
  ref,
) {
  const videoRef = useRef(null);
  const webViewRef = useRef(null);
  const overlayRef = useRef(null);

  const mediaId = media?.id || null;
  const mediaSource = media?.source || null;
  const rawUrl =
    mediaSource === 'upload' ? absoluteMediaUrl(media?.streamUrl) : media?.url;
  const mediaMimeType = media?.mimeType || '';
  const mediaProvider = media?.provider || '';
  const mediaDurationMs = Number(media?.durationMs) || 0;
  const mediaDrmScheme = String(media?.drmScheme || '').toLowerCase();
  const mediaDrmLicenseUrl = media?.drmLicenseUrl || '';
  const mediaDrmCertUrl = media?.drmCertificateUrl || '';
  const mediaDrmContentId = media?.drmContentId || '';
  const caps = media?.playbackCapabilities;

  const [authState, setAuthState] = useState({ mediaId: null, authHeader: '' });
  const [paused, setPaused] = useState(true);
  const [rate, setRate] = useState(1);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState(null);
  const [errorDetail, setErrorDetail] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);
  const [synchronizing, setSynchronizing] = useState(false);
  const [launchingExternal, setLaunchingExternal] = useState(false);

  // Local visual/device-only player controls (never synced room-wide)
  const [controlsVisible, setControlsVisible] = useState(true);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [resizeMode, setResizeMode] = useState('contain');

  const positionRef = useRef(0);
  const durationRef = useRef(mediaDurationMs / 1000);
  const playbackRef = useRef(playback);
  const mediaRef = useRef(media);
  const pausedRef = useRef(paused);
  const volumeRef = useRef(volume);
  const pulse = useRef(new Animated.Value(0.4)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  const serverNowRef = useRef(serverNow);
  const onPositionRef = useRef(onPosition);
  const onDurationRef = useRef(onDuration);
  const onCommandRef = useRef(onCommand);
  const reportPositionRef = useRef(reportPosition);
  const onGuestBlockedRef = useRef(onGuestControlBlocked);

  serverNowRef.current = serverNow;
  onPositionRef.current = onPosition;
  onDurationRef.current = onDuration;
  onCommandRef.current = onCommand;
  reportPositionRef.current = reportPosition;
  onGuestBlockedRef.current = onGuestControlBlocked;
  playbackRef.current = playback;
  mediaRef.current = media;
  pausedRef.current = paused;
  volumeRef.current = volume;

  const refreshingStreamRef = useRef(false);
  const streamRetryRef = useRef(false);
  const mountedRef = useRef(true);
  const loadedRef = useRef(false);
  const bufferingRef = useRef(false);
  const lastDriftSeekRef = useRef(0);
  const retriesRef = useRef(0);
  const retryTimerRef = useRef(null);
  const hideControlsTimerRef = useRef(null);
  const scheduledStartRef = useRef({ targetAt: 0, timer: null });
  const prevSyncStateRef = useRef({
    mediaId: null,
    status: null,
    sequence: null,
    positionMs: 0,
    updatedAt: null,
    rate: 1,
    durationMs: 0,
  });

  const clearScheduledStart = useCallback(() => {
    if (scheduledStartRef.current.timer) {
      clearTimeout(scheduledStartRef.current.timer);
    }
    scheduledStartRef.current = { targetAt: 0, timer: null };
  }, []);

  const youtubeVideoId = useMemo(() => {
    if (!mediaId || mediaSource === 'upload') return null;
    if (
      caps?.mediaIdentifier &&
      (mediaProvider === 'youtube-embed' || caps?.platformId === 'youtube')
    ) {
      return caps.mediaIdentifier;
    }
    return extractYouTubeVideoId(rawUrl);
  }, [caps?.mediaIdentifier, caps?.platformId, mediaId, mediaProvider, mediaSource, rawUrl]);

  const vimeoVideoId = useMemo(() => {
    if (!mediaId || mediaProvider !== 'vimeo-embed') return null;
    return caps?.mediaIdentifier || extractVimeoVideoId(rawUrl);
  }, [caps?.mediaIdentifier, mediaId, mediaProvider, rawUrl]);

  const isCompanion =
    Boolean(mediaId) &&
    (mediaProvider === 'external-companion' || caps?.integrationMode === 'external-handoff');

  const isYouTube = Boolean(
    mediaId &&
      !isCompanion &&
      (mediaProvider === 'youtube-embed' || (!mediaProvider && youtubeVideoId)) &&
      youtubeVideoId,
  );
  const isVimeo = Boolean(
    mediaId && !isCompanion && mediaProvider === 'vimeo-embed' && vimeoVideoId,
  );
  const isSoundCloud = Boolean(
    mediaId && !isCompanion && mediaProvider === 'soundcloud-embed' && rawUrl,
  );
  const isLegacyWebEmbed = Boolean(
    mediaId && !isCompanion && mediaProvider === 'web-embed' && rawUrl,
  );
  const isEmbedPlayer = isYouTube || isVimeo || isSoundCloud || isLegacyWebEmbed;
  const isNativePlayer = Boolean(mediaId) && !isCompanion && !isEmbedPlayer;
  const isVideo = media?.type === 'video';

  const supportedPlatforms = caps?.supportedPlatforms;
  const unsupportedPlatform = Boolean(
    isNativePlayer &&
      Array.isArray(supportedPlatforms) &&
      !supportedPlatforms.includes(Platform.OS),
  );

  const updateProgressDisplay = useCallback(
    (seconds, nextDuration = durationRef.current) => {
      const ratio = nextDuration > 0 ? Math.min(1, Math.max(0, seconds / nextDuration)) : 0;
      progressAnim.setValue(ratio);
      overlayRef.current?.setProgress(
        Math.round(seconds * 1000),
        Math.round((nextDuration || 0) * 1000),
      );
    },
    [progressAnim],
  );

  const resetHideTimer = useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    if (!pausedRef.current && loadedRef.current && !bufferingRef.current && isVideo) {
      hideControlsTimerRef.current = setTimeout(() => {
        if (mountedRef.current && !pausedRef.current && !bufferingRef.current) {
          setControlsVisible(false);
        }
      }, 3500);
    }
  }, [isVideo]);

  useEffect(() => {
    if (paused || !loaded || buffering) {
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
        hideControlsTimerRef.current = null;
      }
      if (!loaded || paused) {
        setControlsVisible(true);
      }
    } else if (controlsVisible && isVideo) {
      resetHideTimer();
    }
  }, [buffering, controlsVisible, isVideo, loaded, paused, resetHideTimer]);

  const sendWebCommand = useCallback((cmd, val = '') => {
    if (!webViewRef.current) return;
    const arg = typeof val === 'number' ? val : JSON.stringify(val);
    webViewRef.current.injectJavaScript(
      `window.__vibesyncCmd && window.__vibesyncCmd(${JSON.stringify(cmd)}, ${arg}); true;`,
    );
  }, []);

  const authHeaderForUpload =
    mediaSource === 'upload' && authState.mediaId === mediaId
      ? authState.authHeader
      : '';
  const uploadAuthReady = mediaSource !== 'upload' || Boolean(authHeaderForUpload);

  const source = useMemo(() => {
    if (!mediaId || !isNativePlayer || unsupportedPlatform || !rawUrl || !uploadAuthReady) {
      return null;
    }

    const drm =
      DRM_SCHEMES.has(mediaDrmScheme) && mediaDrmLicenseUrl
        ? {
            type: mediaDrmScheme,
            licenseServer: mediaDrmLicenseUrl,
            ...(mediaDrmScheme === 'fairplay'
              ? {
                  certificateUrl: mediaDrmCertUrl,
                  contentId: mediaDrmContentId,
                }
              : {}),
          }
        : undefined;

    return {
      uri: rawUrl,
      headers:
        mediaSource === 'upload'
          ? { Authorization: authHeaderForUpload }
          : undefined,
      ...(mediaMimeType === 'application/vnd.apple.mpegurl' ||
      /\.m3u8(?:\?|$)/i.test(rawUrl)
        ? { type: 'm3u8' }
        : mediaMimeType === 'application/dash+xml' ||
            /\.mpd(?:\?|$)/i.test(rawUrl)
          ? { type: 'mpd' }
          : {}),
      ...(drm ? { drm } : {}),
    };
  }, [
    authHeaderForUpload,
    isNativePlayer,
    mediaDrmCertUrl,
    mediaDrmContentId,
    mediaDrmLicenseUrl,
    mediaDrmScheme,
    mediaId,
    mediaMimeType,
    mediaSource,
    rawUrl,
    unsupportedPlatform,
    uploadAuthReady,
  ]);

  const loadMediaHeaders = useCallback(async (targetMediaId, forceRefresh = false) => {
    try {
      const token = await getValidAccessToken({ forceRefresh });
      if (!mountedRef.current) return null;
      const headerValue = token ? `Bearer ${token}` : '';
      setAuthState({ mediaId: targetMediaId, authHeader: headerValue });
      setError(null);
      setErrorDetail(null);
      return token;
    } catch (refreshError) {
      if (mountedRef.current) {
        setError(refreshError?.message || 'Unable to refresh media authorization.');
      }
      throw refreshError;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
      clearScheduledStart();
    };
  }, [clearScheduledStart]);

  useEffect(() => {
    let active = true;
    streamRetryRef.current = false;
    refreshingStreamRef.current = false;
    retriesRef.current = 0;
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);

    if (mediaSource === 'upload' && mediaId) {
      mediaApi
        .authHeaders()
        .then((nextHeaders) => {
          if (active) {
            setAuthState({
              mediaId,
              authHeader: nextHeaders?.Authorization || '',
            });
            setError(null);
            setErrorDetail(null);
          }
        })
        .catch(() => {
          if (active) setAuthState({ mediaId, authHeader: '' });
        });
    } else {
      setAuthState({ mediaId, authHeader: '' });
    }

    return () => {
      active = false;
    };
  }, [mediaId, mediaSource]);

  useEffect(() => {
    const unsubscribe = subscribeAuthEvents((event) => {
      if (event.type !== 'session:refreshed' && event.type !== 'session:updated') {
        return;
      }
      if (mediaRef.current?.source !== 'upload') return;
      loadMediaHeaders(mediaRef.current.id, false).catch(() => {});
    });

    return unsubscribe;
  }, [loadMediaHeaders]);

  useEffect(() => {
    logDiag('player', 'mediaReset', { mediaId, isCompanion });
    clearScheduledStart();
    setLoaded(isCompanion);
    loadedRef.current = isCompanion;
    bufferingRef.current = false;
    setBuffering(false);
    setPaused(true);
    setSynchronizing(false);
    setControlsVisible(true);
    lastDriftSeekRef.current = 0;
    prevSyncStateRef.current = {
      mediaId: null,
      status: null,
      sequence: null,
      positionMs: 0,
      updatedAt: null,
      rate: 1,
      durationMs: 0,
    };
    setError(
      unsupportedPlatform
        ? 'This source is not supported on this platform. Ask the host to choose a compatible MP4, audio or HLS source.'
        : null,
    );
    setErrorDetail(null);
    positionRef.current = 0;
    const nextDur = mediaDurationMs / 1000;
    durationRef.current = nextDur;
    overlayRef.current?.reset();
    updateProgressDisplay(0, nextDur);
  }, [clearScheduledStart, isCompanion, mediaDurationMs, mediaId, unsupportedPlatform, updateProgressDisplay]);

  useEffect(() => {
    if (paused) {
      pulse.stopAnimation();
      return undefined;
    }

    if (reduceMotion) {
      pulse.setValue(0.7);
      return undefined;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );

    loop.start();
    return () => loop.stop();
  }, [paused, pulse, reduceMotion]);

  const seekTo = useCallback(
    (positionMs, toleranceMs = 180, { authoritative = false } = {}) => {
      if (!loadedRef.current || !Number.isFinite(positionMs) || isCompanion) return;

      const seconds = Math.max(0, positionMs / 1000);
      if (Math.abs(positionRef.current - seconds) * 1000 < toleranceMs) {
        return;
      }

      if (isNativePlayer) {
        if (!videoRef.current) return;
        videoRef.current.seek(seconds);
      } else if (isEmbedPlayer) {
        sendWebCommand('seek', seconds);
      }

      if (!authoritative) {
        lastDriftSeekRef.current = Date.now();
      }
      positionRef.current = seconds;
      updateProgressDisplay(seconds);
      onPositionRef.current?.(seconds);
    },
    [isCompanion, isEmbedPlayer, isNativePlayer, sendWebCommand, updateProgressDisplay],
  );

  useImperativeHandle(
    ref,
    () => ({
      seekTo: (posMs, tolMs) => seekTo(posMs, tolMs, { authoritative: true }),
      getPositionMs: () => Math.round(positionRef.current * 1000),
      enterFullscreen: () => onToggleFullscreen?.(true),
      exitFullscreen: () => onToggleFullscreen?.(false),
    }),
    [onToggleFullscreen, seekTo],
  );

  // Sync play/pause/rate state to official embed players
  useEffect(() => {
    if (!isEmbedPlayer || !loaded) return;
    sendWebCommand(paused ? 'pause' : 'play');
  }, [isEmbedPlayer, loaded, paused, sendWebCommand]);

  useEffect(() => {
    if (!isEmbedPlayer || !loaded) return;
    sendWebCommand('rate', rate);
  }, [isEmbedPlayer, loaded, rate, sendWebCommand]);

  const applyExpectedPosition = useCallback(
    (force = false) => {
      if (!loadedRef.current || bufferingRef.current || isCompanion) return;
      const currentPlayback = playbackRef.current;

      const effectiveDurationMs =
        currentPlayback?.durationMs ||
        mediaRef.current?.durationMs ||
        durationRef.current * 1000;

      const nowMs = serverNowRef.current ? serverNowRef.current() : Date.now();
      const targetMs = expectedPosition(
        currentPlayback,
        nowMs,
        effectiveDurationMs,
      );

      const currentMs = positionRef.current * 1000;

      const correction = decideCorrection({
        currentPositionMs: currentMs,
        targetPositionMs: targetMs,
        playing: currentPlayback?.status === 'playing',
        rate: currentPlayback?.rate || 1,
      });

      if (force) {
        if (Math.abs(currentMs - targetMs) >= 300) {
          seekTo(targetMs, 180, { authoritative: true });
        }
        setRate(currentPlayback?.rate || 1);
        setSynchronizing(false);
        return;
      }

      if (correction.type === 'seek') {
        if (Date.now() - lastDriftSeekRef.current < 2500) return;
        logDiag('sync', 'driftHardSeek', {
          driftMs: Math.round(correction.driftMs),
          targetMs: Math.round(targetMs),
        });
        seekTo(targetMs, 220);
        setRate(currentPlayback?.rate || 1);
        setSynchronizing(true);
        return;
      }

      if (
        correction.type === 'rate' &&
        currentPlayback?.status === 'playing' &&
        !isHost
      ) {
        setRate(correction.rate);
        setSynchronizing(true);
        return;
      }

      setSynchronizing(false);
      setRate(currentPlayback?.rate || 1);
    },
    [isCompanion, isHost, seekTo],
  );

  const pbMediaId = playback?.mediaId || null;
  const pbStatus = playback?.status || 'idle';
  const pbPositionMs = Number(playback?.positionMs) || 0;
  const pbComputedMs = playback?.computedPositionMs;
  const pbDurationMs = Number(playback?.durationMs) || 0;
  const pbRate = Number(playback?.rate) || 1;
  const pbUpdatedAt = playback?.updatedAt || null;
  const pbStartAt = Number(playback?.startAtServerMs) || 0;
  const pbSequence = playback?.sequence ?? null;

  useEffect(() => {
    if (!pbMediaId || !mediaId || !loaded || isCompanion) {
      clearScheduledStart();
      setPaused(true);
      return;
    }

    if (String(pbMediaId) !== String(mediaId)) return;

    const nowMs = serverNowRef.current ? serverNowRef.current() : Date.now();
    const prev = prevSyncStateRef.current;
    const isInitialOrTransition =
      prev.mediaId !== pbMediaId || prev.status !== pbStatus;

    let anchorJumpMs = 0;
    if (!isInitialOrTransition && prev.status === 'playing' && pbStatus === 'playing') {
      const prevPredMs = expectedPosition(
        prev,
        nowMs,
        prev.durationMs || durationRef.current * 1000,
      );
      const nextPredMs = expectedPosition(
        {
          status: pbStatus,
          positionMs: pbPositionMs,
          updatedAt: pbUpdatedAt,
          rate: pbRate,
          durationMs: pbDurationMs,
        },
        nowMs,
        pbDurationMs || durationRef.current * 1000,
      );
      anchorJumpMs = Math.abs(nextPredMs - prevPredMs);
    }

    prevSyncStateRef.current = {
      mediaId: pbMediaId,
      status: pbStatus,
      sequence: pbSequence,
      positionMs: pbPositionMs,
      updatedAt: pbUpdatedAt,
      rate: pbRate,
      durationMs: pbDurationMs,
    };

    if (pbStatus === 'playing') {
      const delay = pbStartAt > 0 ? Math.max(0, pbStartAt - nowMs) : 0;
      if (!isHost && delay > 40) {
        setPaused(true);
        // Keep active scheduled start countdown intact across heartbeat/ACK clones.
        if (
          scheduledStartRef.current.timer &&
          Math.abs(scheduledStartRef.current.targetAt - pbStartAt) <= 100
        ) {
          return;
        }
        clearScheduledStart();
        const cappedDelay = Math.min(delay, 2500);
        scheduledStartRef.current = {
          targetAt: pbStartAt,
          timer: setTimeout(() => {
            scheduledStartRef.current = { targetAt: 0, timer: null };
            if (!mountedRef.current || playbackRef.current?.status !== 'playing') return;
            setPaused(false);
            applyExpectedPosition(true);
          }, cappedDelay),
        };
        return;
      }

      clearScheduledStart();
      setPaused(false);
      if (isInitialOrTransition || anchorJumpMs >= 700) {
        applyExpectedPosition(true);
      } else if (!isHost) {
        applyExpectedPosition(false);
      } else if (Math.abs(rate - pbRate) >= 0.01) {
        setRate(pbRate);
      }
      return;
    }

    clearScheduledStart();
    if (pbStatus === 'paused' || pbStatus === 'idle') {
      setPaused(true);
      setRate(pbRate);
      seekTo(pbComputedMs ?? pbPositionMs, 350, { authoritative: true });
    } else if (pbStatus === 'ended') {
      setPaused(true);
      setRate(pbRate);
      seekTo(durationRef.current * 1000 || pbPositionMs, 350, { authoritative: true });
    }
  }, [
    applyExpectedPosition,
    clearScheduledStart,
    isCompanion,
    isHost,
    loaded,
    mediaId,
    pbComputedMs,
    pbDurationMs,
    pbMediaId,
    pbPositionMs,
    pbRate,
    pbSequence,
    pbStartAt,
    pbStatus,
    pbUpdatedAt,
    rate,
    seekTo,
  ]);

  useEffect(() => {
    if (isHost || isCompanion || !loaded || buffering || pbStatus !== 'playing') {
      return undefined;
    }

    const timer = setInterval(
      () => applyExpectedPosition(false),
      synchronizing ? 1200 : 3000,
    );

    return () => clearInterval(timer);
  }, [applyExpectedPosition, buffering, isCompanion, isHost, loaded, pbStatus, synchronizing]);

  useEffect(() => {
    if (!isHost || isCompanion || pbStatus !== 'playing') {
      return undefined;
    }

    const timer = setInterval(() => {
      if (loadedRef.current && !bufferingRef.current && positionRef.current > 0) {
        reportPositionRef.current?.(positionRef.current * 1000);
      }
    }, HOST_HEARTBEAT_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [isCompanion, isHost, pbStatus]);

  const onLoad = useCallback(
    (event) => {
      logDiag('player', 'onLoad', {
        mediaId: mediaRef.current?.id,
        duration: event?.duration,
      });
      setLoaded(true);
      loadedRef.current = true;
      bufferingRef.current = false;
      setBuffering(false);
      setError(null);
      setErrorDetail(null);

      streamRetryRef.current = false;
      retriesRef.current = 0;

      const nextDuration =
        event?.duration > 0 ? event.duration : mediaDurationMs / 1000;

      if (nextDuration > 0) {
        durationRef.current = nextDuration;
        onDurationRef.current?.(Math.round(nextDuration * 1000));
        overlayRef.current?.setProgress(
          Math.round(positionRef.current * 1000),
          Math.round(nextDuration * 1000),
        );
      }

      if (playbackRef.current?.status === 'playing') {
        const currentNow = serverNowRef.current ? serverNowRef.current() : Date.now();
        const startAt = Number(playbackRef.current?.startAtServerMs) || 0;
        const delay = !isHost && startAt > currentNow ? Math.min(startAt - currentNow, 2500) : 0;
        if (delay <= 40) {
          applyExpectedPosition(true);
        }
      } else {
        seekTo(
          playbackRef.current?.computedPositionMs ??
            playbackRef.current?.positionMs ??
            0,
          260,
          { authoritative: true },
        );
      }
    },
    [applyExpectedPosition, isHost, mediaDurationMs, seekTo],
  );

  const onProgress = useCallback(
    (event) => {
      const nextTime = Number(event?.currentTime) || 0;
      positionRef.current = nextTime;
      updateProgressDisplay(nextTime);
      onPositionRef.current?.(nextTime);
    },
    [updateProgressDisplay],
  );

  const onEnd = useCallback(() => {
    setPaused(true);

    if (isHost) {
      onCommandRef.current
        ?.('ended', {
          positionMs: Math.round(durationRef.current * 1000),
        })
        .catch(() => {});
    }
  }, [isHost]);

  const onVideoError = useCallback(
    async (event) => {
      const description =
        event?.error?.errorString ||
        event?.error?.localizedDescription ||
        'This media could not be played on this device.';

      logDiag('player', 'onError', {
        mediaId: mediaRef.current?.id,
        description,
      });

      setBuffering(false);
      bufferingRef.current = false;
      loadedRef.current = false;
      setLoaded(false);

      if (
        mediaRef.current?.source === 'upload' &&
        /401|unauthori[sz]ed|expired|forbidden/i.test(description) &&
        !streamRetryRef.current &&
        !refreshingStreamRef.current
      ) {
        refreshingStreamRef.current = true;
        streamRetryRef.current = true;

        try {
          await loadMediaHeaders(mediaRef.current.id, true);
          if (mountedRef.current) {
            setLoaded(false);
            setError(null);
            setBuffering(true);
          }
          return;
        } catch {
          // Fall through to error overlay below.
        } finally {
          refreshingStreamRef.current = false;
        }
      }

      setError(description);
    },
    [loadMediaHeaders],
  );

  const retryPlayback = useCallback(() => {
    if (unsupportedPlatform || isCompanion) return;
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    clearScheduledStart();
    setError(null);
    setErrorDetail(null);
    loadedRef.current = false;
    bufferingRef.current = false;
    setLoaded(false);
    setBuffering(false);
    setPaused(true);
    setRetryVersion((version) => version + 1);
  }, [clearScheduledStart, isCompanion, unsupportedPlatform]);

  useEffect(() => {
    if (!mediaId || loaded || error || isEmbedPlayer || isCompanion) return undefined;
    const timer = setTimeout(() => {
      setError('Media took too long to load. Check the source or connection, then retry.');
      setPaused(true);
    }, 25000);
    return () => clearTimeout(timer);
  }, [error, isCompanion, isEmbedPlayer, loaded, mediaId, retryVersion]);

  useEffect(() => {
    if (!buffering || error || isCompanion) return undefined;
    const timer = setTimeout(() => {
      setError('Playback stalled. Check your connection, then retry.');
      setPaused(true);
    }, 30000);
    return () => clearTimeout(timer);
  }, [buffering, error, isCompanion]);

  useEffect(() => {
    if (
      !error ||
      !/network|timeout|timed out|connect|load|stall|503|502|504/i.test(error) ||
      retriesRef.current >= 3
    ) {
      return undefined;
    }
    retriesRef.current += 1;
    retryTimerRef.current = setTimeout(
      retryPlayback,
      Math.min(8000, 1000 * 2 ** retriesRef.current) *
        (0.75 + Math.random() * 0.5),
    );
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [error, retryPlayback]);

  // Decoupled buffering: NEVER send host 'pause' or force paused state during rebuffer.
  const onBuffer = useCallback(
    ({ isBuffering }) => {
      const next = Boolean(isBuffering);
      if (bufferingRef.current === next) return;
      bufferingRef.current = next;
      setBuffering(next);
      logDiag('player', next ? 'bufferStart' : 'bufferEnd', {
        mediaId: mediaRef.current?.id,
        positionMs: Math.round(positionRef.current * 1000),
        status: playbackRef.current?.status,
        isHost,
      });
      if (!next && loadedRef.current && !isHost && playbackRef.current?.status === 'playing') {
        applyExpectedPosition(false);
      }
    },
    [applyExpectedPosition, isHost],
  );

  const onPlaybackStateChanged = useCallback((event) => {
    logDiag('player', 'nativePlaybackState', {
      isPlaying: Boolean(event?.isPlaying),
      isSeeking: Boolean(event?.isSeeking),
      jsPaused: pausedRef.current,
      roomStatus: playbackRef.current?.status,
    });
  }, []);

  const onWebMessage = useCallback(
    (event) => {
      try {
        const msg = JSON.parse(event?.nativeEvent?.data || '{}');
        if (msg.type === 'loaded') {
          onLoad({ duration: Number(msg.duration) || 0 });
        } else if (msg.type === 'progress') {
          if (Number(msg.duration) > 0 && durationRef.current <= 0) {
            const dur = Number(msg.duration);
            durationRef.current = dur;
            onDurationRef.current?.(Math.round(dur * 1000));
          }
          onProgress({ currentTime: Number(msg.currentTime) || 0 });
        } else if (msg.type === 'buffer') {
          onBuffer({ isBuffering: Boolean(msg.isBuffering) });
        } else if (msg.type === 'ended') {
          onEnd();
        } else if (msg.type === 'error') {
          if (msg.provider === 'youtube-embed' && msg.errorCode !== undefined) {
            const classified = classifyYouTubeError(msg.errorCode);
            setErrorDetail(classified);
            setError(classified.message);
          } else {
            setError(msg.message || 'Embedded player failed to load this link.');
          }
        }
      } catch {
        // Ignore malformed postMessage frames from external embeds.
      }
    },
    [onBuffer, onEnd, onLoad, onProgress],
  );

  const handleOpenExternalApp = useCallback(async () => {
    const targetUrl = caps?.deepLinkUrl || rawUrl;
    const platformId = caps?.platformId || (isYouTube ? 'youtube' : undefined);
    setLaunchingExternal(true);
    try {
      await launchThirdPartyApp({ platformId, url: targetUrl });
    } catch {
      // Launch errors surface gently; keep player stable.
    } finally {
      if (mountedRef.current) setLaunchingExternal(false);
    }
  }, [caps?.deepLinkUrl, caps?.platformId, isYouTube, rawUrl]);

  // Overlay Control Handlers (synchronized vs strictly local)
  const handleTogglePlayPause = useCallback(() => {
    if (!isHost) {
      onGuestBlockedRef.current?.('Only the host controls playback');
      return;
    }
    const currentStatus = playbackRef.current?.status;
    const actualMs = Math.round(positionRef.current * 1000);
    if (currentStatus === 'playing') {
      onCommandRef.current?.('pause', { positionMs: actualMs }).catch(() => {});
    } else {
      const restart = currentStatus === 'ended';
      if (restart) seekTo(0, 0, { authoritative: true });
      onCommandRef.current
        ?.('play', { positionMs: restart ? 0 : actualMs })
        .catch(() => {});
    }
  }, [isHost, seekTo]);

  const handleSkip = useCallback(
    (deltaMs) => {
      if (!isHost) {
        onGuestBlockedRef.current?.('Only the host can seek');
        return;
      }
      const maxMs =
        durationRef.current * 1000 ||
        playbackRef.current?.durationMs ||
        mediaRef.current?.durationMs ||
        Number.MAX_SAFE_INTEGER;
      const target = Math.max(
        0,
        Math.min(maxMs, Math.round(positionRef.current * 1000) + deltaMs),
      );
      seekTo(target, 0, { authoritative: true });
      onCommandRef.current?.('seek', { positionMs: target }).catch(() => {});
    },
    [isHost, seekTo],
  );

  const handleSeekCommit = useCallback(
    (targetMs) => {
      if (!isHost) {
        onGuestBlockedRef.current?.('Only the host can seek');
        return;
      }
      const clamped = Math.max(0, Math.round(targetMs));
      seekTo(clamped, 0, { authoritative: true });
      onCommandRef.current?.('seek', { positionMs: clamped }).catch(() => {});
    },
    [isHost, seekTo],
  );

  const handleSelectRate = useCallback(
    (nextRate) => {
      if (!isHost) {
        onGuestBlockedRef.current?.('Only the host controls playback speed');
        return;
      }
      setRate(nextRate);
      onCommandRef.current?.('setRate', { rate: nextRate }).catch(() => {});
    },
    [isHost],
  );

  const handleCycleResizeMode = useCallback(() => {
    setResizeMode((prev) => {
      const idx = RESIZE_MODES.findIndex((m) => m.key === prev);
      return RESIZE_MODES[(idx + 1) % RESIZE_MODES.length].key;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      if (prev && volumeRef.current <= 0) setVolume(1);
      return !prev;
    });
  }, []);

  const handleChangeVolume = useCallback((val) => {
    const clamped = Math.min(1, Math.max(0, Number(val) || 0));
    setVolume(clamped);
    setMuted(clamped <= 0);
  }, []);

  const handleVideoSurfaceTap = useCallback(() => {
    setControlsVisible((prev) => {
      const next = !prev;
      if (next) resetHideTimer();
      return next;
    });
  }, [resetHideTimer]);

  const playbackLabel = error
    ? 'FAILED'
    : !loaded
      ? 'LOADING'
      : buffering
        ? 'BUFFERING'
        : connectionState !== 'connected'
          ? 'RECONNECTING'
          : synchronizing
            ? 'SYNCHRONIZING'
            : paused
              ? 'PAUSED'
              : 'PLAYING';

  const drmProtected = Boolean(mediaDrmScheme);
  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  if (!media) {
    return (
      <View style={[styles.empty, style]}>
        <View style={styles.emptyArt}>
          <Icon name="music" size={30} color={colors.textFaint} />
        </View>

        <AppText variant="body" color={colors.textMuted}>
          The host has not selected anything yet
        </AppText>
      </View>
    );
  }

  if (isCompanion) {
    const platformEntry = caps?.platformId ? findPlatformById(caps.platformId) : null;
    const platformName = caps?.platformName || platformEntry?.name || 'Third-Party App';
    return (
      <View style={[styles.companionCard, style]}>
        <View style={styles.companionBadge}>
          <Icon name={platformEntry?.icon || 'share'} size={13} color={colors.yellow} />
          <AppText variant="micro" color={colors.yellow}>
            {platformName.toUpperCase()} · COMPANION HANDOFF
          </AppText>
        </View>

        <AppText variant="h2" numberOfLines={2} style={styles.companionTitle}>
          {media.title || platformName}
        </AppText>

        <AppText variant="caption" color={colors.textMuted} style={styles.companionDesc}>
          {caps?.limitations?.[0] ||
            'Open directly in the official app. DRM and platform restrictions prevent automated seek sync.'}
        </AppText>

        <Pressable
          onPress={handleOpenExternalApp}
          disabled={launchingExternal}
          accessibilityRole="button"
          accessibilityLabel={`Open in ${platformName}`}
          style={({ pressed }) => [
            styles.companionBtn,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Icon name="share" size={16} color={colors.black} />
          <AppText variant="label" color={colors.black}>
            {launchingExternal ? 'Opening…' : `Open in ${platformName}`}
          </AppText>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        fullscreen && styles.containerFullscreen,
        style,
      ]}
    >
      {isYouTube ? (
        <WebView
          key={`${mediaId}:yt:${retryVersion}`}
          ref={webViewRef}
          source={{
            html: buildYouTubeHtml(youtubeVideoId),
            baseUrl: 'https://www.youtube.com',
          }}
          style={StyleSheet.absoluteFill}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          originWhitelist={['*']}
          onMessage={onWebMessage}
          onError={() =>
            setError('Could not load YouTube player. Check internet and retry.')
          }
        />
      ) : isVimeo ? (
        <WebView
          key={`${mediaId}:vimeo:${retryVersion}`}
          ref={webViewRef}
          source={{
            html: buildVimeoHtml(vimeoVideoId),
            baseUrl: 'https://player.vimeo.com',
          }}
          style={StyleSheet.absoluteFill}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          originWhitelist={['*']}
          onMessage={onWebMessage}
          onError={() => setError('Could not load Vimeo embed. Check internet and retry.')}
        />
      ) : isSoundCloud ? (
        <WebView
          key={`${mediaId}:sc:${retryVersion}`}
          ref={webViewRef}
          source={{
            html: buildSoundCloudHtml(rawUrl),
            baseUrl: 'https://w.soundcloud.com',
          }}
          style={StyleSheet.absoluteFill}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          originWhitelist={['*']}
          onMessage={onWebMessage}
          onError={() => setError('Could not load SoundCloud player. Check internet and retry.')}
        />
      ) : isLegacyWebEmbed ? (
        <WebView
          key={`${mediaId}:web:${retryVersion}`}
          ref={webViewRef}
          source={{ uri: rawUrl }}
          style={StyleSheet.absoluteFill}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          originWhitelist={['*']}
          onLoadEnd={() => {
            if (!loadedRef.current) onLoad({ duration: durationRef.current });
          }}
          onError={() => setError('Could not load embedded media.')}
        />
      ) : (
        <>
          {source ? (
            <Video
              key={`${mediaId}:${retryVersion}`}
              ref={videoRef}
              source={source}
              style={isVideo ? StyleSheet.absoluteFill : styles.hiddenVideo}
              paused={paused}
              rate={rate}
              volume={muted ? 0 : volume}
              muted={muted}
              resizeMode={isVideo ? resizeMode : 'contain'}
              repeat={false}
              playInBackground={false}
              playWhenInactive={false}
              ignoreSilentSwitch="ignore"
              progressUpdateInterval={300}
              automaticallyWaitsToMinimizeStalling
              {...(Platform.OS === 'android'
                ? { bufferConfig: ANDROID_BUFFER_CONFIG, disableFocus: true }
                : IOS_VIDEO_CONFIG)}
              onLoad={onLoad}
              onProgress={onProgress}
              onEnd={onEnd}
              onError={onVideoError}
              onBuffer={onBuffer}
              onPlaybackStateChanged={onPlaybackStateChanged}
            />
          ) : null}

          {!isVideo ? (
            <View style={styles.audioArt}>
              <View style={styles.audioDisc}>
                <Animated.View
                  style={[styles.audioGlow, { opacity: pulse }]}
                />
                <Waveform
                  width={128}
                  height={46}
                  color={colors.orange}
                  bars={24}
                />

                <AppText
                  variant="micro"
                  color={colors.textFaint}
                  style={styles.audioLabel}
                >
                  {playbackLabel}
                  {isHost && playbackLabel === 'PLAYING' ? ' · HOST' : ''}
                </AppText>
              </View>
            </View>
          ) : null}
        </>
      )}

      {/* Distinguish buffering/loading cleanly when controls are hidden or audio is active */}
      {(!loaded || buffering || synchronizing) &&
      !error &&
      !isEmbedPlayer &&
      (!isVideo || !controlsVisible) ? (
        <View style={styles.centerOverlay} pointerEvents="none">
          <ActivityIndicator color={colors.orange} size="small" />
          <AppText variant="caption" color={colors.offWhite} style={{ marginTop: 6 }}>
            {playbackLabel.toLowerCase()}…
          </AppText>
        </View>
      ) : null}

      {/* Full Video Surface Tap & Controls Overlay */}
      {isVideo && !isEmbedPlayer && !error ? (
        controlsVisible ? (
          <VideoControlsOverlay
            ref={overlayRef}
            title={media.title}
            fullscreen={fullscreen}
            isHost={isHost}
            paused={paused}
            loaded={loaded}
            buffering={buffering}
            synchronizing={synchronizing}
            connectionState={connectionState}
            playbackStatus={pbStatus}
            rate={rate}
            volume={volume}
            muted={muted}
            resizeMode={resizeMode}
            initialDurationMs={pbDurationMs || mediaDurationMs}
            onTogglePlayPause={handleTogglePlayPause}
            onSkip={handleSkip}
            onSeekCommit={handleSeekCommit}
            onSelectRate={handleSelectRate}
            onCycleResizeMode={handleCycleResizeMode}
            onToggleMute={handleToggleMute}
            onChangeVolume={handleChangeVolume}
            onToggleFullscreen={onToggleFullscreen}
            onGuestBlocked={onGuestControlBlocked}
            onResetHideTimer={resetHideTimer}
            onBackgroundTap={handleVideoSurfaceTap}
          />
        ) : (
          <Pressable
            onPress={handleVideoSurfaceTap}
            accessibilityLabel="Show video controls"
            style={StyleSheet.absoluteFill}
          >
            {onToggleFullscreen ? (
              <Pressable
                onPress={() => onToggleFullscreen(!fullscreen)}
                accessibilityRole="button"
                accessibilityLabel={fullscreen ? 'Exit fullscreen' : 'Play video fullscreen'}
                hitSlop={10}
                style={({ pressed }) => [
                  styles.floatingFullscreenBtn,
                  pressed && styles.pressedBtn,
                ]}
              >
                <Icon
                  name={fullscreen ? 'minimize' : 'maximize'}
                  size={16}
                  color={colors.offWhite}
                />
              </Pressable>
            ) : null}
          </Pressable>
        )
      ) : null}

      {error ? (
        <View style={styles.errorOverlay}>
          <Icon name="headphonesOff" size={24} color={colors.orange} />

          <AppText
            variant="caption"
            color={colors.offWhite}
            style={styles.errorText}
          >
            {error}
          </AppText>

          <View style={styles.errorActions}>
            <Pressable
              onPress={retryPlayback}
              accessibilityRole="button"
              accessibilityLabel="Retry playback"
              style={styles.errorActionBtn}
            >
              <AppText variant="label" color={colors.orange}>
                Retry playback
              </AppText>
            </Pressable>

            {errorDetail?.canOpenExternal && (isYouTube || rawUrl) ? (
              <Pressable
                onPress={handleOpenExternalApp}
                accessibilityRole="button"
                accessibilityLabel="Open in external app"
                style={styles.errorActionBtn}
              >
                <AppText variant="label" color={colors.yellow}>
                  Open in YouTube App
                </AppText>
              </Pressable>
            ) : null}
          </View>

          {drmProtected ? (
            <AppText
              variant="micro"
              color={colors.textMuted}
              style={styles.drmText}
            >
              {mediaDrmScheme.toUpperCase()} CONTENT · PROVIDER LICENSE REQUIRED
            </AppText>
          ) : null}
        </View>
      ) : null}

      {drmProtected && !error ? (
        <View style={styles.drmBadge} pointerEvents="none">
          <Icon name="shield" size={12} color={colors.yellow} />

          <AppText variant="micro" color={colors.yellow}>
            {mediaDrmScheme.toUpperCase()}
          </AppText>
        </View>
      ) : null}

      {!controlsVisible || !isVideo ? (
        <View style={styles.progressTrack} pointerEvents="none">
          <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
        </View>
      ) : null}
    </View>
  );
});

export default React.memo(SyncedMediaPlayer);

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.black,
    borderRadius: radius.lg,
    overflow: 'hidden',
    aspectRatio: 16 / 10,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },

  containerFullscreen: {
    borderRadius: 0,
    borderWidth: 0,
    aspectRatio: undefined,
    width: '100%',
    height: '100%',
    flex: 1,
  },

  companionCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    aspectRatio: 16 / 10,
    padding: 20,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },

  companionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.yellowSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },

  companionTitle: {
    textAlign: 'center',
  },

  companionDesc: {
    textAlign: 'center',
    maxWidth: 320,
  },

  companionBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.orange,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.md,
  },

  hiddenVideo: {
    width: 1,
    height: 1,
    opacity: 0,
    position: 'absolute',
  },

  audioArt: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },

  audioDisc: {
    width: '76%',
    aspectRatio: 1,
    maxWidth: 240,
    borderRadius: 999,
    backgroundColor: colors.black,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },

  audioGlow: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.orangeSoft,
  },

  audioLabel: {
    position: 'absolute',
    bottom: '17%',
    letterSpacing: 1.5,
  },

  centerOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  overlayBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.34)',
    justifyContent: 'space-between',
    padding: 10,
  },

  overlayBackdropFullscreen: {
    paddingHorizontal: 22,
    paddingVertical: 16,
  },

  overlayTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },

  overlayTopFullscreen: {
    paddingTop: 4,
  },

  overlayTopLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },

  overlayStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.16)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },

  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.orange,
  },

  statusDotIdle: {
    backgroundColor: colors.yellow,
  },

  hostSyncTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },

  overlayTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  overlayIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  overlayPillBtn: {
    minHeight: 32,
    paddingHorizontal: 9,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  overlayPillBtnActive: {
    backgroundColor: colors.yellow,
    borderColor: colors.yellow,
  },

  inlinePopover: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    gap: 6,
    backgroundColor: 'rgba(12,12,14,0.92)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: 6,
  },

  inlineVolumePopover: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(12,12,14,0.92)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 4,
    width: 210,
  },

  volumeSlider: {
    flex: 1,
    height: 30,
  },

  popoverChip: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(241,243,245,0.08)',
  },

  popoverChipActive: {
    backgroundColor: colors.orange,
  },

  overlayCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  },

  centerSmallBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.66)',
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  centerPlayBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },

  centerBtnLocked: {
    opacity: 0.65,
  },

  skipBadge: {
    position: 'absolute',
    bottom: 2,
    fontSize: 8,
  },

  overlayBottom: {
    backgroundColor: 'rgba(0,0,0,0.52)',
    borderRadius: radius.md,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },

  overlayBottomFullscreen: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },

  scrubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  overlaySlider: {
    flex: 1,
    height: 30,
  },

  timeText: {
    minWidth: 38,
    textAlign: 'center',
  },

  fullscreenToggleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(241,243,245,0.10)',
  },

  floatingFullscreenBtn: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  pressedBtn: {
    opacity: 0.72,
    transform: [{ scale: 0.94 }],
  },

  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },

  errorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },

  errorActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },

  errorText: {
    textAlign: 'center',
    maxWidth: 300,
  },

  drmText: {
    textAlign: 'center',
    marginTop: 4,
  },

  drmBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.yellowSoft,
    borderWidth: 1,
    borderColor: 'rgba(255,193,35,0.3)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },

  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    backgroundColor: 'rgba(241,243,245,0.10)',
  },

  progressFill: {
    height: 2,
    backgroundColor: colors.orange,
  },

  empty: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    aspectRatio: 16 / 10,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
  },

  emptyArt: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.offWhiteSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
