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

jest.mock('../src/api/endpoints', () => ({
  mediaApi: { authHeaders: jest.fn() },
}));
jest.mock('../src/api/client', () => ({
  absoluteMediaUrl: (path) => `https://api.example${path}`,
}));
jest.mock('../src/api/session', () => ({
  getValidAccessToken: jest.fn().mockResolvedValue('fresh-token'),
}));
jest.mock('../src/services/authEvents', () => ({
  subscribeAuthEvents: () => () => {},
}));
jest.mock('../src/components/AppText', () => ({ __esModule: true, default: 'AppText' }));
jest.mock('../src/components/Icon', () => ({ __esModule: true, default: 'Icon', Waveform: 'Waveform' }));
jest.mock('@react-navigation/native', () => ({ DefaultTheme: { colors: {} } }));

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import SyncedMediaPlayer from '../src/media/SyncedMediaPlayer';
import { seek } from 'react-native-video';
import { ClockSync } from '../src/sync/ClockSync';
import { mediaApi } from '../src/api/endpoints';

global.IS_REACT_ACT_ENVIRONMENT = true;

describe('playback reset regression & third-party companion states', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    seek.mockClear();
    mediaApi.authHeaders.mockReset().mockResolvedValue({ Authorization: 'Bearer token-123' });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('never recreates Video source object or resets position on 5s heartbeat clones', async () => {
    let serverTime = 1000;
    const baseMedia = {
      id: 'm1',
      source: 'url',
      url: 'https://cdn.example/video.mp4',
      type: 'video',
      durationMs: 120000,
    };
    const playback1 = {
      mediaId: 'm1',
      sequence: 1,
      status: 'playing',
      positionMs: 1000,
      updatedAt: new Date(1000).toISOString(),
      durationMs: 120000,
      rate: 1,
    };

    let tree;
    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={baseMedia}
          playback={playback1}
          serverNow={() => serverTime}
          reduceMotion
        />,
      );
    });

    const video1 = tree.root.findByType('Video');
    const initialSourceRef = video1.props.source;
    await act(async () => video1.props.onLoad({ duration: 120 }));

    seek.mockClear();
    serverTime = 6100;
    await act(async () => {
      tree.root.findByType('Video').props.onProgress({ currentTime: 6.0 });
    });

    // Simulate 5s host heartbeat arriving with cloned media object and incremented sequence
    const clonedMedia = { ...baseMedia };
    const heartbeatPlayback = {
      mediaId: 'm1',
      sequence: 2,
      status: 'playing',
      positionMs: 6050,
      updatedAt: new Date(6100).toISOString(),
      durationMs: 120000,
      rate: 1,
    };

    await act(async () => {
      tree.update(
        <SyncedMediaPlayer
          media={clonedMedia}
          playback={heartbeatPlayback}
          serverNow={() => serverTime}
          reduceMotion
        />,
      );
    });

    const video2 = tree.root.findByType('Video');
    expect(video2.props.source).toBe(initialSourceRef);
    expect(seek).not.toHaveBeenCalled();

    await act(async () => tree.unmount());
  });

  test('waits for Authorization header before mounting Video for uploaded media (prevents 401)', async () => {
    let resolveHeaders;
    mediaApi.authHeaders.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveHeaders = resolve;
        }),
    );

    let tree;
    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={{ id: 'up1', source: 'upload', streamUrl: '/api/media/up1/stream', type: 'audio', durationMs: 30000 }}
          playback={{ mediaId: 'up1', sequence: 1, status: 'paused', positionMs: 0 }}
          serverNow={() => 1000}
          reduceMotion
        />,
      );
    });

    expect(tree.root.findAllByType('Video')).toHaveLength(0);

    await act(async () => {
      resolveHeaders({ Authorization: 'Bearer secret-jwt' });
      await Promise.resolve();
    });

    const video = tree.root.findByType('Video');
    expect(video.props.source.headers).toEqual({ Authorization: 'Bearer secret-jwt' });

    await act(async () => tree.unmount());
  });

  test('ClockSync.markStale preserves last calibrated offset across foreground resume', () => {
    const clock = new ClockSync({ now: () => 5000 });
    clock.addSample({ t0: 1000, serverTime: 16050, t2: 1100 });
    expect(clock.offsetMs).toBe(15000);

    clock.markStale();
    expect(clock.offsetMs).toBe(15000);
    expect(clock.quality).toBe('stale');
    expect(clock.serverNow(2000)).toBe(17000);
  });

  test('renders honest companion handoff card for DRM external-companion media without Video', async () => {
    let tree;
    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={{
            id: 'sp1',
            title: 'Spotify Track',
            provider: 'external-companion',
            type: 'audio',
            url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
            playbackCapabilities: {
              providerId: 'external-companion',
              platformId: 'spotify',
              platformName: 'Spotify',
              integrationMode: 'external-handoff',
              synchronizedPlayback: false,
            },
          }}
          playback={{ mediaId: 'sp1', sequence: 1, status: 'paused', positionMs: 0 }}
          serverNow={() => 1000}
          reduceMotion
        />,
      );
    });

    expect(tree.root.findAllByType('Video')).toHaveLength(0);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Open in Spotify' })).not.toHaveLength(0);

    await act(async () => tree.unmount());
  });

  test('exposes Open in YouTube App fallback on embed error 101', async () => {
    let tree;
    await act(async () => {
      tree = renderer.create(
        <SyncedMediaPlayer
          media={{
            id: 'yt1',
            provider: 'youtube-embed',
            type: 'video',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            playbackCapabilities: {
              providerId: 'youtube-embed',
              platformId: 'youtube',
              integrationMode: 'official-embed-sync',
              mediaIdentifier: 'dQw4w9WgXcQ',
              synchronizedPlayback: true,
            },
          }}
          playback={{ mediaId: 'yt1', sequence: 1, status: 'paused', positionMs: 0 }}
          serverNow={() => 1000}
          reduceMotion
        />,
      );
    });

    const webview = tree.root.findByType('WebView');
    await act(async () => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: 'error', provider: 'youtube-embed', errorCode: 101 }),
        },
      });
    });

    expect(tree.root.findAllByProps({ accessibilityLabel: 'Open in external app' })).not.toHaveLength(0);
    await act(async () => tree.unmount());
  });
});
