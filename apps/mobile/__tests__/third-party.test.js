const mockGetInstalledApps = jest.fn();
const mockOpenAppOrUrl = jest.fn();

jest.mock('../src/components/AppText', () => ({ __esModule: true, default: 'AppText' }));
jest.mock('../src/components/Badge', () => {
  const React = require('react');
  return { __esModule: true, default: (props) => React.createElement('Badge', props) };
});
jest.mock('../src/components/Button', () => {
  const React = require('react');
  return { __esModule: true, default: (props) => React.createElement('Button', props) };
});
jest.mock('../src/components/Icon', () => ({ __esModule: true, default: 'Icon' }));
jest.mock('../src/components/Input', () => {
  const React = require('react');
  return { __esModule: true, default: (props) => React.createElement('Input', props) };
});

import React from 'react';
import { NativeModules, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import ThirdPartySourcePicker from '../src/components/ThirdPartySourcePicker';
import {
  INTEGRATION_MODES,
  classifyYouTubeError,
  discoverSupportedApplications,
  getPlatformCompatibilityMatrix,
  identifyPlatformFromUrl,
  launchThirdPartyApp,
} from '../src/thirdParty';

global.IS_REACT_ACT_ENVIRONMENT = true;

describe('third-party app discovery, capabilities, and UI selection', () => {
  beforeEach(() => {
    Platform.OS = 'android';
    mockGetInstalledApps.mockReset();
    mockOpenAppOrUrl.mockReset();
    NativeModules.VibeSyncAppDiscovery = {
      getInstalledApps: mockGetInstalledApps,
      openAppOrUrl: mockOpenAppOrUrl,
    };
  });

  test('dynamically discovers only apps installed on device without hardcoding', async () => {
    mockGetInstalledApps.mockResolvedValueOnce([
      {
        packageName: 'com.google.android.youtube',
        appName: 'YouTube',
        versionName: '19.12',
        installed: true,
        launchable: true,
      },
      {
        packageName: 'com.spotify.music',
        appName: 'Spotify',
        versionName: '8.9',
        installed: true,
        launchable: true,
      },
    ]);

    const res = await discoverSupportedApplications();
    expect(res.nativeDiscoveryUsed).toBe(true);
    expect(res.installedApps.map((a) => a.id)).toEqual(['youtube', 'spotify']);
    expect(res.notInstalledPlatforms.map((a) => a.id)).toContain('netflix');
  });

  test('declares honest capability matrix without claiming DRM or external sync', () => {
    const matrix = getPlatformCompatibilityMatrix();
    const byId = Object.fromEntries(matrix.map((row) => [row.id, row]));

    expect(byId.youtube.integrationMode).toBe(INTEGRATION_MODES.OFFICIAL_EMBED_SYNC);
    expect(byId.youtube.capabilities.synchronizedPlayback).toBe(true);
    expect(byId.vimeo.capabilities.synchronizedPlayback).toBe(true);

    for (const restrictedId of ['spotify', 'apple-music', 'netflix', 'prime-video', 'disney-hotstar']) {
      expect(byId[restrictedId].integrationMode).toBe(INTEGRATION_MODES.EXTERNAL_HANDOFF);
      expect(byId[restrictedId].capabilities.synchronizedPlayback).toBe(false);
      expect(byId[restrictedId].capabilities.seekControl).toBe(false);
      expect(byId[restrictedId].capabilities.drmRestricted).toBe(true);
    }
  });

  test('parses YouTube/Vimeo/Spotify/Netflix links and rejects incomplete IDs', () => {
    expect(identifyPlatformFromUrl('https://youtu.be/dQw4w9WgXcQ').mediaIdentifier).toBe('dQw4w9WgXcQ');
    expect(identifyPlatformFromUrl('https://www.youtube.com/shorts/abcdefghijk').mediaIdentifier).toBe('abcdefghijk');
    expect(identifyPlatformFromUrl('https://www.youtube.com/results?search_query=music').error).toBeTruthy();

    expect(identifyPlatformFromUrl('https://vimeo.com/76979871').mediaIdentifier).toBe('76979871');
    expect(identifyPlatformFromUrl('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT').platform.id).toBe('spotify');
    expect(identifyPlatformFromUrl('https://www.netflix.com/title/80057281').platform.id).toBe('netflix');
  });

  test('classifies YouTube embed restriction error 101/150 with external fallback', () => {
    const e101 = classifyYouTubeError(101);
    const e150 = classifyYouTubeError(150);
    expect(e101.code).toBe('EMBED_DISABLED');
    expect(e101.canOpenExternal).toBe(true);
    expect(e150.canOpenExternal).toBe(true);
  });

  test('launches third-party app through validated native bridge', async () => {
    mockOpenAppOrUrl.mockResolvedValueOnce({ opened: true, packageName: 'com.spotify.music' });
    const out = await launchThirdPartyApp({
      platformId: 'spotify',
      url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    });
    expect(out.opened).toBe(true);
    expect(mockOpenAppOrUrl).toHaveBeenCalledWith(
      'com.spotify.music',
      'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    );
  });

  test('ThirdPartySourcePicker renders installed apps dynamically and submits honest payload', async () => {
    mockGetInstalledApps.mockResolvedValueOnce([
      {
        packageName: 'com.google.android.youtube',
        appName: 'YouTube',
        installed: true,
        launchable: true,
      },
    ]);
    const onSubmit = jest.fn();
    let tree;
    await act(async () => {
      tree = renderer.create(<ThirdPartySourcePicker onSubmitSource={onSubmit} />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const urlInput = tree.root.findAllByType('Input')[0];
    await act(async () => {
      urlInput.props.onChangeText('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    });

    const submitBtn = tree.root.findAllByType('Button').pop();
    await act(async () => {
      await submitBtn.props.onPress();
    });

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'youtube-embed',
        mediaIdentifier: 'dQw4w9WgXcQ',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      }),
    );

    await act(async () => tree.unmount());
  });
});
