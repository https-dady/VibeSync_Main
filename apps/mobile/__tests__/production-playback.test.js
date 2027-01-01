jest.mock('react-native-video', () => {
  const React = require('react');
  const seek = jest.fn();
  return {
    __esModule: true,
    seek,
    default: React.forwardRef((props, ref) => {
      React.useImperativeHandle(ref, () => ({ seek }));
      return React.createElement('Video', props);
    }),
  };
});

jest.mock('@react-native-community/slider', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props) => React.createElement('Slider', props),
  };
});

jest.mock('../src/api/endpoints', () => ({
  mediaApi: { authHeaders: jest.fn().mockResolvedValue({ Authorization: 'Bearer token' }) },
}));
jest.mock('../src/api/client', () => ({
  absoluteMediaUrl: (path) => `https://api.example${path}`,
}));
jest.mock('../src/api/session', () => ({
  getValidAccessToken: jest.fn().mockResolvedValue('token'),
}));
const mockAuthListeners = new Set();
jest.mock('../src/services/authEvents', () => ({
  subscribeAuthEvents: (listener) => {
    mockAuthListeners.add(listener);
    return () => mockAuthListeners.delete(listener);
  },
}));
jest.mock('../src/components/AppText', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props) => React.createElement('AppText', props, props.children),
  };
});
jest.mock('../src/components/Icon', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props) => React.createElement('Icon', props),
    Waveform: (props) => React.createElement('Waveform', props),
  };
});
jest.mock('@react-navigation/native', () => ({ DefaultTheme: { colors: {} } }));

import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import SyncedMediaPlayer from '../src/media/SyncedMediaPlayer';
import PlaybackScrubber from '../src/components/PlaybackScrubber';
import { seek } from 'react-native-video';
import {
  clearDiagnostics,
  getDiagnosticsSnapshot,
  logDiag,
  sanitizeDiagPayload,
  startTiming,
} from '../src/utils/diagnostics';

global.IS_REACT_ACT_ENVIRONMENT = true;

