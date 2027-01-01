jest.mock('react-native', () => {
  const RN = jest.requireActual('react-native');
  return {
    Platform: { ...RN.Platform, OS: 'android', Version: 35, select: (obj) => obj.android ?? obj.default },
    StyleSheet: RN.StyleSheet,
    Animated: RN.Animated,
    Easing: RN.Easing,
    PanResponder: { create: () => ({ panHandlers: {} }) },
    processColor: RN.processColor || ((c) => c),
    Dimensions: RN.Dimensions || { get: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }) },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
    View: 'View',
    Text: 'Text',
    Modal: 'Modal',
    StatusBar: 'StatusBar',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Pressable: 'Pressable',
    ScrollView: 'ScrollView',
    FlatList: 'FlatList',
    Switch: 'Switch',
    RefreshControl: 'RefreshControl',
    TextInput: 'TextInput',
    ActivityIndicator: 'ActivityIndicator',
    Alert: { alert: jest.fn() },
    Share: { share: jest.fn().mockResolvedValue({ action: 'sharedAction' }) },
    BackHandler: {
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    NativeEventEmitter: jest.fn(() => ({
      addListener: jest.fn(() => ({ remove: jest.fn() })),
    })),
    NativeModules: {
      VibeSyncMedia: {
        setFullscreenMode: jest.fn().mockResolvedValue(true),
      },
      VibeSyncQrScanner: {
        scanQrCode: jest.fn(),
      },
      VibeSyncNearby: {
        getCapabilities: jest.fn().mockResolvedValue({ supported: true }),
        startHost: jest.fn(),
        stopHost: jest.fn().mockResolvedValue(true),
        startDiscovery: jest.fn().mockResolvedValue(true),
        stopDiscovery: jest.fn().mockResolvedValue(true),
        addMediaItems: jest.fn(),
        selectMediaItem: jest.fn(),
        removeMediaItem: jest.fn(),
        clearMediaQueue: jest.fn(),
        updatePlayback: jest.fn().mockResolvedValue({ ok: true }),
        getHostSession: jest.fn(),
        verifyHostProof: jest.fn(),
      },
    },
  };
});

jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return {
    DefaultTheme: { colors: {} },
    useFocusEffect: (cb) => {
      const ref = React.useRef(cb);
      ref.current = cb;
      React.useEffect(() => ref.current(), []);
    },
  };
});

jest.mock('@react-native-community/slider', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props) => React.createElement('Slider', props),
  };
});

jest.mock('react-native-video', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: React.forwardRef((props, ref) => {
      React.useImperativeHandle(ref, () => ({ seek: jest.fn() }));
      return React.createElement('Video', props);
    }),
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const stub = (name) => (props) => React.createElement(name, props, props.children);
  return {
    __esModule: true,
    default: stub('Svg'),
    Defs: stub('Defs'),
    LinearGradient: stub('LinearGradient'),
    Rect: stub('Rect'),
    Stop: stub('Stop'),
    Path: stub('Path'),
    Circle: stub('Circle'),
  };
});

jest.mock('react-native-qrcode-svg', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props) => React.createElement('QRCodeSvg', props),
  };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    SafeAreaInsetsContext: React.createContext(insets),
    SafeAreaView: (props) => React.createElement('SafeAreaView', props, props.children),
    useSafeAreaInsets: () => insets,
  };
});

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@react-native-documents/picker', () => ({
  pick: jest.fn().mockResolvedValue([]),
  types: { audio: 'audio/*', video: 'video/*' },
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  isErrorWithCode: (err, code) => err?.code === code,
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
    Dot: (props) => React.createElement('Dot', props),
    Waveform: (props) => React.createElement('Waveform', props),
  };
});

const mockShowToast = jest.fn();
jest.mock('../src/components/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', name: 'Alex' } }),
}));

jest.mock('../src/context/RoomContext', () => ({
  useRoom: () => ({ room: null, joined: false }),
}));

const mockPeerFoundHandlers = new Set();
jest.mock('../src/services/nearby', () => {
  const actual = jest.requireActual('../src/services/nearby');
  return {
    ...actual,
    subscribePeerFound: jest.fn((cb) => {
      mockPeerFoundHandlers.add(cb);
      return () => mockPeerFoundHandlers.delete(cb);
    }),
    subscribePeerLost: jest.fn(() => () => {}),
    subscribeScanState: jest.fn(() => () => {}),
    subscribeHostState: jest.fn(() => () => {}),
  };
});

