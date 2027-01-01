import React, {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { colors, radius } from '../theme';
import AppText from './AppText';
import Icon from './Icon';
import { formatDuration } from '../utils/format';

export const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
export const RESIZE_MODES = [
  { key: 'contain', label: 'FIT' },
  { key: 'cover', label: 'FILL' },
  { key: 'stretch', label: 'STRETCH' },
];

const ZERO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

const VideoControlsOverlay = React.memo(
  forwardRef(function VideoControlsOverlay(
    {
      title,
      subtitle,
      fullscreen,
      isHost,
      paused,
      loaded,
      buffering,
      synchronizing,
      connectionState = 'connected',
      playbackStatus,
      rate = 1,
      volume = 1,
      muted = false,
      resizeMode = 'contain',
      initialDurationMs = 0,
      hasQueueNavigation = false,
      onStepTrack,
      onOpenQueue,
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
    const insets = useContext(SafeAreaInsetsContext) || ZERO_INSETS;
    const [posMs, setPosMs] = useState(0);
    const [durMs, setDurMs] = useState(initialDurationMs || 0);
    const [scrubbing, setScrubbing] = useState(false);
    const [scrubMs, setScrubMs] = useState(0);
    const [showSpeeds, setShowSpeeds] = useState(false);
    const [showVolume, setShowVolume] = useState(false);
    const scrubbingRef = React.useRef(false);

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
              : 'PLAYING';

    const horizontalPad = fullscreen ? Math.max(20, insets.left, insets.right) : 12;
    const topPad = fullscreen ? Math.max(14, insets.top) : 10;
    const bottomPad = fullscreen ? Math.max(14, insets.bottom) : 10;

    return (
      <Pressable
        onPress={() => {
          setShowSpeeds(false);
          setShowVolume(false);
          onBackgroundTap?.();
        }}
        style={[
          styles.overlayBackdrop,
          fullscreen && styles.overlayBackdropFullscreen,
          { paddingHorizontal: horizontalPad, paddingTop: topPad, paddingBottom: bottomPad },
        ]}
      >
        {/* Top Dock */}
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[styles.overlayTopDock, fullscreen && styles.overlayTopDockFullscreen]}
        >
          <View style={styles.overlayTopLeft}>
            {fullscreen ? (
              <Pressable
                onPress={() => onToggleFullscreen?.(false)}
                accessibilityRole="button"
                accessibilityLabel="Exit fullscreen"
                hitSlop={10}
                style={({ pressed }) => [
                  styles.overlayIconBtn,
                  fullscreen && styles.overlayIconBtnLg,
                  pressed && styles.pressedBtn,
                ]}
              >
                <Icon name="arrowLeft" size={18} color={colors.offWhite} />
              </Pressable>
            ) : null}
            <View style={styles.titleStack}>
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
                {subtitle && fullscreen ? (
                  <AppText variant="micro" color={colors.textMuted} numberOfLines={1} style={styles.subtitleText}>
                    {subtitle}
                  </AppText>
                ) : null}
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
            {fullscreen && onOpenQueue ? (
              <Pressable
                onPress={() => {
                  onResetHideTimer?.();
                  onToggleFullscreen?.(false);
                  onOpenQueue?.();
                }}
                accessibilityRole="button"
                accessibilityLabel="Open playback queue"
                hitSlop={6}
                style={({ pressed }) => [
                  styles.overlayPillBtn,
                  fullscreen && styles.overlayPillBtnLg,
                  pressed && styles.pressedBtn,
                ]}
              >
                <Icon name="music" size={13} color={colors.yellow} />
              </Pressable>
            ) : null}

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
                fullscreen && styles.overlayPillBtnLg,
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
                fullscreen && styles.overlayPillBtnLg,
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
                fullscreen && styles.overlayIconBtnLg,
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
                fullscreen && styles.overlayPillBtnLg,
                showVolume && styles.overlayPillBtnActive,
                pressed && styles.pressedBtn,
              ]}
            >
              <AppText
                variant="micro"
                color={showVolume ? colors.black : colors.offWhite}
              >
                {muted ? '0%' : `${Math.round(volume * 100)}%`}
              </AppText>
            </Pressable>
          </View>
        </Pressable>

        {/* Speed / Volume Floating Popovers */}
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
            <Pressable
              onPress={() => {
                onResetHideTimer?.();
                onToggleMute?.();
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={muted ? 'Unmute volume' : 'Mute volume'}
            >
              <Icon
                name={muted || volume <= 0 ? 'volumeOff' : 'volume'}
                size={16}
                color={muted || volume <= 0 ? colors.orange : colors.offWhite}
              />
            </Pressable>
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
            <AppText variant="micro" color={colors.offWhite} style={{ width: 36, textAlign: 'right' }}>
              {muted ? '0%' : `${Math.round(volume * 100)}%`}
            </AppText>
          </Pressable>
        ) : null}

        {/* Center Transport Controls */}
        <View style={[styles.overlayCenter, fullscreen && styles.overlayCenterFullscreen]}>
          {fullscreen && hasQueueNavigation && onStepTrack ? (
            <Pressable
              onPress={() => {
                onResetHideTimer?.();
                if (!isHost) {
                  onGuestBlocked?.('Only the host can switch tracks');
                  return;
                }
                onStepTrack(-1);
              }}
              accessibilityRole="button"
              accessibilityLabel="Previous track"
              hitSlop={10}
              style={({ pressed }) => [
                styles.centerSmallBtn,
                styles.centerSmallBtnLg,
                !isHost && styles.centerBtnLocked,
                pressed && styles.pressedBtn,
              ]}
            >
              <Icon name="arrowLeft" size={18} color={colors.offWhite} />
            </Pressable>
          ) : null}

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
              fullscreen && styles.centerSmallBtnLg,
              !isHost && styles.centerBtnLocked,
              pressed && styles.pressedBtn,
            ]}
          >
            <Icon name="skipBack" size={fullscreen ? 21 : 18} color={colors.offWhite} />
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
              fullscreen && styles.centerPlayBtnLg,
              !isHost && styles.centerBtnLocked,
              pressed && { transform: [{ scale: 0.94 }] },
            ]}
          >
            {buffering || !loaded ? (
              <ActivityIndicator color={colors.black} size="small" />
            ) : (
              <Icon
                name={paused ? 'play' : 'pause'}
                size={fullscreen ? 28 : 24}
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
              fullscreen && styles.centerSmallBtnLg,
              !isHost && styles.centerBtnLocked,
              pressed && styles.pressedBtn,
            ]}
          >
            <Icon name="skipForward" size={fullscreen ? 21 : 18} color={colors.offWhite} />
            <AppText variant="micro" color={colors.textMuted} style={styles.skipBadge}>
              10
            </AppText>
          </Pressable>

          {fullscreen && hasQueueNavigation && onStepTrack ? (
            <Pressable
              onPress={() => {
                onResetHideTimer?.();
                if (!isHost) {
                  onGuestBlocked?.('Only the host can switch tracks');
                  return;
                }
                onStepTrack(1);
              }}
              accessibilityRole="button"
              accessibilityLabel="Next track"
              hitSlop={10}
              style={({ pressed }) => [
                styles.centerSmallBtn,
                styles.centerSmallBtnLg,
                !isHost && styles.centerBtnLocked,
                pressed && styles.pressedBtn,
              ]}
            >
              <Icon name="arrowRight" size={18} color={colors.offWhite} />
            </Pressable>
          ) : null}
        </View>

        {/* Bottom Scrubber Dock + Live Scrub Preview */}
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[styles.overlayBottom, fullscreen && styles.overlayBottomFullscreen]}
        >
          {scrubbing ? (
            <View style={styles.scrubPreviewPill}>
              <AppText variant="micro" color={colors.yellow}>
                {formatDuration(scrubMs)}
              </AppText>
              <AppText variant="micro" color={colors.textMuted}>
                {' '}/ {formatDuration(durMs || initialDurationMs)}
              </AppText>
            </View>
          ) : null}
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
                fullscreen && styles.fullscreenToggleBtnLg,
                pressed && styles.pressedBtn,
              ]}
            >
              <Icon
                name={fullscreen ? 'minimize' : 'maximize'}
                size={fullscreen ? 19 : 17}
                color={colors.offWhite}
              />
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    );
  }),
);