describe('Priority 1, 2, 3, 4 & 7: online video playback stability, controls, fullscreen, and diagnostics', () => {
  const videoMedia = {
    id: 'vid-1',
    title: 'Sample Online Video',
    source: 'url',
    url: 'https://cdn.example.com/movie.mp4',
    type: 'video',
    durationMs: 180000,
  };

  let serverTime;
  let tree;

  beforeEach(() => {
    jest.useFakeTimers();
    seek.mockClear();
    serverTime = 10000;
    clearDiagnostics();
  });

  afterEach(async () => {
    if (tree) {
      await act(async () => tree.unmount());
      tree = null;
    }
    jest.useRealTimers();
  });

  test('Android Video disables competing AudioFocus and decouples buffering from room pause (fixes 1-2s stop)', async () => {
    const originalOS = Platform.OS;
    Platform.OS = 'android';
    const onCommand = jest.fn().mockResolvedValue({ sequence: 2, status: 'paused' });
    const playback = {
      mediaId: 'vid-1',
      sequence: 1,
      status: 'playing',
      positionMs: 0,
      updatedAt: new Date(10000).toISOString(),
      durationMs: 180000,
      rate: 1,
    };

    try {
      await act(async () => {
        tree = renderer.create(
          <SyncedMediaPlayer
            media={videoMedia}
            playback={playback}
            isHost
            serverNow={() => serverTime}
            onCommand={onCommand}
            reduceMotion
          />,
        );
      });

      const video = tree.root.findByType('Video');
      expect(video.props.disableFocus).toBe(true);

      await act(async () => {
        video.props.onLoad({ duration: 180 });
      });
      expect(tree.root.findByType('Video').props.paused).toBe(false);

      // Simulate ~1.5s progress then network rebuffer event on host
      serverTime = 11500;
      await act(async () => {
        tree.root.findByType('Video').props.onProgress({ currentTime: 1.5 });
        tree.root.findByType('Video').props.onBuffer({ isBuffering: true });
      });

      // Buffering MUST NOT dispatch 'pause' to the room and MUST keep ExoPlayer active (paused=false)
      expect(onCommand).not.toHaveBeenCalled();
      expect(tree.root.findByType('Video').props.paused).toBe(false);

      // Rebuffer finishes: playback continues seamlessly at 1.5s+ without pausing or reset
      serverTime = 12000;
      await act(async () => {
        tree.root.findByType('Video').props.onBuffer({ isBuffering: false });
      });
      expect(onCommand).not.toHaveBeenCalled();
      expect(tree.root.findByType('Video').props.paused).toBe(false);
    } finally {
      Platform.OS = originalOS;
    }
  });

  test('host plays immediately without waiting on countdown timers; guest keeps active startAt countdown across sequence bumps', async () => {
    const basePlayback = {
      mediaId: 'vid-1',
      sequence: 1,
      status: 'playing',
      positionMs: 5000,
      updatedAt: new Date(10000).toISOString(),
      startAtServerMs: 10450,
      durationMs: 180000,
      rate: 1,
    };

    // Host starts immediately even if startAtServerMs is in the future
    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={videoMedia}
          playback={basePlayback}
          isHost
          serverNow={() => serverTime}
          reduceMotion
        />,
      );
    });
    await act(async () => tree.root.findByType('Video').props.onLoad({ duration: 180 }));
    expect(tree.root.findByType('Video').props.paused).toBe(false);
    await act(async () => tree.unmount());

    // Guest waits for startAtServerMs countdown, and sequence updates with same startAtServerMs do not cancel it
    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={videoMedia}
          playback={basePlayback}
          isHost={false}
          serverNow={() => serverTime}
          reduceMotion
        />,
      );
    });
    await act(async () => tree.root.findByType('Video').props.onLoad({ duration: 180 }));
    expect(tree.root.findByType('Video').props.paused).toBe(true);

    serverTime = 10200;
    await act(async () => jest.advanceTimersByTime(200));
    await act(async () => {
      tree.update(
        <SyncedMediaPlayer
          media={videoMedia}
          playback={{ ...basePlayback, sequence: 2 }}
          isHost={false}
          serverNow={() => serverTime}
          reduceMotion
        />,
      );
    });
    expect(tree.root.findByType('Video').props.paused).toBe(true);

    serverTime = 10460;
    await act(async () => jest.advanceTimersByTime(260));
    expect(tree.root.findByType('Video').props.paused).toBe(false);
  });

  test('fullscreen transition keeps same Video instance/source, is strictly local, and never restarts video', async () => {
    const onCommand = jest.fn().mockResolvedValue({});
    const onToggleFullscreen = jest.fn();
    const playback = {
      mediaId: 'vid-1',
      sequence: 1,
      status: 'playing',
      positionMs: 30000,
      updatedAt: new Date(10000).toISOString(),
      durationMs: 180000,
      rate: 1,
    };

    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={videoMedia}
          playback={playback}
          isHost
          fullscreen={false}
          onToggleFullscreen={onToggleFullscreen}
          serverNow={() => serverTime}
          onCommand={onCommand}
          reduceMotion
        />,
      );
    });

    const videoBefore = tree.root.findByType('Video');
    const sourceBefore = videoBefore.props.source;
    await act(async () => videoBefore.props.onLoad({ duration: 180 }));
    seek.mockClear();

    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Play video fullscreen' }).props.onPress();
    });
    expect(onToggleFullscreen).toHaveBeenCalledWith(true);
    expect(onCommand).not.toHaveBeenCalled();

    await act(async () => {
      tree.update(
        <SyncedMediaPlayer
          media={videoMedia}
          playback={playback}
          isHost
          fullscreen
          onToggleFullscreen={onToggleFullscreen}
          serverNow={() => serverTime}
          onCommand={onCommand}
          reduceMotion
        />,
      );
    });

    const videoAfter = tree.root.findByType('Video');
    expect(videoAfter.props.source).toBe(sourceBefore);
    expect(videoAfter.props.paused).toBe(false);
    expect(seek).not.toHaveBeenCalled();

    const exitBtn = tree.root.findAllByProps({ accessibilityLabel: 'Exit fullscreen' });
    expect(exitBtn.length).toBeGreaterThan(0);
  });

  test('overlay provides play/pause, skip +/-10s, scrub, speed, local volume/mute, local resizeMode, auto-hide, and guest lock', async () => {
    const onCommand = jest.fn().mockResolvedValue({});
    const onGuestBlocked = jest.fn();
    const playback = {
      mediaId: 'vid-1',
      sequence: 1,
      status: 'playing',
      positionMs: 30000,
      updatedAt: new Date(10000).toISOString(),
      durationMs: 180000,
      rate: 1,
    };

    // Host tests
    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={videoMedia}
          playback={playback}
          isHost
          serverNow={() => serverTime}
          onCommand={onCommand}
          onGuestControlBlocked={onGuestBlocked}
          reduceMotion
        />,
      );
    });
    await act(async () => tree.root.findByType('Video').props.onLoad({ duration: 180 }));
    await act(async () => tree.root.findByType('Video').props.onProgress({ currentTime: 30 }));

    // Skip forward & backward rapidly without 5s seek lockout
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Seek forward 10 seconds' }).props.onPress();
      tree.root.findByProps({ accessibilityLabel: 'Seek forward 10 seconds' }).props.onPress();
      tree.root.findByProps({ accessibilityLabel: 'Seek back 10 seconds' }).props.onPress();
    });
    expect(onCommand).toHaveBeenNthCalledWith(1, 'seek', { positionMs: 40000 });
    expect(onCommand).toHaveBeenNthCalledWith(2, 'seek', { positionMs: 50000 });
    expect(onCommand).toHaveBeenNthCalledWith(3, 'seek', { positionMs: 40000 });

    // Local aspect ratio cycles contain -> cover -> stretch without broadcasting room command
    const callsBeforeLocal = onCommand.mock.calls.length;
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Aspect ratio FIT' }).props.onPress();
    });
    expect(tree.root.findByType('Video').props.resizeMode).toBe('cover');
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Aspect ratio FILL' }).props.onPress();
    });
    expect(tree.root.findByType('Video').props.resizeMode).toBe('stretch');

    // Local mute/unmute without room command
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Mute audio' }).props.onPress();
    });
    expect(tree.root.findByType('Video').props.muted).toBe(true);
    expect(onCommand.mock.calls.length).toBe(callsBeforeLocal);

    // Host speed picker syncs speed to room
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Playback speed 1x' }).props.onPress();
    });
    const rateChip = tree.root.findByProps({ accessibilityLabel: 'Speed 1.5x' });
    await act(async () => {
      rateChip.props.onPress();
    });
    expect(onCommand).toHaveBeenLastCalledWith('setRate', { rate: 1.5 });

    // Auto-hides controls after 3.5s inactivity during active playback
    await act(async () => jest.advanceTimersByTime(3600));
    expect(
      tree.root.findAllByProps({ accessibilityLabel: 'Show video controls' }).length,
    ).toBeGreaterThan(0);

    // Tapping surface reveals controls again
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Show video controls' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Pause video' }).length).toBeGreaterThan(0);

    await act(async () => tree.unmount());

    // Guest lock verification
    onCommand.mockClear();
    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={videoMedia}
          playback={playback}
          isHost={false}
          serverNow={() => serverTime}
          onCommand={onCommand}
          onGuestControlBlocked={onGuestBlocked}
          reduceMotion
        />,
      );
    });
    await act(async () => tree.root.findByType('Video').props.onLoad({ duration: 180 }));
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Pause video' }).props.onPress();
      tree.root.findByProps({ accessibilityLabel: 'Seek forward 10 seconds' }).props.onPress();
      tree.root.findByProps({ accessibilityLabel: 'Playback speed 1x' }).props.onPress();
    });
    expect(onCommand).not.toHaveBeenCalled();
    expect(onGuestBlocked).toHaveBeenCalledTimes(3);
  });

  test('PlaybackScrubber preserves stable imperative ref across frequent progress updates', async () => {
    const ref = React.createRef();
    await act(async () => {
      tree = renderer.create(
        <PlaybackScrubber ref={ref} initialPositionMs={0} initialDurationMs={60000} isHost />,
      );
    });
    const initialHandle = ref.current;
    await act(async () => {
      ref.current.setPosition(1000);
      ref.current.setPosition(2000);
    });
    expect(ref.current).toBe(initialHandle);
    expect(ref.current.getPositionMs()).toBe(2000);
  });

  test('diagnostics redacts tokens/secrets and gates safely when __DEV__ is false', () => {
    const sanitized = sanitizeDiagPayload({
      accessToken: 'secret-jwt',
      authorization: 'Bearer 123',
      userEmail: 'alice@example.com',
      positionMs: 4200,
    });
    expect(sanitized).toEqual({
      accessToken: '[REDACTED]',
      authorization: '[REDACTED]',
      userEmail: '[REDACTED]',
      positionMs: 4200,
    });

    logDiag('sync', 'testEvent', { token: 'should-hide', driftMs: 12 });
    const endTiming = startTiming('ui', 'buttonPress');
    const elapsed = endTiming();
    expect(typeof elapsed).toBe('number');
    expect(getDiagnosticsSnapshot().length).toBeGreaterThanOrEqual(2);
  });

  test('Priority 1 regression: host ignores lagging heartbeat echoes (no buffer flush self-seek) and keeps loaded Video source stable on background token refresh', async () => {
    const apiMedia = {
      id: 'api-vid-1',
      title: 'Uploaded Cloud Video',
      source: 'upload',
      streamUrl: '/api/media/api-vid-1/stream',
      type: 'video',
      durationMs: 240000,
    };

    const initialPlayback = {
      mediaId: 'api-vid-1',
      sequence: 10,
      status: 'playing',
      positionMs: 1000,
      updatedAt: new Date(10000).toISOString(),
      durationMs: 240000,
      rate: 1,
      lastAction: 'play',
    };

    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={apiMedia}
          playback={initialPlayback}
          isHost
          serverNow={() => serverTime}
          reduceMotion
        />,
      );
    });

    await act(async () => tree.root.findByType('Video').props.onLoad({ duration: 240 }));
    const loadedSourceBefore = tree.root.findByType('Video').props.source;
    seek.mockClear();

    // Advance host forward smoothly to 5.5s, then receive stale/lagged heartbeat echo reporting 1.2s
    serverTime = 15500;
    await act(async () => {
      tree.root.findByType('Video').props.onProgress({ currentTime: 5.5 });
      tree.update(
        <SyncedMediaPlayer
          media={apiMedia}
          playback={{
            ...initialPlayback,
            sequence: 11,
            positionMs: 1200,
            updatedAt: new Date(13200).toISOString(),
            lastAction: 'heartbeat',
          }}
          isHost
          serverNow={() => serverTime}
          reduceMotion
        />,
      );
    });

    // Host MUST NOT seek backwards onto its own echoed heartbeat
    expect(seek).not.toHaveBeenCalled();

    // Background token refresh MUST NOT replace Video.props.source headers while stream is loaded
    await act(async () => {
      mockAuthListeners.forEach((cb) => cb({ type: 'session:refreshed' }));
    });
    expect(tree.root.findByType('Video').props.source).toBe(loadedSourceBefore);
  });
});
