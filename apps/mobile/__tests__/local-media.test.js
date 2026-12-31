const mockStorage = new Map();
const mockQueryLocalMedia = jest.fn();
const mockGetPermissionState = jest.fn();
const mockRequestMediaPermissions = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k) => (mockStorage.has(k) ? mockStorage.get(k) : null)),
  setItem: jest.fn(async (k, v) => {
    mockStorage.set(k, v);
  }),
  removeItem: jest.fn(async (k) => {
    mockStorage.delete(k);
  }),
}));

jest.mock('../src/components/AppText', () => ({ __esModule: true, default: 'AppText' }));
jest.mock('../src/components/Badge', () => ({ __esModule: true, default: 'Badge' }));
jest.mock('../src/components/Button', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props) => React.createElement('Button', props),
  };
});
jest.mock('../src/components/Icon', () => ({ __esModule: true, default: 'Icon' }));
jest.mock('../src/components/Input', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props) => React.createElement('Input', props),
  };
});

import React from 'react';
import { NativeModules, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { errorCodes, pick } from '@react-native-documents/picker';
import LocalMediaBrowser from '../src/components/LocalMediaBrowser';
import {
  getMediaPermissionState,
  guessLocalMimeType,
  inferLocalMediaType,
  loadSavedOfflineQueue,
  mergeSelectedMedia,
  pickMultipleMediaFiles,
  queryDeviceMediaLibrary,
  requestMediaPermissions,
  saveOfflineQueue,
} from '../src/services/localMedia';

global.IS_REACT_ACT_ENVIRONMENT = true;

function makePickedFiles(count) {
  return Array.from({ length: count }, (_, idx) => ({
    uri: `content://media/external/${idx + 1}`,
    name: idx % 2 === 0 ? `Track_${idx + 1}.mp3` : `Clip_${idx + 1}.mp4`,
    type: idx % 2 === 0 ? 'audio/mpeg' : 'video/mp4',
    size: 1024 * (idx + 1),
  }));
}

describe('local media selection, multi-select counts, and offline queueing', () => {
  beforeEach(() => {
    mockStorage.clear();
    pick.mockReset();
    Platform.OS = 'android';
    NativeModules.VibeSyncMedia = {
      getPermissionState: mockGetPermissionState.mockResolvedValue({
        granted: true,
        audioGranted: true,
        videoGranted: true,
        partialAccess: false,
        sdkInt: 34,
      }),
      requestMediaPermissions: mockRequestMediaPermissions.mockResolvedValue({
        granted: true,
        audioGranted: true,
        videoGranted: true,
      }),
      queryLocalMedia: mockQueryLocalMedia.mockResolvedValue({
        items: [],
        totalCount: 0,
        hasMore: false,
        permissionRequired: false,
      }),
    };
  });

  test.each([1, 2, 5, 10, 50])(
    'preserves all %i picked files without silently discarding selections',
    async (count) => {
      const files = makePickedFiles(count);
      pick.mockResolvedValueOnce(files);
      const res = await pickMultipleMediaFiles();
      expect(pick).toHaveBeenCalledWith(
        expect.objectContaining({ allowMultiSelection: true }),
      );
      expect(res.canceled).toBe(false);
      expect(res.items).toHaveLength(count);
      expect(res.invalidFiles).toHaveLength(0);
      expect(res.items.map((x) => x.uri)).toEqual(files.map((x) => x.uri));
    },
  );

  test('separates 0-byte corrupted files and handles picker cancellation', async () => {
    pick.mockResolvedValueOnce([
      { uri: 'content://valid/1', name: 'Song.m4a', type: 'audio/x-m4a', size: 2048 },
      { uri: 'content://broken/2', name: 'Empty.mp4', type: 'video/mp4', size: 0 },
      { name: 'NoUri.mp3', size: 500 },
    ]);
    const res = await pickMultipleMediaFiles();
    expect(res.items).toHaveLength(1);
    expect(res.items[0].mediaType).toBe('audio');
    expect(res.invalidFiles).toEqual(['Empty.mp4 (empty file)', 'NoUri.mp3']);

    const cancelledErr = Object.assign(new Error('canceled'), {
      code: errorCodes.OPERATION_CANCELED,
    });
    pick.mockRejectedValueOnce(cancelledErr);
    const canceled = await pickMultipleMediaFiles();
    expect(canceled).toEqual({ canceled: true, items: [], invalidFiles: [] });
  });

  test('mergeSelectedMedia preserves selection order and avoids duplicate URIs', () => {
    const firstBatch = makePickedFiles(3);
    const secondBatch = [firstBatch[1], ...makePickedFiles(5).slice(3)];
    const merged = mergeSelectedMedia(firstBatch, secondBatch);
    expect(merged).toHaveLength(5);
    expect(merged.map((m) => m.uri)).toEqual([
      'content://media/external/1',
      'content://media/external/2',
      'content://media/external/3',
      'content://media/external/4',
      'content://media/external/5',
    ]);
  });

  test('infers types and MIME aliases accurately for Android formats', () => {
    expect(inferLocalMediaType({ name: 'voice.opus' })).toBe('audio');
    expect(inferLocalMediaType({ mimeType: 'audio/x-m4a' })).toBe('audio');
    expect(inferLocalMediaType({ name: 'movie.mkv' })).toBe('video');
    expect(guessLocalMimeType({ name: 'lossless.flac' }, 'audio')).toBe('audio/flac');
    expect(guessLocalMimeType({ name: 'clip.webm' }, 'video')).toBe('video/webm');
  });

  test('persists and reloads offline queues without any backend calls', async () => {
    const batch = makePickedFiles(5);
    await saveOfflineQueue(batch);
    const restored = await loadSavedOfflineQueue();
    expect(restored).toHaveLength(5);
    expect(restored.map((i) => i.title)).toEqual([
      'Track 1',
      'Clip 2',
      'Track 3',
      'Clip 4',
      'Track 5',
    ]);
  });

  test('queries Android MediaStore permissions and paginated library via native module', async () => {
    mockQueryLocalMedia.mockResolvedValueOnce({
      items: makePickedFiles(3),
      totalCount: 3,
      hasMore: false,
      permissionRequired: false,
    });
    const perm = await getMediaPermissionState();
    expect(perm.granted).toBe(true);
    const requested = await requestMediaPermissions();
    expect(requested.audioGranted).toBe(true);

    const library = await queryDeviceMediaLibrary({ mediaType: 'all', limit: 100 });
    expect(library.items).toHaveLength(3);
    expect(library.totalCount).toBe(3);
  });

  test('LocalMediaBrowser UI renders library items and supports multi-selection', async () => {
    jest.useFakeTimers();
    const sample = makePickedFiles(5);
    mockQueryLocalMedia.mockResolvedValue({
      items: sample,
      totalCount: 5,
      hasMore: false,
      permissionRequired: false,
    });
    const onConfirm = jest.fn();
    let tree;
    try {
      await act(async () => {
        tree = renderer.create(<LocalMediaBrowser onConfirmSelection={onConfirm} />);
      });
      await act(async () => {
        jest.runAllTimers();
        await Promise.resolve();
      });

      const checkboxes = tree.root
        .findAllByProps({ accessibilityRole: 'checkbox' })
        .filter((node) => typeof node.props.onPress === 'function');
      expect(checkboxes).toHaveLength(5);

      await act(async () => {
        checkboxes[0].props.onPress();
        checkboxes[2].props.onPress();
        checkboxes[4].props.onPress();
      });

      const confirmBtn = tree.root.findAllByType('Button').find((b) =>
        String(b.props.title || '').includes('(3)'),
      );
      expect(confirmBtn).toBeTruthy();

      await act(async () => {
        await confirmBtn.props.onPress();
      });
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onConfirm.mock.calls[0][0]).toHaveLength(3);
    } finally {
      if (tree) await act(async () => tree.unmount());
      jest.useRealTimers();
    }
  });
});