export default VideoControlsOverlay;

const styles = StyleSheet.create({
  overlayBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.42)',
    justifyContent: 'space-between',
  },
  overlayBackdropFullscreen: {
    backgroundColor: 'rgba(0,0,0,0.46)',
  },
  overlayTopDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: 'rgba(12,13,17,0.72)',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.10)',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  overlayTopDockFullscreen: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.lg,
  },
  overlayTopLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  titleStack: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  subtitleText: {
    flexShrink: 1,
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
    paddingVertical: 3,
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
    paddingVertical: 3,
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
    backgroundColor: 'rgba(0,0,0,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayIconBtnLg: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  overlayPillBtn: {
    minHeight: 32,
    paddingHorizontal: 9,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayPillBtnLg: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 19,
  },
  overlayPillBtnActive: {
    backgroundColor: colors.yellow,
    borderColor: colors.yellow,
  },
  inlinePopover: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.modalSurface,
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.22)',
    borderRadius: radius.md,
    padding: 6,
    elevation: 16,
  },
  inlineVolumePopover: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.modalSurface,
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.22)',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 6,
    width: 224,
    elevation: 16,
  },
  volumeSlider: {
    flex: 1,
    height: 32,
  },
  popoverChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: colors.modalCard,
  },
  popoverChipActive: {
    backgroundColor: colors.orange,
  },
  overlayCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  overlayCenterFullscreen: {
    gap: 30,
  },
  centerSmallBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(12,13,17,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerSmallBtnLg: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  centerPlayBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 12,
  },
  centerPlayBtnLg: {
    width: 66,
    height: 66,
    borderRadius: 33,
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
    backgroundColor: 'rgba(12,13,17,0.80)',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(241,243,245,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  overlayBottomFullscreen: {
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  scrubPreviewPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    backgroundColor: colors.modalSurface,
    borderWidth: 1,
    borderColor: 'rgba(255,193,35,0.45)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: 4,
  },
  scrubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  overlaySlider: {
    flex: 1,
    height: 36,
  },
  timeText: {
    minWidth: 42,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  fullscreenToggleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(241,243,245,0.12)',
  },
  fullscreenToggleBtnLg: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  pressedBtn: {
    opacity: 0.72,
    transform: [{ scale: 0.94 }],
  },
});
