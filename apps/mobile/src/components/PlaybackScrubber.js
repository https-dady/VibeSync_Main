import React, {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { colors, spacing } from '../theme';
import AppText from './AppText';
import { formatDuration } from '../utils/format';

/**
 * Isolated playback scrubber holding frequent 250-400ms position updates in
 * its own local state so parent RoomScreen / NearbyScreen do not re-render
 * video players, chat lists, or heavy layouts on every tick.
 */
const PlaybackScrubber = forwardRef(function PlaybackScrubber(
  {
    initialPositionMs = 0,
    initialDurationMs = 0,
    disabled = false,
    isHost = false,
    onSeekCommit,
    style,
  },
  ref,
) {
  const [positionMs, setPositionMs] = useState(initialPositionMs);
  const [durationMs, setDurationMs] = useState(initialDurationMs);
  const [sliding, setSliding] = useState(false);
  const [slideValue, setSlideValue] = useState(initialPositionMs);
  const slidingRef = useRef(false);
  const positionRef = useRef(initialPositionMs);
  const durationRef = useRef(initialDurationMs);
  positionRef.current = positionMs;
  durationRef.current = durationMs;

  useImperativeHandle(
    ref,
    () => ({
      setPosition(nextMs) {
        if (!slidingRef.current && Number.isFinite(nextMs)) {
          const clamped = Math.max(0, nextMs);
          positionRef.current = clamped;
          setPositionMs(clamped);
        }
      },
      setDuration(nextDurMs) {
        if (Number.isFinite(nextDurMs) && nextDurMs >= 0) {
          durationRef.current = nextDurMs;
          setDurationMs(nextDurMs);
        }
      },
      getPositionMs() {
        return positionRef.current;
      },
      getDurationMs() {
        return durationRef.current;
      },
    }),
    [],
  );

  const effectiveDuration = Math.max(durationMs || initialDurationMs || 0, 1);
  const displayedMs = sliding ? slideValue : Math.min(positionMs, effectiveDuration);

  return (
    <View style={[styles.wrap, style]}>
      <Slider
        style={styles.slider}
        minimumValue={0}
        maximumValue={effectiveDuration}
        value={displayedMs}
        disabled={disabled}
        minimumTrackTintColor={colors.orange}
        maximumTrackTintColor={colors.borderStrong}
        thumbTintColor={isHost ? colors.yellow : colors.textFaint}
        onSlidingStart={() => {
          slidingRef.current = true;
          setSliding(true);
          setSlideValue(positionMs);
        }}
        onValueChange={setSlideValue}
        onSlidingComplete={(value) => {
          slidingRef.current = false;
          setSliding(false);
          setPositionMs(value);
          onSeekCommit?.(Math.round(value));
        }}
        accessibilityLabel="Playback position"
      />
      <View style={styles.timeRow}>
        <AppText variant="micro" color={colors.textMuted}>
          {formatDuration(displayedMs)}
        </AppText>
        <AppText variant="micro" color={colors.textFaint}>
          {formatDuration(durationMs || initialDurationMs)}
        </AppText>
      </View>
    </View>
  );
});

export default React.memo(PlaybackScrubber);

const styles = StyleSheet.create({
  wrap: {
    marginTop: spacing.xs,
  },
  slider: {
    width: '100%',
    height: 36,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: -4,
  },
});