import React from 'react';
import { NativeModules, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { pick } from '@react-native-documents/picker';
import { colors } from '../src/theme';
import Sheet from '../src/components/Sheet';
import NearbyScreen from '../src/screens/NearbyScreen';
import {
  createNearbyRoomQr,
  createOnlineRoomQr,
  parseRoomQrPayload,
  scanRoomQrCode,
} from '../src/utils/qrPayloads';

global.IS_REACT_ACT_ENVIRONMENT = true;

function findTextNodes(root) {
  return root.findAllByType('AppText').map((n) => {
    const ch = n.props.children;
    return Array.isArray(ch) ? ch.join('') : String(ch ?? '');
  });
}

describe('Priority 3, 4, 5, 6 & 7: Opaque Popups, Online/Offline QR, Nearby Join, Offline Controls & Queue Add', () => {
  let activeTree = null;

  beforeEach(() => {
    jest.useFakeTimers();
    mockPeerFoundHandlers.clear();
    mockShowToast.mockClear();
    global.fetch = jest.fn();
    NativeModules.VibeSyncQrScanner.scanQrCode.mockReset();
    NativeModules.VibeSyncMedia.setFullscreenMode.mockClear();
    NativeModules.VibeSyncNearby.startHost.mockReset();
    NativeModules.VibeSyncNearby.addMediaItems.mockReset();
    NativeModules.VibeSyncNearby.clearMediaQueue.mockReset();
    pick.mockReset();
  });

  afterEach(async () => {
    if (activeTree) {
      await act(async () => activeTree.unmount());
      activeTree = null;
    }
    jest.useRealTimers();
  });

  test('Priority 5: modal popup & Sheet surfaces are opaque (prevent underlying bleed-through)', async () => {
    expect(colors.modalSurface).toBe('#121318');
    expect(colors.modalCard).toBe('#1A1C23');
    expect(colors.modalSurface.startsWith('#')).toBe(true);

    await act(async () => {
      activeTree = renderer.create(
        <Sheet visible title="Add songs">
          <></>
        </Sheet>,
      );
    });

    const pressables = activeTree.root.findAllByType('Pressable');
    const sheetSurface = pressables.find((p) => {
      const flat = StyleSheet.flatten(p.props.style);
      return flat && flat.backgroundColor === colors.modalSurface;
    });
    expect(sheetSurface).toBeTruthy();
  });

  test('Priority 6: token-free QR generation, expiry validation, LAN enforcement & secret rejection', async () => {
    const fixedNow = 1_800_000_000_000;
    const onlineQr = createOnlineRoomQr('abc2345', { now: fixedNow, expiresInMs: 600_000 });
    expect(onlineQr).toContain('ABC2345');
    expect(onlineQr.toLowerCase()).not.toContain('bearer');
    expect(onlineQr.toLowerCase()).not.toContain('password');

    const parsedOnline = parseRoomQrPayload(onlineQr, { now: fixedNow + 1000 });
    expect(parsedOnline).toMatchObject({
      valid: true,
      kind: 'online',
      roomCode: 'ABC2345',
      expired: false,
    });

    // Expired online QR
    expect(parseRoomQrPayload(onlineQr, { now: fixedNow + 700_000 })).toMatchObject({
      valid: false,
      kind: 'online',
      errorCode: 'QR_EXPIRED',
      expired: true,
    });

    // Plain 7-char code accepted
    expect(parseRoomQrPayload('xyz9876')).toMatchObject({
      valid: true,
      kind: 'online',
      roomCode: 'XYZ9876',
    });

    // Nearby QR generation & parsing
    const nearbyQr = createNearbyRoomQr(
      { code: 'wxyz', baseUrl: '192.168.1.42:8787', name: 'Rooftop Mix' },
      { now: fixedNow, expiresInMs: 300_000 },
    );
    expect(nearbyQr).toContain('vibesync://nearby?');
    expect(nearbyQr).not.toContain('token=');

    const parsedNearby = parseRoomQrPayload(nearbyQr, { now: fixedNow + 1000 });
    expect(parsedNearby).toMatchObject({
      valid: true,
      kind: 'nearby',
      code: 'WXYZ',
      baseUrl: 'http://192.168.1.42:8787',
      name: 'Rooftop Mix',
      expired: false,
    });

    // Expired nearby QR rejected
    expect(parseRoomQrPayload(nearbyQr, { now: fixedNow + 400_000 })).toMatchObject({
      valid: false,
      kind: 'nearby',
      errorCode: 'QR_EXPIRED',
      expired: true,
    });

    // Public/routable IP inside nearby QR rejected
    expect(
      parseRoomQrPayload('vibesync://nearby?code=ABCD&addr=http%3A%2F%2F8.8.8.8%3A8787'),
    ).toMatchObject({ valid: false, errorCode: 'QR_INVALID' });

    // Smuggled credentials rejected
    expect(
      parseRoomQrPayload('vibesync://room/ABC2345?token=secret-jwt'),
    ).toMatchObject({ valid: false, errorCode: 'QR_INVALID' });
    expect(
      parseRoomQrPayload('https://user:pass@vibesync.app/r/ABC2345'),
    ).toMatchObject({ valid: false, errorCode: 'QR_INVALID' });
    expect(parseRoomQrPayload('not-a-room')).toMatchObject({
      valid: false,
      errorCode: 'QR_INVALID',
    });

    // Scanner invocation delegates to native module cleanly
    NativeModules.VibeSyncQrScanner.scanQrCode.mockResolvedValueOnce({
      rawValue: onlineQr,
      format: 'QR_CODE',
    });
    const scanRes = await scanRoomQrCode({ title: 'Scan' });
    expect(scanRes.rawValue).toBe(onlineQr);
  });

  test('Priority 7: tapping discovered nearby room opens modal, verifies host via fetchNearbyInfo, and joins session', async () => {
    const liveSession = {
      code: 'SYNC',
      name: 'Garden Session',
      members: [
        { id: 'host-1', name: 'Sam', isHost: true },
        { id: 'guest-1', name: 'Alex', isHost: false },
      ],
      queue: [{ id: 't1', title: 'Track 1', type: 'audio', url: '/vibesync/media?id=t1', durationMs: 120000 }],
      media: { id: 't1', title: 'Track 1', type: 'audio', url: '/vibesync/media?id=t1', durationMs: 120000 },
      playback: { status: 'paused', positionMs: 0, rate: 1, updatedAt: Date.now() },
      messages: [],
    };

    global.fetch.mockImplementation(async (url) => {
      if (String(url).endsWith('/vibesync/info')) {
        return {
          ok: true,
          json: async () => ({
            code: 'SYNC',
            name: 'Garden Session',
            memberCount: 1,
          }),
        };
      }
      if (String(url).endsWith('/vibesync/join')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            token: 'guest-local-token',
            memberId: 'guest-1',
            recoveryKey: 'rk-1',
            serverNow: Date.now(),
            session: liveSession,
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ serverNow: Date.now(), session: liveSession }),
      };
    });

    const navigation = { setParams: jest.fn(), navigate: jest.fn() };
    await act(async () => {
      activeTree = renderer.create(<NearbyScreen navigation={navigation} route={{ params: {} }} />);
    });

    // Simulate Bluetooth LE peer discovery event with missing display name (resolved via /info probe)
    await act(async () => {
      mockPeerFoundHandlers.forEach((cb) =>
        cb({
          id: 'AA:BB:CC:DD:EE:FF',
          code: 'SYNC',
          baseUrl: 'http://192.168.43.1:8787',
          rssi: -52,
        }),
      );
    });

    const peerBtn = activeTree.root.findByProps({ accessibilityLabel: 'Join nearby room SYNC' });
    await act(async () => {
      await peerBtn.props.onPress();
    });

    // Should now be inside the active guest local session
    const texts = JSON.stringify(findTextNodes(activeTree.root));
    expect(texts).toContain('NEARBY · JOINED');
    expect(texts).toContain('Garden Session');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://192.168.43.1:8787/vibesync/join',
      expect.any(Object),
    );
  });

  test('Priority 3, 4 & 6B: active offline room supports adding multiple songs after creation, clearing upcoming queue, fullscreen, volume, speed & QR', async () => {
    const t1 = {
      id: 'trk-1',
      title: 'Clip One',
      type: 'video',
      url: '/vibesync/media?id=trk-1',
      durationMs: 180000,
    };
    const t2 = {
      id: 'trk-2',
      title: 'Song Two',
      type: 'audio',
      url: '/vibesync/media?id=trk-2',
      durationMs: 210000,
    };
    const t3 = {
      id: 'trk-3',
      title: 'Song Three',
      type: 'audio',
      url: '/vibesync/media?id=trk-3',
      durationMs: 195000,
    };

    const initialSession = {
      code: 'ROOM',
      name: 'Bus Ride',
      members: [{ id: 'host', name: 'Alex', isHost: true }],
      queue: [t1],
      activeMediaIndex: 0,
      media: t1,
      playback: { status: 'playing', positionMs: 4000, rate: 1, updatedAt: Date.now() },
      messages: [],
    };
    const expandedSession = { ...initialSession, queue: [t1, t2, t3] };
    const clearedSession = { ...initialSession, queue: [t1] };

    NativeModules.VibeSyncNearby.startHost.mockResolvedValue({
      code: 'ROOM',
      baseUrl: 'http://192.168.1.10:8787',
      token: 'host-token',
      port: 8787,
      serverNow: Date.now(),
      session: initialSession,
    });
    NativeModules.VibeSyncNearby.getHostSession.mockResolvedValue(initialSession);
    NativeModules.VibeSyncNearby.addMediaItems.mockResolvedValue({
      ok: true,
      addedCount: 2,
      skippedCount: 0,
      session: expandedSession,
    });
    NativeModules.VibeSyncNearby.clearMediaQueue.mockResolvedValue({
      ok: true,
      session: clearedSession,
    });

    pick
      .mockResolvedValueOnce([
        { uri: 'file:///storage/emulated/0/Movies/one.mp4', name: 'one.mp4', type: 'video/mp4' },
      ])
      .mockResolvedValueOnce([
        { uri: 'file:///storage/emulated/0/Music/two.mp3', name: 'two.mp3', type: 'audio/mpeg' },
        { uri: 'file:///storage/emulated/0/Music/three.mp3', name: 'three.mp3', type: 'audio/mpeg' },
      ]);

    const navigation = { setParams: jest.fn(), navigate: jest.fn() };
    await act(async () => {
      activeTree = renderer.create(
        <NearbyScreen
          navigation={navigation}
          route={{
            params: {
              hostConfig: {
                name: 'Bus Ride',
              },
            },
          }}
        />,
      );
    });

    // Pick initial video file cleanly before hosting
    const setupPickBtn = activeTree.root.findByProps({ title: 'Open System File Picker (Multi-Select)' });
    await act(async () => {
      await setupPickBtn.props.onPress();
    });

    // Host starts offline room with 1 queued file
    const startBtn = activeTree.root.findByProps({ title: 'Start nearby room (1)' });
    await act(async () => {
      await startBtn.props.onPress();
    });

    // Verify fullscreen toggles natively and Video keeps same source/key without reloading
    const videoBefore = activeTree.root.findByType('Video');
    const sourceBefore = videoBefore.props.source;
    const fsBtn = activeTree.root.findByProps({ accessibilityLabel: 'Toggle fullscreen video' });
    await act(async () => {
      fsBtn.props.onPress();
    });
    expect(NativeModules.VibeSyncMedia.setFullscreenMode).toHaveBeenCalledWith(true);
    expect(activeTree.root.findByType('Video').props.source).toBe(sourceBefore);

    // Exit fullscreen cleanly
    const exitFsButtons = activeTree.root.findAllByProps({ accessibilityLabel: 'Exit fullscreen' });
    expect(exitFsButtons.length).toBeGreaterThanOrEqual(1);
    await act(async () => {
      exitFsButtons[0].props.onPress();
    });
    expect(NativeModules.VibeSyncMedia.setFullscreenMode).toHaveBeenCalledWith(false);

    // Open "+ ADD" quick pill while room is active and multi-select 2 more tracks via Files picker
    await act(async () => {
      activeTree.root.findByProps({ accessibilityLabel: 'Add songs to nearby queue' }).props.onPress();
    });
    const pickerBtn = activeTree.root.findByProps({ title: 'Multi-Select from Files App' });
    await act(async () => {
      await pickerBtn.props.onPress();
    });
    expect(NativeModules.VibeSyncNearby.addMediaItems).toHaveBeenCalledTimes(1);
    const expandedText = findTextNodes(activeTree.root).join(' | ');
    expect(expandedText).toContain('QUEUE 3');
    expect(expandedText).toContain('Nearby Queue (3)');
    expect(expandedText).toContain('Song Two');
    expect(expandedText).toContain('Song Three');

    // Clear upcoming tracks without interrupting current active track
    const clearUpcomingBtn = activeTree.root.findByProps({
      accessibilityLabel: 'Clear upcoming queue',
    });
    expect(clearUpcomingBtn).toBeTruthy();
    await act(async () => {
      await clearUpcomingBtn.props.onPress();
    });
    expect(NativeModules.VibeSyncNearby.clearMediaQueue).toHaveBeenCalledTimes(1);
    expect(findTextNodes(activeTree.root).join(' | ')).toContain('QUEUE 1');

    // Open offline QR Code sheet cleanly
    await act(async () => {
      activeTree.root.findByProps({ accessibilityLabel: 'Show nearby room QR' }).props.onPress();
    });
    const qrSvg = activeTree.root.findByType('QRCodeSvg');
    expect(qrSvg.props.value).toContain('vibesync://nearby?v=1&code=ROOM');
  });
});
