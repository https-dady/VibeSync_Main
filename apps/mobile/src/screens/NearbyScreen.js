import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import Video from 'react-native-video';
import { useFocusEffect } from '@react-navigation/native';
import { colors, radius, spacing, typography } from '../theme';
import Screen from '../components/Screen';
import AppText from '../components/AppText';
import Avatar from '../components/Avatar';
import Badge from '../components/Badge';
import Button from '../components/Button';
import Card from '../components/Card';
import Icon, { Dot, Waveform } from '../components/Icon';
import Input from '../components/Input';
import LocalMediaBrowser from '../components/LocalMediaBrowser';
import PlaybackScrubber from '../components/PlaybackScrubber';
import QRShareCard from '../components/QRShareCard';
import SegmentedControl from '../components/SegmentedControl';
import Sheet from '../components/Sheet';
import VideoControlsOverlay, {
  RESIZE_MODES,
  SPEED_OPTIONS,
} from '../components/VideoControlsOverlay';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { useRoom } from '../context/RoomContext';
import {
  addMediaItems,
  clearMediaQueue,
  expectedNearbyPosition,
  fetchNearbyInfo,
  fetchNearbySession,
  getCapabilities,
  getHostSession,
  joinNearbyRoom,
  leaveNearbyRoom,
  nearbyMediaUrl,
  newNearbyRequestId,
  moderateNearbyRoom,
  normalizeNearbyAddress,
  removeMediaItem,
  selectMediaItem,
  sendNearbyMessage,
  startDiscovery,
  startHost,
  stopDiscovery,
  stopHost,
  subscribeHostState,
  subscribePeerFound,
  subscribePeerLost,
  subscribeScanState,
  updatePlayback,
  verifyNearbyHost,
} from '../services/nearby';
import {
  guessLocalMimeType,
  loadSavedOfflineQueue,
  mergeSelectedMedia,
  pickMultipleMediaFiles,
  saveOfflineQueue,
} from '../services/localMedia';
import { ClockSync } from '../sync/ClockSync';
import { decideCorrection } from '../sync/PlaybackSync';
import { formatBytes, formatClockTime, readableFileName } from '../utils/format';
import {
  createNearbyRoomQr,
  parseRoomQrPayload,
  scanRoomQrCode,
} from '../utils/qrPayloads';

function ConnectionRow({ icon, label, value, tone = 'default' }) {
  return (
    <View style={styles.connectionRow}>
      <Icon name={icon} size={15} color={tone === 'orange' ? colors.orange : colors.yellow} />
      <AppText variant="micro" color={colors.textMuted} style={styles.connectionLabel}>
        {label.toUpperCase()}
      </AppText>
      <AppText variant="caption" color={colors.offWhite} numberOfLines={1} style={styles.connectionValue}>
        {value}
      </AppText>
    </View>
  );
}

export default function NearbyScreen({ navigation, route }) {
  const { user } = useAuth();
  const { room, joined } = useRoom();
  const { showToast } = useToast();
  const hostConfig = route.params?.hostConfig || null;
  const preferredType = user?.settings?.preferredMediaType || 'video';

  const [capabilities, setCapabilities] = useState(null);
  const [setupTab, setSetupTab] = useState(hostConfig ? 'host' : 'join');
  const [role, setRole] = useState(null);
  const [session, setSession] = useState(null);
  const [connection, setConnection] = useState(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [hostName, setHostName] = useState(
    hostConfig?.name || `${user?.name?.split(' ')[0] || 'My'}’s nearby room`,
  );
  const [mediaQueue, setMediaQueue] = useState([]);
  const [setupBrowserOpen, setSetupBrowserOpen] = useState(false);
  const [queueSheetOpen, setQueueSheetOpen] = useState(false);
  const [queueSheetTab, setQueueSheetTab] = useState('list');
  const [addingQueueMedia, setAddingQueueMedia] = useState(false);
  const [starting, setStarting] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [peers, setPeers] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [joinTarget, setJoinTarget] = useState(null);
  const [joinName, setJoinName] = useState(user?.name || 'Guest');
  const [joining, setJoining] = useState(false);
  const [manualAddress, setManualAddress] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState('');
  const [playerPaused, setPlayerPaused] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [playerState, setPlayerState] = useState('Loading');
  const [playerLoaded, setPlayerLoaded] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [resizeMode, setResizeMode] = useState('contain');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [inlinePopover, setInlinePopover] = useState(null);
  const [qrSheetOpen, setQrSheetOpen] = useState(false);
  const [scanningQr, setScanningQr] = useState(false);
  const [probingPeer, setProbingPeer] = useState(false);
  const [chatText, setChatText] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingMessage, setPendingMessage] = useState(null);
  const [notice, setNotice] = useState('');
  const [hostWarning, setHostWarning] = useState('');
  const [bleWarning, setBleWarning] = useState('');
  const [leaving, setLeaving] = useState(false);
  const playerRef = useRef(null);
  const scrubberRef = useRef(null);
  const overlayRef = useRef(null);
  const hideControlsTimer = useRef(null);
  const playbackRateRef = useRef(1);
  playbackRateRef.current = playbackRate;
  const mediaNative = NativeModules.VibeSyncMedia || null;
  const durationRef = useRef(0);
  const clockOffsetRef = useRef(0);
  clockOffsetRef.current = clockOffset;
  const hostMediaUrisRef = useRef(new Map());
  const roleRef = useRef(null);
  const guestRef = useRef(null);
  const heartbeatRef = useRef(0);
  const lastCorrectionRef = useRef(0);
  const guestPositionRef = useRef(0);
  const prevGuestSyncRef = useRef({ status: null, mediaId: null });
  const peersRef = useRef(new Map());
  const sessionRef = useRef(null);
  const hostRefreshRef = useRef(false);
  const guestRefreshRef = useRef(false);
  const clockRef = useRef(new ClockSync());
  const playerLoadedRef = useRef(false);
  const bufferingRef = useRef(false);
  const recoveryRef = useRef({ attempts: 0, nextAt: 0 });
  const scanDeadlineRef = useRef(null);
  const previewPendingRef = useRef(new Set());
  const recoverScanRef = useRef(false);
  const recoveryProofRef = useRef(false);

  useEffect(() => {
    let active = true;
    loadSavedOfflineQueue().then((saved) => {
      if (active && saved.length > 0) {
        setMediaQueue((prev) => (prev.length > 0 ? prev : saved));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    roleRef.current = role;
  }, [role]);
  useEffect(() => {
    guestRef.current = connection;
  }, [connection]);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  useEffect(() => {
    let mounted = true;
    getCapabilities().then((value) => {
      if (mounted) setCapabilities(value);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const offFound = subscribePeerFound((peer) => {
      if (!peer?.baseUrl) return;
      const peerKey = peer.code
        ? `code:${String(peer.code).toUpperCase()}`
        : peer.id || `${peer.baseUrl}-${peer.code || ''}`;
      const prior = peersRef.current.get(peerKey);
      const next = {
        ...prior,
        ...peer,
        id: peer.id || peerKey,
        peerKey,
        baseUrl: peer.baseUrl || `http://${peer.address}:${peer.port}`,
        lastSeen: Date.now(),
      };
      peersRef.current.set(peerKey, next);
      setPeers([...peersRef.current.values()]);
      const active = guestRef.current;
      if (roleRef.current === 'guest' && active?.recoveryKey && active.code === next.code &&
          active.baseUrl !== next.baseUrl && !recoveryProofRef.current) {
        recoveryProofRef.current = true;
        verifyNearbyHost(next.baseUrl, active.recoveryKey).then((verified) => {
          if (verified && guestRef.current?.token === active.token) {
            const recovered = { ...active, baseUrl: next.baseUrl };
            guestRef.current = recovered;
            setConnection(recovered);
            clockRef.current.reset();
            recoveryRef.current = { attempts: 0, nextAt: 0 };
          }
        }).catch(() => {}).finally(() => { recoveryProofRef.current = false; });
      }
      if (!previewPendingRef.current.has(peerKey) && previewPendingRef.current.size < 4 &&
          !peersRef.current.get(peerKey)?.name) {
        previewPendingRef.current.add(peerKey);
        fetchNearbyInfo(next.baseUrl).then((info) => {
          const current = peersRef.current.get(peerKey);
          if (current && (!current.code || info.code === current.code)) {
            peersRef.current.set(peerKey, { ...current, ...info, id: current.id, peerKey });
            setPeers([...peersRef.current.values()]);
          }
        }).catch(() => {}).finally(() => previewPendingRef.current.delete(peerKey));
      }
    });
    const offLost = subscribePeerLost((peer) => {
      if (!peer?.id && !peer?.code) return;
      const codeKey = peer.code ? `code:${String(peer.code).toUpperCase()}` : null;
      let removed = false;
      if (codeKey && peersRef.current.has(codeKey)) {
        const existing = peersRef.current.get(codeKey);
        if (!peer.id || existing?.id === peer.id) {
          peersRef.current.delete(codeKey);
          removed = true;
        }
      } else if (peer.id && peersRef.current.delete(peer.id)) {
        removed = true;
      }
      if (removed) setPeers([...peersRef.current.values()]);
    });
    const offState = subscribeScanState((state) => {
      setScanning(Boolean(state?.scanning));
      if (state?.error) setScanError(state.error);
    });
    const offHost = subscribeHostState((state) => {
      if (!state?.active) {
        setBleWarning('');
        return;
      }
      setBleWarning(state.error ? String(state.error) : '');
      if (state.baseUrl) setConnection((current) => current ? { ...current, baseUrl: state.baseUrl } : current);
    });
    return () => {
      offFound();
      offLost();
      offState();
      offHost();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const cutoff = Date.now() - 15000;
      let changed = false;
      for (const [id, peer] of peersRef.current) {
        if ((peer.lastSeen || 0) < cutoff) {
          peersRef.current.delete(id);
          changed = true;
        }
      }
      if (changed) setPeers([...peersRef.current.values()]);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!role && setupTab === 'join' && capabilities?.supported) {
        startDiscovery(user?.name || '').catch((error) => setScanError(error.message));
        scanDeadlineRef.current = setTimeout(() => {
          stopDiscovery().catch(() => {});
          setScanning(false);
          if (!peersRef.current.size) setScanError('No host found after 30 seconds. Keep the host app open, allow Bluetooth, or use its local address and room code.');
        }, 30000);
      }
      return () => {
        clearTimeout(scanDeadlineRef.current);
        stopDiscovery().catch(() => {});
      };
    }, [capabilities?.supported, role, setupTab, user?.name]),
  );

  useEffect(
    () => () => {
      stopDiscovery().catch(() => {});
      if (roleRef.current === 'guest' && guestRef.current) {
        leaveNearbyRoom(guestRef.current.baseUrl, guestRef.current.token).catch(() => {});
      }
      if (roleRef.current === 'host') {
        stopHost().catch(() => {});
      }
    },
    [],
  );

  const refreshHost = useCallback(async () => {
    if (hostRefreshRef.current) return null;
    hostRefreshRef.current = true;
    try {
      const result = await getHostSession();
      if (result?.session) {
        setSession(result.session);
        setClockOffset(Number(result.serverNow || Date.now()) - Date.now());
        if (result.baseUrl) setConnection((current) => current ? { ...current, baseUrl: result.baseUrl } : current);
      }
      return result;
    } catch (error) {
      setNotice(error?.message || 'Could not read the local session');
      return null;
    } finally {
      hostRefreshRef.current = false;
    }
  }, []);

  const refreshGuest = useCallback(async () => {
    const active = guestRef.current;
    if (!active || guestRefreshRef.current || Date.now() < recoveryRef.current.nextAt) return null;
    guestRefreshRef.current = true;
    try {
      const result = await fetchNearbySession(active.baseUrl, active.token);
      if (guestRef.current?.token !== active.token) return null;
      const sample = clockRef.current.addSample({ t0: result.sentAt, t2: result.receivedAt, serverTime: Number(result.serverNow) });
      if (Number(result.session?.revision) < Number(sessionRef.current?.revision || 0)) return null;
      setSession(result.session);
      setClockOffset(sample?.offsetMs ?? result.offsetMs ?? 0);
      recoveryRef.current = { attempts: 0, nextAt: 0 };
      if (recoverScanRef.current) {
        recoverScanRef.current = false;
        stopDiscovery().catch(() => {});
      }
      setNotice('');
      return result;
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        recoveryRef.current = { attempts: 0, nextAt: Infinity };
        setPlayerPaused(true);
        setPlayerState('Failed');
        setNotice('Your local session expired or the host removed you. Leave this room and rejoin to continue.');
        stopDiscovery().catch(() => {});
        return null;
      }
      const attempts = recoveryRef.current.attempts + 1;
      recoveryRef.current = { attempts, nextAt: Date.now() + Math.min(6000, 500 * 2 ** Math.min(attempts, 4)) + Math.random() * 300 };
      setPlayerState('Reconnecting');
      if (!recoverScanRef.current) {
        recoverScanRef.current = true;
        startDiscovery().catch(() => {});
      }
      setNotice(error?.message || 'The nearby room is unreachable');
      return null;
    } finally {
      guestRefreshRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (role === 'host') {
      const timer = setInterval(refreshHost, 1500);
      return () => clearInterval(timer);
    }
    if (role === 'guest') {
      const timer = setInterval(refreshGuest, 600);
      return () => clearInterval(timer);
    }
    return undefined;
  }, [role, refreshGuest, refreshHost]);

  const syncPlaybackStatus = session?.playback?.status || null;
  const syncPlaybackPosMs = session?.playback?.positionMs ?? null;
  const syncPlaybackRate = session?.playback?.rate ?? 1;
  const syncPlaybackUpdatedAt = session?.playback?.updatedAt ?? null;
  const syncMediaId = session?.media?.id || null;

  useEffect(() => {
    if (!syncPlaybackStatus) return undefined;
    const playbackSnapshot = {
      status: syncPlaybackStatus,
      positionMs: syncPlaybackPosMs,
      rate: syncPlaybackRate,
      updatedAt: syncPlaybackUpdatedAt,
    };
    const offset = clockOffsetRef.current;
    const untilStart =
      syncPlaybackStatus === 'playing'
        ? Number(syncPlaybackUpdatedAt) - (Date.now() + offset)
        : 0;
    setPlayerPaused(syncPlaybackStatus !== 'playing' || untilStart > 0);
    const startTimer =
      untilStart > 0 ? setTimeout(() => setPlayerPaused(false), untilStart) : null;

    if (role === 'host') {
      const targetRate = Number(syncPlaybackRate) || 1;
      setPlaybackRate(targetRate);
      setPlayerState(
        untilStart > 0
          ? 'Synchronizing'
          : bufferingRef.current
            ? 'Buffering'
            : !playerLoadedRef.current
              ? 'Loading'
              : syncPlaybackStatus === 'playing'
                ? 'Playing'
                : 'Paused',
      );
      if (syncPlaybackStatus !== 'playing') {
        const anchorPos = Number(syncPlaybackPosMs) || 0;
        guestPositionRef.current = anchorPos;
        scrubberRef.current?.setPosition(anchorPos);
        overlayRef.current?.setProgress(anchorPos, durationRef.current || undefined);
      }
    } else if (role === 'guest') {
      const expected = expectedNearbyPosition(playbackSnapshot, Date.now(), offset);
      const correction = decideCorrection({
        currentPositionMs: guestPositionRef.current,
        targetPositionMs: expected,
        playing: syncPlaybackStatus === 'playing',
        rate: syncPlaybackRate,
        loaded: playerLoadedRef.current,
        buffering: bufferingRef.current,
      });
      setPlaybackRate(correction.rate);
      const prev = prevGuestSyncRef.current;
      const isTransition =
        prev.status !== syncPlaybackStatus || prev.mediaId !== syncMediaId;
      prevGuestSyncRef.current = { status: syncPlaybackStatus, mediaId: syncMediaId };

      const pausedSeek =
        syncPlaybackStatus !== 'playing' &&
        Math.abs(guestPositionRef.current - expected) > 250;
      const cooledDown = Date.now() - lastCorrectionRef.current >= 5000;

      if (
        playerLoadedRef.current &&
        !bufferingRef.current &&
        (pausedSeek || (correction.type === 'seek' && (isTransition || cooledDown)))
      ) {
        playerRef.current?.seek(expected / 1000);
        guestPositionRef.current = expected;
        scrubberRef.current?.setPosition(expected);
        overlayRef.current?.setProgress(expected, durationRef.current || undefined);
        lastCorrectionRef.current = Date.now();
      }
      if (syncPlaybackStatus !== 'playing') {
        scrubberRef.current?.setPosition(expected);
        overlayRef.current?.setProgress(expected, durationRef.current || undefined);
      }
      setPlayerState(
        bufferingRef.current
          ? 'Buffering'
          : !playerLoadedRef.current
            ? 'Loading'
            : correction.type === 'none'
              ? syncPlaybackStatus === 'playing'
                ? 'Playing'
                : 'Paused'
              : 'Synchronizing',
      );
    }
    return () => {
      if (startTimer) clearTimeout(startTimer);
    };
  }, [syncMediaId, syncPlaybackPosMs, syncPlaybackRate, syncPlaybackStatus, syncPlaybackUpdatedAt, role]);

  useEffect(() => {
    if (!syncMediaId) return;
    const nextDur = Number(sessionRef.current?.media?.durationMs) || 0;
    durationRef.current = nextDur;
    scrubberRef.current?.setDuration(nextDur);
    overlayRef.current?.reset();
    if (nextDur > 0) overlayRef.current?.setProgress(0, nextDur);
  }, [syncMediaId]);

  const updateOfflineSetupQueue = useCallback((nextItems) => {
    setMediaQueue(nextItems);
    saveOfflineQueue(nextItems);
  }, []);

  const pickMedia = async () => {
    try {
      const result = await pickMultipleMediaFiles();
      if (result.canceled) return;
      if (result.invalidFiles.length > 0) {
        showToast(
          `Skipped ${result.invalidFiles.length} empty or invalid file(s)`,
          'default',
        );
      }
      if (result.items.length > 0) {
        const merged = mergeSelectedMedia(mediaQueue, result.items);
        updateOfflineSetupQueue(merged);
        setSetupError('');
        showToast(
          result.items.length === 1
            ? `Added ${result.items[0].title}`
            : `Added ${result.items.length} files (${merged.length} in queue)`,
          'success',
        );
      }
    } catch (caught) {
      showToast(caught?.message || 'Could not select media files', 'error');
    }
  };

  const handleConfirmSetupBrowser = async (selected) => {
    const merged = mergeSelectedMedia(mediaQueue, selected);
    updateOfflineSetupQueue(merged);
    setSetupBrowserOpen(false);
    setSetupError('');
    showToast(`${merged.length} track${merged.length === 1 ? '' : 's'} queued`, 'success');
  };

  const handleAddActiveQueueMedia = async (selected) => {
    if (!selected?.length) return;
    setAddingQueueMedia(true);
    try {
      const payload = selected.map((item) => ({
        path: item.uri,
        title: readableFileName(item.name) || item.title,
        mediaType: item.mediaType || 'video',
        mimeType: guessLocalMimeType(item, item.mediaType),
        durationMs: item.durationMs || 0,
      }));
      const prevLen = (session?.queue || []).length;
      const result = await addMediaItems(payload);
      if (result?.session?.queue) {
        const addedSlice = result.session.queue.slice(prevLen);
        addedSlice.forEach((queuedItem, idx) => {
          if (selected[idx]?.uri) {
            hostMediaUrisRef.current.set(queuedItem.id, selected[idx].uri);
          }
        });
        setSession(result.session);
      }
      setQueueSheetTab('list');
      showToast(
        result?.skippedCount
          ? `Added ${result.addedCount}; ${result.skippedCount} file(s) unavailable`
          : `Added ${result?.addedCount || selected.length} track(s) to room queue`,
        'success',
      );
    } catch (caught) {
      showToast(caught?.message || 'Could not add media to queue', 'error');
    } finally {
      setAddingQueueMedia(false);
    }
  };

  const handleAddFilesSystemPickerActive = async () => {
    try {
      const result = await pickMultipleMediaFiles();
      if (result.canceled) return;
      if (result.invalidFiles?.length > 0) {
        showToast(
          `Skipped ${result.invalidFiles.length} empty or invalid file(s)`,
          'default',
        );
      }
      if (!result.items?.length) {
        showToast('No supported audio or video files selected.', 'error');
        return;
      }
      await handleAddActiveQueueMedia(result.items);
    } catch (caught) {
      showToast(caught?.message || 'Could not pick media files', 'error');
    }
  };

  const handleSelectTrack = async (itemId) => {
    if (role !== 'host') return;
    try {
      playerLoadedRef.current = false;
      setPlayerLoaded(false);
      setIsBuffering(false);
      durationRef.current = 0;
      overlayRef.current?.reset();
      scrubberRef.current?.setDuration(0);
      scrubberRef.current?.setPosition(0);
      const res = await selectMediaItem(itemId, { autoplay: !playerPaused });
      if (res?.session) setSession(res.session);
      guestPositionRef.current = 0;
      setQueueSheetOpen(false);
    } catch (caught) {
      showToast(caught?.message || 'Could not switch track', 'error');
    }
  };

  const stepQueue = async (direction) => {
    if (role !== 'host') return;
    const queue = session?.queue || [];
    if (queue.length < 2) return;
    const idx = Math.max(0, Number(session?.activeMediaIndex) || 0);
    const nextIdx = (idx + (direction >= 0 ? 1 : -1) + queue.length) % queue.length;
    const target = queue[nextIdx];
    if (target?.id) await handleSelectTrack(target.id);
  };

  const handleRemoveTrack = async (itemId) => {
    if (role !== 'host') return;
    try {
      const res = await removeMediaItem(itemId);
      hostMediaUrisRef.current.delete(itemId);
      if (res?.session) setSession(res.session);
    } catch (caught) {
      showToast(caught?.message || 'At least one track must remain queued', 'error');
    }
  };

  const handleClearRemainingQueue = async () => {
    if (role !== 'host') return;
    try {
      const res = await clearMediaQueue();
      if (res?.session) {
        const keepIds = new Set((res.session.queue || []).map((entry) => entry.id));
        for (const key of hostMediaUrisRef.current.keys()) {
          if (!keepIds.has(key)) hostMediaUrisRef.current.delete(key);
        }
        setSession(res.session);
      }
      showToast('Cleared upcoming tracks without interrupting playback.', 'success');
    } catch (caught) {
      showToast(caught?.message || 'Could not clear upcoming tracks', 'error');
    }
  };

  const beginHost = async () => {
    if (!capabilities?.supported) {
      setSetupError(
        capabilities?.reason ||
          'Nearby hosting requires the native VibeSync app build on Android or iOS.',
      );
      return;
    }
    if (hostName.trim().length < 2) {
      setSetupError('Give your nearby room a name.');
      return;
    }
    if (!mediaQueue.length) {
      setSetupError('Choose one or more audio or video files to host.');
      return;
    }
    setStarting(true);
    setSetupError('');
    try {
      await stopDiscovery().catch(() => {});
      const queuePayload = mediaQueue.map((entry) => ({
        path: entry.uri,
        title: readableFileName(entry.name) || entry.title || 'Nearby media',
        mediaType: entry.mediaType,
        mimeType: guessLocalMimeType(entry, entry.mediaType),
        durationMs: entry.durationMs || 0,
      }));
      const result = await startHost({
        code: hostConfig?.roomCode || undefined,
        name: hostName.trim(),
        hostName: user?.name || 'Host',
        mediaQueue: queuePayload,
      });
      if (!result?.session) throw new Error('The local session did not start');
      hostMediaUrisRef.current.clear();
      (result.session.queue || []).forEach((queued, index) => {
        if (mediaQueue[index]?.uri) {
          hostMediaUrisRef.current.set(queued.id, mediaQueue[index].uri);
        }
      });
      setRole('host');
      setSession(result.session);
      setConnection({
        baseUrl: result.baseUrl,
        token: result.token,
        code: result.code,
        port: result.port,
      });
      setClockOffset(Number(result.serverNow || Date.now()) - Date.now());
      durationRef.current = result.session.media?.durationMs || 0;
      scrubberRef.current?.setDuration(durationRef.current);
      scrubberRef.current?.setPosition(0);
      setNotice(result.mediaWarning ? `Skipped unreadable file(s): ${result.mediaWarning}` : '');
      setHostWarning(result.warning ? String(result.warning) : '');
      setBleWarning(result.discoveryWarning || '');
      showToast(
        mediaQueue.length > 1
          ? `Nearby room live with ${result.session.queue?.length || mediaQueue.length} tracks`
          : 'Nearby room is live on this device',
        'success',
      );
    } catch (caught) {
      setSetupError(caught?.message || 'Could not start the nearby room');
    } finally {
      setStarting(false);
    }
  };

  const scan = async () => {
    clearTimeout(scanDeadlineRef.current);
    setScanError('');
    try {
      await startDiscovery(user?.name || '');
      setScanning(true);
      scanDeadlineRef.current = setTimeout(() => {
        stopDiscovery().catch(() => {});
        setScanning(false);
        if (!peersRef.current.size) setScanError('No nearby host was found. Keep the host app open, allow Bluetooth, or join using its local address and room code.');
      }, 30000);
    } catch (caught) {
      setScanError(
        caught?.message ||
          'Bluetooth discovery is unavailable. Check Bluetooth and nearby-device permissions.',
      );
    }
  };

  const stopScan = async () => {
    clearTimeout(scanDeadlineRef.current);
    await stopDiscovery().catch(() => {});
    setScanning(false);
  };

  const submitJoin = async (target, overrideName) => {
    if (joining) return;
    const baseUrl = target?.baseUrl || manualAddress.trim();
    const resolvedName = String(overrideName ?? joinName ?? '').trim();
    if (!baseUrl) {
      setManualError('Enter the host address shown on their screen.');
      return;
    }
    if (resolvedName.length < 2) {
      setManualError('Enter the name other listeners should see.');
      return;
    }
    setJoining(true);
    setManualError('');
    setSetupError('');
    try {
      const normalized = normalizeNearbyAddress(baseUrl);
      const result = await joinNearbyRoom(normalized, resolvedName, target?.code || manualCode);
      setRole('guest');
      setConnection({
        baseUrl: normalized,
        token: result.token,
        memberId: result.memberId,
        recoveryKey: result.recoveryKey,
        code: result.session?.code,
      });
      setSession(result.session);
      clockRef.current.reset();
      recoveryRef.current = { attempts: 0, nextAt: 0 };
      playerLoadedRef.current = false;
      setPlayerLoaded(false);
      setIsBuffering(false);
      setPlayerState('Loading');
      setClockOffset(Number(result.serverNow || Date.now()) - Date.now());
      const startPos = Number(result.session?.playback?.positionMs) || 0;
      guestPositionRef.current = startPos;
      scrubberRef.current?.setPosition(startPos);
      overlayRef.current?.setProgress(startPos, result.session?.media?.durationMs || undefined);
      setJoinTarget(null);
      setNotice('');
      await stopScan();
      showToast('Joined the nearby room', 'success');
    } catch (caught) {
      const message =
        caught?.code === 'NEARBY_UNREACHABLE'
          ? caught.message
          : caught?.message || 'Could not join that nearby room';
      if (target) showToast(message, 'error');
      setManualError(message);
    } finally {
      setJoining(false);
    }
  };

  const handleSelectDiscoveredPeer = async (peer) => {
    if (!peer || probingPeer || joining) return;
    const effectiveName = (joinName.trim() || user?.name || 'Guest Listener').slice(0, 60);
    setJoinName(effectiveName);
    setJoinTarget(peer);
    setManualError('');
    setProbingPeer(true);
    let verifiedTarget = peer;
    try {
      const normalized = normalizeNearbyAddress(peer.baseUrl);
      const info = await fetchNearbyInfo(normalized);
      verifiedTarget = {
        ...peer,
        ...info,
        baseUrl: normalized,
        code: info?.code || peer.code,
      };
      setJoinTarget(verifiedTarget);
    } catch (caught) {
      setProbingPeer(false);
      setManualError(
        caught?.message ||
          'Host room did not answer over local Wi-Fi. Keep both phones on the same network or hotspot and retry.',
      );
      return;
    }
    setProbingPeer(false);
    await submitJoin(verifiedTarget, effectiveName);
  };

  const applyScannedNearbyQr = async (parsed) => {
    if (!parsed) return;
    if (!parsed.valid) {
      setManualError(parsed.message || 'Invalid QR code.');
      showToast(parsed.message || 'Invalid QR code.', 'error');
      return;
    }
    if (parsed.kind === 'online') {
      showToast('Online room QR detected — opening online room join.', 'default');
      navigation.navigate('JoinRoom', { roomCode: parsed.roomCode });
      return;
    }
    if (session?.code && session.code === parsed.code) {
      showToast(`Already connected to nearby room ${parsed.code}.`, 'default');
      return;
    }
    setSetupTab('join');
    setManualAddress(parsed.baseUrl);
    setManualCode(parsed.code);
    await handleSelectDiscoveredPeer({
      id: `qr:${parsed.code}`,
      code: parsed.code,
      baseUrl: parsed.baseUrl,
      name: parsed.name || `Nearby ${parsed.code}`,
    });
  };

  const handleScanNearbyQr = async () => {
    if (scanningQr) return;
    setScanningQr(true);
    setManualError('');
    try {
      const result = await scanRoomQrCode({
        title: 'Scan Offline Nearby QR',
        hint: 'Scan the QR code displayed inside the host’s Nearby room',
      });
      const parsed = parseRoomQrPayload(result?.rawValue);
      await applyScannedNearbyQr(parsed);
    } catch (caught) {
      if (caught?.code === 'QR_CANCELLED') return;
      const msg =
        caught?.code === 'CAMERA_PERMISSION_DENIED'
          ? 'Camera permission is required to scan Nearby QR codes.'
          : caught?.message || 'Unable to scan Nearby QR code.';
      setManualError(msg);
      showToast(msg, 'error');
    } finally {
      setScanningQr(false);
    }
  };

  const sendPlayback = async (
    status,
    nextPosition = guestPositionRef.current,
    nextRate = playbackRateRef.current,
  ) => {
    if (role !== 'host') return;
    const safePosition = Math.max(0, Math.round(nextPosition));
    const safeRate = Number(nextRate) || 1;
    try {
      await updatePlayback({ status, positionMs: safePosition, rate: safeRate,
        ...(status === 'playing' && playerPaused ? { startAt: Date.now() + clockOffsetRef.current + 650 } : {}) });
      guestPositionRef.current = safePosition;
      scrubberRef.current?.setPosition(safePosition);
      overlayRef.current?.setProgress(safePosition, durationRef.current || undefined);
      await refreshHost();
    } catch (caught) {
      showToast(caught?.message || 'Could not update local playback', 'error');
    }
  };

  const togglePlayback = () => {
    if (role !== 'host') return;
    if (playerPaused) {
      const restart = session?.playback?.status === 'ended';
      if (restart) {
        playerRef.current?.seek(0);
        guestPositionRef.current = 0;
      }
      sendPlayback('playing', restart ? 0 : guestPositionRef.current);
    } else {
      sendPlayback('paused', guestPositionRef.current);
    }
  };

  const seekTo = useCallback((value) => {
    if (role !== 'host') return;
    playerRef.current?.seek(value / 1000);
    guestPositionRef.current = value;
    scrubberRef.current?.setPosition(value);
    sendPlayback(playerPaused ? 'paused' : 'playing', value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerPaused, role]);

  const seekBy = (delta) => {
    const current = guestPositionRef.current || 0;
    const maxMs = durationRef.current || Number.MAX_SAFE_INTEGER;
    const target = Math.max(0, Math.min(maxMs, current + delta));
    seekTo(target);
  };

  const handleSelectSpeed = (nextRate) => {
    if (role !== 'host') {
      showToast('Only the host controls playback speed', 'default');
      return;
    }
    playbackRateRef.current = nextRate;
    setPlaybackRate(nextRate);
    sendPlayback(playerPaused ? 'paused' : 'playing', guestPositionRef.current, nextRate);
  };

  const resetHideTimer = useCallback(() => {
    clearTimeout(hideControlsTimer.current);
    if (!playerPaused && playerLoadedRef.current) {
      hideControlsTimer.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3800);
    }
  }, [playerPaused]);

  const toggleFullscreen = useCallback(
    (forceValue) => {
      const next = typeof forceValue === 'boolean' ? forceValue : !isFullscreen;
      setIsFullscreen(next);
      setControlsVisible(true);
      if (mediaNative?.setFullscreenMode) {
        mediaNative.setFullscreenMode(next).catch(() => {});
      }
      resetHideTimer();
    },
    [isFullscreen, mediaNative, resetHideTimer],
  );

  useEffect(() => {
    if (!isFullscreen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      toggleFullscreen(false);
      return true;
    });
    return () => sub.remove();
  }, [isFullscreen, toggleFullscreen]);

  useEffect(() => {
    navigation.setOptions?.({
      tabBarStyle: isFullscreen ? { display: 'none' } : undefined,
    });
    return () => {
      navigation.setOptions?.({ tabBarStyle: undefined });
    };
  }, [isFullscreen, navigation]);

  useEffect(() => {
    if (!session && isFullscreen) {
      setIsFullscreen(false);
      mediaNative?.setFullscreenMode?.(false).catch(() => {});
    }
  }, [isFullscreen, mediaNative, session]);

  useEffect(
    () => () => {
      clearTimeout(hideControlsTimer.current);
      mediaNative?.setFullscreenMode?.(false).catch(() => {});
    },
    [mediaNative],
  );

  useEffect(() => {
    if (route.params?.nearbyQr) {
      const qrPayload = route.params.nearbyQr;
      navigation.setParams?.({ nearbyQr: undefined, autoJoinQr: undefined });
      applyScannedNearbyQr(qrPayload);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.nearbyQr]);

  const onProgress = (data) => {
    const currentMs = (Number(data.currentTime) || 0) * 1000;
    guestPositionRef.current = currentMs;
    scrubberRef.current?.setPosition(currentMs);
    const durMs = data.seekableDuration ? data.seekableDuration * 1000 : durationRef.current;
    if (data.seekableDuration && durMs > durationRef.current) {
      durationRef.current = durMs;
      scrubberRef.current?.setDuration(durMs);
    }
    overlayRef.current?.setProgress(currentMs, durationRef.current || undefined);
    if (role === 'host' && session?.playback?.status === 'playing' && Date.now() + clockOffsetRef.current >= Number(session.playback.updatedAt)) {
      const now = Date.now();
      if (now - heartbeatRef.current > 1500) {
        heartbeatRef.current = now;
        updatePlayback({
          status: 'playing',
          positionMs: Math.round(currentMs),
          rate: playbackRateRef.current || 1,
        }).catch(() => {});
      }
    }
  };

  const sendChat = async () => {
    const body = chatText.trim();
    if (!body || sending || !connection) return;
    setSending(true);
    const clientMessageId = pendingMessage?.body === body ? pendingMessage.clientMessageId : newNearbyRequestId();
    const optimistic = { id: clientMessageId, clientMessageId, body, senderName: user?.name || joinName || 'Guest',
      senderId: connection.memberId, createdAt: Date.now() + clockOffset, delivery: 'Sending' };
    setPendingMessage(optimistic);
    try {
      const message = await sendNearbyMessage(connection.baseUrl, connection.token, body, clientMessageId);
      setSession((current) => current ? { ...current, messages: [...(current.messages || []).filter((entry) =>
        entry.id !== message.id && entry.clientMessageId !== clientMessageId), message] } : current);
      setPendingMessage(null);
      if (role === 'host') await refreshHost(); else await refreshGuest();
      setChatText('');
    } catch (caught) {
      setPendingMessage({ ...optimistic, delivery: 'Failed — tap Send to retry' });
      showToast(caught?.message || 'Message could not be sent', 'error');
    } finally {
      setSending(false);
    }
  };

  const moderate = async (action, targetId) => {
    if (role !== 'host' || !connection) return;
    try {
      const result = await moderateNearbyRoom(connection.baseUrl, connection.token, action, targetId);
      if (result.session) setSession(result.session);
    } catch (error) { showToast(error.message || 'Moderation failed', 'error'); }
  };

  const leaveSession = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      if (role === 'host') {
        await stopHost();
      } else if (connection) {
        await leaveNearbyRoom(connection.baseUrl, connection.token);
      }
    } catch {
      // The local transport may already be gone; reset the UI regardless.
    } finally {
      if (roleRef.current === 'guest') {
        await stopDiscovery().catch(() => {});
      }
      roleRef.current = null;
      hostMediaUrisRef.current.clear();
      setRole(null);
      setSession(null);
      setConnection(null);
      setPlayerPaused(true);
      setPlaybackRate(1);
      playbackRateRef.current = 1;
      setPlayerLoaded(false);
      setIsBuffering(false);
      setIsFullscreen(false);
      setInlinePopover(null);
      setQrSheetOpen(false);
      mediaNative?.setFullscreenMode?.(false).catch(() => {});
      guestPositionRef.current = 0;
      durationRef.current = 0;
      scrubberRef.current?.setPosition(0);
      scrubberRef.current?.setDuration(0);
      overlayRef.current?.reset();
      setQueueSheetOpen(false);
      setChatText('');
      setPendingMessage(null);
      recoverScanRef.current = false;
      setNotice('');
      setHostWarning('');
      setBleWarning('');
      setLeaving(false);
    }
  };

  const confirmLeave = () => {
    const host = role === 'host';
    Alert.alert(
      host ? 'End nearby session?' : 'Leave nearby room?',
      host
        ? 'The local server and Bluetooth beacon will stop. Guests will be disconnected.'
        : 'You will stop receiving the host’s playback and leave the local room.',
      [
        { text: 'Stay', style: 'cancel' },
        {
          text: host ? 'End session' : 'Leave',
          style: 'destructive',
          onPress: leaveSession,
        },
      ],
    );
  };

  const shareSession = async () => {
    if (!session) return;
    try {
      await Share.share({
        title: `Join ${session.name} nearby`,
        message: `Join my VibeSync nearby room “${session.name}”.\n\nOpen VibeSync → Nearby → Scan for rooms. Code: ${session.code}\nLocal address: ${connection?.baseUrl || ''}\n\nYou must be on the same Wi-Fi network or the host’s hotspot.`,
      });
    } catch {
      showToast('Could not open the share sheet', 'error');
    }
  };

  const members = session?.members || [];
  const savedMessages = session?.messages || [];
  const messages = pendingMessage && !savedMessages.some((message) => message.clientMessageId === pendingMessage.clientMessageId)
    ? [...savedMessages, pendingMessage] : savedMessages;
  const playback = session?.playback;
  const queue = session?.queue || (session?.media?.title ? [session.media] : []);
  const activeMediaId = session?.media?.id || null;
  const totalMs = durationRef.current || session?.media?.durationMs || 0;
  const isHost = role === 'host';
  const hostLocalUri = activeMediaId ? hostMediaUrisRef.current.get(activeMediaId) : null;
  const resolvedMediaUri =
    isHost && hostLocalUri
      ? hostLocalUri
      : nearbyMediaUrl(connection?.baseUrl, session);
  const usingLocalFileUri = Boolean(isHost && hostLocalUri);

  const handleMediaLoad = (data) => {
    playerLoadedRef.current = true;
    bufferingRef.current = false;
    setPlayerLoaded(true);
    setIsBuffering(false);
    setPlayerState(playerPaused ? 'Paused' : 'Playing');
    const loadedDurMs = (data?.duration || 0) * 1000;
    if (loadedDurMs > 0) {
      durationRef.current = loadedDurMs;
      scrubberRef.current?.setDuration(loadedDurMs);
      overlayRef.current?.setProgress(guestPositionRef.current || 0, loadedDurMs);
    }
    if (role !== 'guest' || !sessionRef.current?.playback) return;
    const expected = expectedNearbyPosition(
      sessionRef.current.playback,
      Date.now(),
      clockOffsetRef.current,
    );
    if (expected > 250) {
      playerRef.current?.seek(expected / 1000);
      guestPositionRef.current = expected;
    }
    scrubberRef.current?.setPosition(expected);
    overlayRef.current?.setProgress(expected, loadedDurMs || durationRef.current || undefined);
  };
  const onBuffer = ({ isBuffering: nextBuffering }) => {
    bufferingRef.current = Boolean(nextBuffering);
    setIsBuffering(Boolean(nextBuffering));
    setPlayerState(nextBuffering ? 'Buffering' : playerPaused ? 'Paused' : 'Playing');
  };
  const onMediaError = () => {
    playerLoadedRef.current = false;
    setPlayerLoaded(false);
    setIsBuffering(false);
    setPlayerState('Failed');
    setNotice('Media playback failed or file became unavailable.');
  };
  const authToken = connection?.token || '';
  const videoSource = useMemo(() => {
    if (!resolvedMediaUri) return null;
    if (usingLocalFileUri) return { uri: resolvedMediaUri };
    return {
      uri: resolvedMediaUri,
      headers: authToken ? { 'X-VibeSync-Token': authToken } : {},
    };
  }, [authToken, resolvedMediaUri, usingLocalFileUri]);
  const mediaType = session?.media?.type || preferredType;
  const liveMembers = members.filter((member) => !member.isHost);

  const stepResizeMode = () => {
    const idx = RESIZE_MODES.findIndex((item) => item.key === resizeMode);
    setResizeMode(RESIZE_MODES[(idx + 1) % RESIZE_MODES.length].key);
  };

  const renderVideoControls = () => {
    if (controlsVisible) {
      return (
        <VideoControlsOverlay
          ref={overlayRef}
          title={session?.media?.title || 'Nearby media'}
          subtitle={
            queue.length > 1
              ? `Queue · ${(session?.activeMediaIndex || 0) + 1}/${queue.length}`
              : session?.name
          }
          fullscreen={isFullscreen}
          isHost={isHost}
          paused={playerPaused}
          loaded={playerLoaded}
          buffering={isBuffering}
          synchronizing={playerState === 'Synchronizing'}
          connectionState={notice ? 'reconnecting' : 'connected'}
          playbackStatus={playback?.status}
          rate={playbackRate}
          volume={volume}
          muted={muted}
          resizeMode={resizeMode}
          initialDurationMs={totalMs}
          hasQueueNavigation={queue.length > 1}
          onStepTrack={stepQueue}
          onOpenQueue={() => {
            setQueueSheetTab('list');
            setQueueSheetOpen(true);
          }}
          onTogglePlayPause={togglePlayback}
          onSkip={seekBy}
          onSeekCommit={seekTo}
          onSelectRate={handleSelectSpeed}
          onCycleResizeMode={stepResizeMode}
          onToggleMute={() => setMuted((prev) => !prev)}
          onChangeVolume={(nextVol) => {
            setVolume(nextVol);
            if (nextVol > 0 && muted) setMuted(false);
          }}
          onToggleFullscreen={toggleFullscreen}
          onGuestBlocked={(msg) => showToast(msg, 'default')}
          onResetHideTimer={resetHideTimer}
          onBackgroundTap={() => {
            clearTimeout(hideControlsTimer.current);
            setControlsVisible(false);
          }}
        />
      );
    }
    return (
      <>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            setControlsVisible(true);
            resetHideTimer();
          }}
          accessibilityRole="button"
          accessibilityLabel="Show video controls"
        />
        <Pressable
          onPress={() => toggleFullscreen()}
          style={({ pressed }) => [styles.floatingFullscreenBtn, pressed && styles.pressedControl]}
          accessibilityRole="button"
          accessibilityLabel={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          hitSlop={10}
        >
          <Icon name={isFullscreen ? 'minimize' : 'maximize'} size={16} color={colors.offWhite} />
        </Pressable>
      </>
    );
  };

  if (session) {
    return (
      <Screen
        edges={isFullscreen ? [] : ['top', 'bottom']}
        fullBleed={isFullscreen}
        keyboardAvoiding
      >
        {!isFullscreen ? (
          <View style={styles.sessionTopBarWrap}>
            <View style={styles.topBar}>
              <View style={{ flex: 1 }}>
                <AppText variant="micro" color={colors.orange} style={styles.eyebrow}>
                  {isHost ? 'NEARBY · HOSTING' : 'NEARBY · JOINED'}
                </AppText>
                <AppText variant="title" numberOfLines={1}>
                  {session.name}
                </AppText>
              </View>
              <Pressable
                onPress={() => setQrSheetOpen(true)}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressedControl]}
                accessibilityRole="button"
                accessibilityLabel="Show nearby room QR"
                hitSlop={6}
              >
                <Icon name="qr" size={18} color={colors.yellow} />
              </Pressable>
              <Pressable
                onPress={confirmLeave}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressedControl]}
                accessibilityRole="button"
                accessibilityLabel={isHost ? 'End nearby session' : 'Leave nearby room'}
                hitSlop={6}
              >
                <Icon name="logout" size={19} color={colors.orange} />
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Persistent video stage: never remounts when toggling inline <-> fullscreen */}
        {videoSource && mediaType === 'video' ? (
          <View style={isFullscreen ? styles.videoSlotFullscreen : styles.videoSlotInline}>
            <Video
              key={activeMediaId || 'nearby-video'}
              ref={playerRef}
              source={videoSource}
              style={styles.video}
              resizeMode={resizeMode}
              paused={playerPaused}
              rate={playbackRate}
              volume={muted ? 0 : volume}
              muted={muted}
              onBuffer={onBuffer}
              onError={onMediaError}
              onLoadStart={() => {
                playerLoadedRef.current = false;
                setPlayerLoaded(false);
                setIsBuffering(false);
                setPlayerState('Loading');
              }}
              progressUpdateInterval={400}
              onProgress={onProgress}
              onLoad={handleMediaLoad}
              onEnd={() => {
                if (role === 'host') {
                  if (queue.length > 1 && (session.activeMediaIndex || 0) + 1 < queue.length) {
                    stepQueue(1);
                  } else {
                    sendPlayback('ended', durationRef.current);
                  }
                }
              }}
              playInBackground={false}
              ignoreSilentSwitch="ignore"
              disableFocus={Platform.OS === 'android'}
            />
            {renderVideoControls()}
          </View>
        ) : null}

        <ScrollView
          style={isFullscreen ? styles.collapsedScroll : styles.bodyScroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
        <Card style={styles.sessionCard}>
          <View style={styles.sessionTop}>
            <View style={styles.livePill}>
              <Dot size={7} color={colors.yellow} />
              <AppText variant="micro" color={colors.offWhite}>
                LOCAL SESSION
              </AppText>
            </View>
            <Badge label={session.code} tone="orange" />
            {isHost ? <Badge label="HOST" tone="solid" /> : null}
          </View>
          <View style={styles.sessionStats}>
            <View style={styles.sessionStat}>
              <Icon name="users" size={15} color={colors.yellow} />
              <AppText variant="caption" color={colors.textMuted}>
                {members.length} here
              </AppText>
            </View>
            <View style={styles.sessionStat}>
              <Icon name="wifi" size={15} color={colors.yellow} />
              <AppText variant="caption" color={colors.textMuted}>
                Same Wi-Fi required
              </AppText>
            </View>
            <View style={styles.sessionStat}>
              <Icon name="bluetooth" size={15} color={colors.yellow} />
              <AppText variant="caption" color={colors.textMuted}>
                BLE discovery
              </AppText>
            </View>
          </View>
          {notice || hostWarning || bleWarning ? (
            <View style={styles.noticeInline}>
              <Icon name="wifiOff" size={14} color={colors.orange} />
              <AppText variant="caption" color={colors.orange} style={{ flex: 1 }}>
                {notice || hostWarning || bleWarning}
              </AppText>
            </View>
          ) : null}
        </Card>

        <Card style={styles.playerCard}>
          <View style={styles.mediaHeading}>
            <View style={styles.mediaIcon}>
              <Icon
                name={mediaType === 'audio' ? 'music' : 'video'}
                size={18}
                color={colors.black}
              />
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="micro" color={colors.orange}>
                {session.media?.title ? `LOCAL MEDIA${queue.length > 1 ? ` · ${(session.activeMediaIndex || 0) + 1}/${queue.length}` : ''}` : 'NO MEDIA SELECTED'}
              </AppText>
              <AppText variant="label" weight="800" numberOfLines={2}>
                {session.media?.title || 'Waiting for media'}
              </AppText>
            </View>
            {!playerLoaded || isBuffering ? (
              <ActivityIndicator size="small" color={colors.orange} />
            ) : null}
            <Badge
              label={playerState.toUpperCase()}
              tone={playback?.status === 'playing' ? 'orange' : 'neutral'}
            />
          </View>

          <View style={styles.queueQuickRow}>
            {isHost ? (
              <Pressable
                onPress={() => {
                  setQueueSheetTab('add');
                  setQueueSheetOpen(true);
                }}
                style={({ pressed }) => [styles.quickAddChip, pressed && styles.pressedControl]}
                accessibilityRole="button"
                accessibilityLabel="Add songs to nearby queue"
              >
                <Icon name="plus" size={13} color={colors.black} />
                <AppText variant="micro" color={colors.black}>
                  ADD SONGS
                </AppText>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => {
                setQueueSheetTab('list');
                setQueueSheetOpen(true);
              }}
              style={({ pressed }) => [styles.queueChip, pressed && styles.pressedControl]}
              accessibilityRole="button"
              accessibilityLabel="Open nearby queue"
            >
              <Icon name="music" size={13} color={colors.yellow} />
              <AppText variant="micro" color={colors.yellow}>
                QUEUE {queue.length}
              </AppText>
            </Pressable>
          </View>

          {!(videoSource && mediaType === 'video') ? (
            <View style={styles.audioWrap}>
              {videoSource ? (
                <Video
                  key={activeMediaId || 'nearby-audio'}
                  ref={playerRef}
                  source={videoSource}
                  style={styles.hiddenVideo}
                  paused={playerPaused}
                  rate={playbackRate}
                  volume={muted ? 0 : volume}
                  muted={muted}
                  onBuffer={onBuffer}
                  onError={onMediaError}
                  onLoadStart={() => {
                    playerLoadedRef.current = false;
                    setPlayerLoaded(false);
                    setIsBuffering(false);
                    setPlayerState('Loading');
                  }}
                  progressUpdateInterval={500}
                  onProgress={onProgress}
                  onLoad={handleMediaLoad}
                  onEnd={() => {
                    if (role === 'host') {
                      if (queue.length > 1 && (session.activeMediaIndex || 0) + 1 < queue.length) {
                        stepQueue(1);
                      } else {
                        sendPlayback('ended', durationRef.current);
                      }
                    }
                  }}
                  ignoreSilentSwitch="ignore"
                  disableFocus={Platform.OS === 'android'}
                />
              ) : null}
              <Waveform width={180} height={34} color={colors.orange} bars={22} />
              <AppText variant="micro" color={colors.textFaint} style={{ marginTop: spacing.sm }}>
                {isHost ? 'AUDIO PLAYING FROM THIS DEVICE' : 'AUDIO STREAMING FROM THE HOST'}
              </AppText>
            </View>
          ) : null}

          <PlaybackScrubber
            ref={scrubberRef}
            initialDurationMs={totalMs}
            disabled={!isHost}
            isHost={isHost}
            onSeekCommit={seekTo}
          />

          <View style={styles.controls}>
            <Pressable
              onPress={() => stepQueue(-1)}
              disabled={!isHost || queue.length < 2}
              style={({ pressed }) => [
                styles.roundControl,
                (!isHost || queue.length < 2) && styles.controlDisabled,
                pressed && styles.pressedControl,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Previous track"
            >
              <Icon name="arrowLeft" size={16} />
            </Pressable>
            <Pressable
              onPress={() => seekBy(-10000)}
              disabled={!isHost}
              style={({ pressed }) => [
                styles.roundControl,
                !isHost && styles.controlDisabled,
                pressed && styles.pressedControl,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Back 10 seconds"
            >
              <Icon name="skipBack" size={18} />
            </Pressable>
            <Pressable
              onPress={togglePlayback}
              disabled={!isHost}
              style={({ pressed }) => [
                styles.playButton,
                !isHost && styles.controlDisabled,
                pressed && styles.pressedControl,
              ]}
              accessibilityRole="button"
              accessibilityLabel={playerPaused ? 'Play' : 'Pause'}
            >
              <Icon name={playerPaused ? 'play' : 'pause'} size={27} color={colors.black} />
            </Pressable>
            <Pressable
              onPress={() => seekBy(10000)}
              disabled={!isHost}
              style={({ pressed }) => [
                styles.roundControl,
                !isHost && styles.controlDisabled,
                pressed && styles.pressedControl,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Forward 10 seconds"
            >
              <Icon name="skipForward" size={18} />
            </Pressable>
            <Pressable
              onPress={() => stepQueue(1)}
              disabled={!isHost || queue.length < 2}
              style={({ pressed }) => [
                styles.roundControl,
                (!isHost || queue.length < 2) && styles.controlDisabled,
                pressed && styles.pressedControl,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Next track"
            >
              <Icon name="arrowRight" size={16} />
            </Pressable>
          </View>

          <View style={styles.inlineUtilitiesRow}>
            <Pressable
              onPress={() => setInlinePopover((prev) => (prev === 'volume' ? null : 'volume'))}
              style={({ pressed }) => [
                styles.utilityBtn,
                inlinePopover === 'volume' && styles.utilityBtnActive,
                pressed && styles.pressedControl,
              ]}
              accessibilityRole="button"
              accessibilityLabel={muted || volume === 0 ? 'Unmute audio' : 'Adjust volume'}
            >
              <Icon
                name={muted || volume === 0 ? 'volumeOff' : 'volume'}
                size={14}
                color={inlinePopover === 'volume' ? colors.black : colors.offWhite}
              />
              <AppText
                variant="micro"
                color={inlinePopover === 'volume' ? colors.black : colors.offWhite}
              >
                {muted ? 'MUTED' : `${Math.round(volume * 100)}%`}
              </AppText>
            </Pressable>

            <Pressable
              onPress={() => setInlinePopover((prev) => (prev === 'speed' ? null : 'speed'))}
              style={({ pressed }) => [
                styles.utilityBtn,
                inlinePopover === 'speed' && styles.utilityBtnActive,
                pressed && styles.pressedControl,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Playback speed ${playbackRate}x`}
            >
              <AppText
                variant="micro"
                color={inlinePopover === 'speed' ? colors.black : colors.offWhite}
              >
                {playbackRate}× SPEED
              </AppText>
            </Pressable>

            {mediaType === 'video' ? (
              <Pressable
                onPress={() => toggleFullscreen()}
                style={({ pressed }) => [styles.utilityBtn, pressed && styles.pressedControl]}
                accessibilityRole="button"
                accessibilityLabel="Toggle fullscreen video"
              >
                <Icon name="maximize" size={14} color={colors.offWhite} />
                <AppText variant="micro" color={colors.offWhite}>
                  FULLSCREEN
                </AppText>
              </Pressable>
            ) : null}
          </View>

          {inlinePopover === 'volume' ? (
            <View style={styles.inlineVolumePopover}>
              <Pressable onPress={() => setMuted((prev) => !prev)} hitSlop={8}>
                <Icon
                  name={muted || volume === 0 ? 'volumeOff' : 'volume'}
                  size={16}
                  color={colors.yellow}
                />
              </Pressable>
              <Slider
                value={muted ? 0 : volume}
                minimumValue={0}
                maximumValue={1}
                step={0.05}
                minimumTrackTintColor={colors.orange}
                maximumTrackTintColor="rgba(241,243,245,0.22)"
                thumbTintColor={colors.offWhite}
                onValueChange={(nextVol) => {
                  setVolume(nextVol);
                  if (nextVol > 0 && muted) setMuted(false);
                }}
                style={styles.volumeSlider}
              />
            </View>
          ) : null}

          {inlinePopover === 'speed' ? (
            <View style={styles.inlinePopover}>
              {SPEED_OPTIONS.map((option) => (
                <Pressable
                  key={option}
                  onPress={() => {
                    handleSelectSpeed(option);
                    setInlinePopover(null);
                  }}
                  style={[styles.popoverChip, playbackRate === option && styles.popoverChipActive]}
                >
                  <AppText
                    variant="micro"
                    color={playbackRate === option ? colors.black : colors.offWhite}
                  >
                    {option}×
                  </AppText>
                </Pressable>
              ))}
            </View>
          ) : null}

          {!isHost ? (
            <AppText variant="caption" color={colors.textFaint} style={styles.guestHint}>
              Only the host can pause, seek, or switch songs. Volume and screen size are local to your device.
            </AppText>
          ) : null}
        </Card>

        <Card style={styles.peopleCard}>
          <View style={styles.sectionHeader}>
            <View>
              <AppText variant="section">In this room</AppText>
              <AppText variant="caption" color={colors.textMuted}>
                {members.length} listener{members.length === 1 ? '' : 's'} on the local network
              </AppText>
            </View>
            <Badge label="LOCAL" tone="yellow" />
          </View>
          <View style={styles.memberRow}>
            {members.map((member) => (
              <View key={member.id} style={styles.member}>
                <Avatar
                  name={member.name}
                  color={member.isHost ? colors.orange : colors.yellow}
                  size={38}
                />
                {member.isHost ? (
                  <View style={styles.hostCrown}>
                    <Icon name="spark" size={8} color={colors.black} />
                  </View>
                ) : null}
                <AppText variant="micro" color={colors.textMuted} numberOfLines={1} style={styles.memberName}>
                  {member.isHost ? 'HOST' : member.name?.split(' ')[0]}
                </AppText>
                {isHost && !member.isHost ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${member.name}`}
                  onPress={() => Alert.alert('Remove guest?', `${member.name} will leave this nearby room.`, [
                    { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => moderate('kick', member.id) }])}>
                  <AppText variant="micro" color={colors.orange}>REMOVE</AppText>
                </Pressable> : null}
              </View>
            ))}
          </View>
          {liveMembers.length === 0 ? (
            <AppText variant="caption" color={colors.textFaint} style={{ marginTop: spacing.xs }}>
              No guests yet. They can find this room by scanning nearby or using the address
              below.
            </AppText>
          ) : null}
          <View style={styles.shareRow}>
            <Button
              title="QR Code"
              icon="qr"
              variant="outline"
              size="sm"
              onPress={() => setQrSheetOpen(true)}
              style={{ flex: 1 }}
            />
            <Button
              title="Share"
              icon="share"
              variant="secondary"
              size="sm"
              onPress={shareSession}
              style={{ flex: 1 }}
            />
            <Button
              title={isHost ? 'End' : 'Leave'}
              icon="logout"
              variant="danger"
              size="sm"
              onPress={confirmLeave}
              loading={leaving}
              style={{ flex: 1 }}
            />
          </View>
        </Card>

        <Card style={styles.connectionCard}>
          <AppText variant="micro" color={colors.textMuted} style={styles.sectionLabel}>
            LOCAL CONNECTION
          </AppText>
          <ConnectionRow icon="qr" label="Room code" value={session.code} />
          <ConnectionRow icon="globe" label="Address" value={connection?.baseUrl || 'Local only'} />
          <ConnectionRow
            icon="bluetooth"
            label="Discovery"
            value={isHost ? bleWarning || 'Bluetooth discovery / local address' : 'Local Wi-Fi connection'}
          />
          <AppText variant="caption" color={colors.textFaint} style={styles.connectionHint}>
            Nearby rooms are device-to-device. No internet or VibeSync server is used for
            playback, messages, or media. Keep this app open while hosting.
          </AppText>
        </Card>

        <Card style={styles.chatCard}>
          <View style={styles.sectionHeader}>
            <AppText variant="section">Local chat</AppText>
            <Badge label={`${messages.length}`} />
          </View>
          <View style={styles.messages}>
            {messages.length === 0 ? (
              <View style={styles.emptyChat}>
                <Icon name="chat" size={20} color={colors.textFaint} />
                <AppText variant="caption" color={colors.textMuted}>
                  Say hello. Messages stay on this local room.
                </AppText>
              </View>
            ) : (
              messages.slice(-40).map((message) => {
                const mine = String(message.senderId) === String(
                  isHost ? session.members?.find((member) => member.isHost)?.id : connection?.memberId,
                );
                return (
                  <View key={message.id} style={styles.message}>
                    <Avatar name={message.senderName} size={28} color={colors.yellow} />
                    <View style={{ flex: 1 }}>
                      <View style={styles.messageMeta}>
                        <AppText variant="micro" color={mine ? colors.yellow : colors.textMuted}>
                          {mine ? 'YOU' : message.senderName}
                        </AppText>
                        <AppText variant="micro" color={colors.textFaint}>
                          {formatClockTime(message.createdAt)}
                        </AppText>
                      </View>
                      <AppText variant="caption" color={colors.offWhite} style={styles.messageBody}>
                        {message.body}
                      </AppText>
                      {message.delivery ? <AppText variant="micro" color={colors.orange}>{message.delivery}</AppText> : null}
                      {isHost && !message.delivery ? <Pressable accessibilityRole="button" accessibilityLabel="Delete local message"
                        onPress={() => moderate('deleteMessage', message.id)}><AppText variant="micro" color={colors.orange}>DELETE</AppText></Pressable> : null}
                    </View>
                  </View>
                );
              })
            )}
          </View>
          <View style={styles.composer}>
            <TextInput
              value={chatText}
              onChangeText={setChatText}
              placeholder="Message the local room…"
              placeholderTextColor={colors.textFaint}
              style={styles.chatInput}
              maxLength={1000}
              selectionColor={colors.orange}
              accessibilityLabel="Local room message"
            />
            <Pressable
              onPress={sendChat}
              disabled={!chatText.trim() || sending}
              style={[styles.sendButton, (!chatText.trim() || sending) && styles.sendDisabled]}
              accessibilityRole="button"
              accessibilityLabel="Send local message"
            >
              {sending ? (
                <ActivityIndicator color={colors.black} size="small" />
              ) : (
                <Icon name="send" size={18} color={colors.black} />
              )}
            </Pressable>
          </View>
        </Card>

        <Sheet
          visible={queueSheetOpen}
          onClose={() => setQueueSheetOpen(false)}
          title={`Nearby Queue (${queue.length})`}
        >
          {isHost ? (
            <View style={styles.sheetTabs}>
              <Pressable
                onPress={() => setQueueSheetTab('list')}
                style={[styles.sheetTab, queueSheetTab === 'list' && styles.sheetTabActive]}
              >
                <AppText variant="caption" weight="800" color={queueSheetTab === 'list' ? colors.black : colors.textMuted}>
                  TRACKS ({queue.length})
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => setQueueSheetTab('add')}
                style={[styles.sheetTab, queueSheetTab === 'add' && styles.sheetTabActive]}
              >
                <AppText variant="caption" weight="800" color={queueSheetTab === 'add' ? colors.black : colors.textMuted}>
                  ADD MORE FILES
                </AppText>
              </Pressable>
            </View>
          ) : null}

          {queueSheetTab === 'list' || !isHost ? (
            <>
              {isHost && queue.length > 1 ? (
                <View style={styles.queueHeaderActions}>
                  <AppText variant="caption" color={colors.textMuted}>
                    Tap any song to play it immediately
                  </AppText>
                  <Pressable
                    onPress={handleClearRemainingQueue}
                    style={styles.clearQueueBtn}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Clear upcoming queue"
                  >
                    <AppText variant="micro" color={colors.orange}>
                      CLEAR UPCOMING
                    </AppText>
                  </Pressable>
                </View>
              ) : null}
              <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
                {queue.map((item, idx) => {
                  const isCurrent = item.id && String(item.id) === String(activeMediaId);
                  return (
                    <Pressable
                      key={item.id || `${idx}`}
                      onPress={() => isHost && item.id && handleSelectTrack(item.id)}
                      style={[styles.queueRow, isCurrent && styles.queueRowActive]}
                    >
                      <Icon
                        name={item.type === 'audio' ? 'music' : 'video'}
                        size={16}
                        color={isCurrent ? colors.orange : colors.textMuted}
                      />
                      <View style={{ flex: 1 }}>
                        <AppText variant="label" numberOfLines={1}>
                          {item.title}
                        </AppText>
                        <AppText variant="micro" color={colors.textMuted}>
                          {String(item.type || 'video').toUpperCase()}
                          {item.sizeBytes ? ` · ${formatBytes(item.sizeBytes)}` : ''}
                        </AppText>
                      </View>
                      {isCurrent ? <Badge label="ACTIVE" tone="orange" /> : null}
                      {isHost && queue.length > 1 && item.id ? (
                        <Pressable onPress={() => handleRemoveTrack(item.id)} hitSlop={10}>
                          <Icon name="trash" size={16} color={colors.textFaint} />
                        </Pressable>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
              {isHost ? (
                <Button
                  title="Add more songs"
                  icon="plus"
                  variant="secondary"
                  size="sm"
                  onPress={() => setQueueSheetTab('add')}
                  style={{ marginTop: spacing.sm }}
                />
              ) : null}
            </>
          ) : (
            <View style={{ minHeight: 340, gap: spacing.sm }}>
              <Button
                title="Multi-Select from Files App"
                icon="plus"
                variant="secondary"
                size="sm"
                loading={addingQueueMedia}
                onPress={handleAddFilesSystemPickerActive}
              />
              <LocalMediaBrowser
                busy={addingQueueMedia}
                confirmLabel={addingQueueMedia ? 'Adding' : 'Add to queue'}
                hint="Select additional audio or video files to append to this offline/nearby queue without stopping playback."
                onConfirmSelection={handleAddActiveQueueMedia}
              />
            </View>
          )}
        </Sheet>

        <Sheet
          visible={qrSheetOpen}
          onClose={() => setQrSheetOpen(false)}
          title="Offline room QR code"
        >
          {qrSheetOpen ? (
            <QRShareCard
              roomCode={session.code}
              qrValue={createNearbyRoomQr({
                code: session.code,
                baseUrl: connection?.baseUrl || 'http://127.0.0.1:8787',
                name: session.name,
              })}
              eyebrow="OFFLINE NEARBY QR"
              subtitle={`${session.name} · Code ${session.code}`}
              hintText={`Guests on the same Wi-Fi or hotspot scan this code in VibeSync to connect to ${connection?.baseUrl || 'this host'}. Valid 12h; no tokens embedded.`}
              onSharePress={() => {
                setQrSheetOpen(false);
                shareSession();
              }}
            />
          ) : null}
        </Sheet>
        </ScrollView>
    </Screen>
  );
}

  const unsupported = capabilities && !capabilities.supported;
  return (
    <Screen scroll keyboardAvoiding contentContainerStyle={styles.content}>
      <View style={styles.topBar}>
        <View style={{ flex: 1 }}>
          <AppText variant="micro" color={colors.orange} style={styles.eyebrow}>
            NO SIGNAL? NO PROBLEM.
          </AppText>
          <AppText variant="title">Nearby rooms</AppText>
          <AppText variant="body" color={colors.textMuted} style={styles.subhead}>
            Host or join a room on the same Wi-Fi — no internet needed. Bluetooth LE finds the
            room; local Wi-Fi carries playback, voice-free chat, and media.
          </AppText>
        </View>
      </View>

      {joined && room ? (
        <Pressable
          onPress={() => navigation.navigate('Room', { roomCode: room.roomId })}
          style={styles.resumeOnline}
          accessibilityRole="button"
        >
          <Icon name="headphones" size={16} color={colors.black} />
          <AppText variant="caption" weight="800" color={colors.black} numberOfLines={1} style={{ flex: 1 }}>
            You are still in {room.name} online
          </AppText>
          <Icon name="arrowRight" size={15} color={colors.black} />
        </Pressable>
      ) : null}

      {unsupported ? (
        <Card style={styles.unsupportedCard}>
          <View style={styles.unsupportedTop}>
            <View style={styles.unsupportedIcon}>
              <Icon name="wifiOff" size={19} color={colors.orange} />
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="label" weight="800">
                Native nearby transport unavailable
              </AppText>
              <AppText variant="caption" color={colors.textMuted} style={{ marginTop: 2 }}>
                {capabilities.reason}
              </AppText>
            </View>
          </View>
          <AppText variant="caption" color={colors.textFaint} style={styles.unsupportedText}>
            You can still join a host manually by entering their local address below. Hosting
            requires the compiled Android or iOS app with Bluetooth and local-network
            permissions.
          </AppText>
        </Card>
      ) : null}

      <SegmentedControl
        value={setupTab}
        onChange={(value) => {
          setSetupTab(value);
          setSetupError('');
          setManualError('');
          if (value === 'host') stopScan();
        }}
        options={[
          { value: 'host', label: 'Host', icon: 'wifi' },
          { value: 'join', label: 'Join', icon: 'nearby' },
        ]}
      />

      {setupTab === 'host' ? (
        <View style={styles.setup}>
          <Card style={styles.setupCard}>
            <AppText variant="micro" color={colors.textMuted} style={styles.sectionLabel}>
              NAME YOUR ROOM
            </AppText>
            <Input
              value={hostName}
              onChangeText={setHostName}
              placeholder="Friday night on the porch"
              maxLength={80}
              autoCapitalize="sentences"
              leftIcon="spark"
            />

            <View>
              <View style={styles.queueSetupHeader}>
                <AppText variant="micro" color={colors.textMuted} style={styles.fieldLabel}>
                  LOCAL MEDIA QUEUE ({mediaQueue.length})
                </AppText>
                {mediaQueue.length > 0 ? (
                  <Pressable onPress={() => updateOfflineSetupQueue([])} hitSlop={8}>
                    <AppText variant="micro" color={colors.orange}>
                      CLEAR ALL
                    </AppText>
                  </Pressable>
                ) : null}
              </View>

              {mediaQueue.length > 0 ? (
                <View style={styles.setupQueueList}>
                  {mediaQueue.slice(0, 6).map((item, idx) => (
                    <View key={item.uri || idx} style={styles.fileCard}>
                      <View style={styles.fileIcon}>
                        <Icon
                          name={item.mediaType === 'audio' ? 'music' : 'video'}
                          size={17}
                          color={colors.black}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <AppText variant="label" weight="700" numberOfLines={1}>
                          {readableFileName(item.name) || item.title}
                        </AppText>
                        <AppText variant="micro" color={colors.textMuted}>
                          {item.mediaType.toUpperCase()}
                          {item.size ? ` · ${formatBytes(item.size)}` : ''}
                        </AppText>
                      </View>
                      <Pressable
                        onPress={() =>
                          updateOfflineSetupQueue(mediaQueue.filter((entry) => entry.uri !== item.uri))
                        }
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${item.title}`}
                      >
                        <Icon name="close" size={16} color={colors.textFaint} />
                      </Pressable>
                    </View>
                  ))}
                  {mediaQueue.length > 6 ? (
                    <AppText variant="caption" color={colors.yellow}>
                      + {mediaQueue.length - 6} more files selected in queue
                    </AppText>
                  ) : null}
                  <View style={styles.setupQueueButtons}>
                    <Button
                      title="Add files"
                      icon="plus"
                      variant="secondary"
                      size="sm"
                      onPress={pickMedia}
                      style={{ flex: 1 }}
                    />
                    <Button
                      title="Browse library"
                      icon="search"
                      variant="secondary"
                      size="sm"
                      onPress={() => setSetupBrowserOpen(true)}
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              ) : (
                <View style={styles.setupEmptyWrap}>
                  <Pressable
                    onPress={() => setSetupBrowserOpen(true)}
                    style={styles.pickCard}
                    accessibilityRole="button"
                    accessibilityLabel="Browse and multi-select local media"
                  >
                    <View style={styles.pickIcon}>
                      <Icon name="plus" size={20} color={colors.yellow} />
                    </View>
                    <AppText variant="label" weight="700">
                      Browse audio & video (Multi-Select)
                    </AppText>
                    <AppText variant="caption" color={colors.textMuted} style={{ textAlign: 'center' }}>
                      Pick 1, 5, 10 or a full collection offline — no server needed.
                    </AppText>
                  </Pressable>
                  <Button
                    title="Open System File Picker (Multi-Select)"
                    variant="secondary"
                    size="sm"
                    onPress={pickMedia}
                    style={{ marginTop: spacing.xs }}
                  />
                </View>
              )}
            </View>

            <View style={styles.infoLine}>
              <Icon name="wifi" size={15} color={colors.yellow} />
              <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
                Listeners must join the same Wi-Fi network or your phone’s hotspot. Bluetooth
                only announces the room; it does not carry media.
              </AppText>
            </View>
            <View style={styles.infoLine}>
              <Icon name="lock" size={15} color={colors.orange} />
              <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
                Everything stays local. No account server is needed for this session; works solo
                offline too.
              </AppText>
            </View>

            {setupError ? (
              <View style={styles.errorBox}>
                <Icon name="close" size={15} color={colors.orange} />
                <AppText variant="caption" color={colors.orange} style={{ flex: 1 }}>
                  {setupError}
                </AppText>
              </View>
            ) : null}

            <Button
              title={starting ? 'Starting…' : `Start nearby room (${mediaQueue.length || 0})`}
              icon="wifi"
              onPress={beginHost}
              loading={starting}
              disabled={!capabilities?.supported || mediaQueue.length === 0}
              size="lg"
            />
            {!capabilities ? (
              <ActivityIndicator color={colors.orange} style={{ marginTop: spacing.xs }} />
            ) : null}
          </Card>
        </View>
      ) : (
        <View style={styles.setup}>
          <Card style={styles.scanCard}>
            <View style={styles.sectionHeader}>
              <View style={{ flex: 1 }}>
                <AppText variant="section">Rooms around you</AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  Bluetooth LE discovery · same Wi-Fi for playback
                </AppText>
              </View>
              <Pressable
                onPress={scanning ? stopScan : scan}
                disabled={unsupported}
                style={[styles.scanButton, unsupported && { opacity: 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={scanning ? 'Stop scanning' : 'Scan nearby rooms'}
              >
                {scanning ? (
                  <ActivityIndicator color={colors.black} size="small" />
                ) : (
                  <Icon name="search" size={17} color={colors.black} />
                )}
              </Pressable>
            </View>

            <Button
              title="Scan Nearby QR Code"
              icon="qr"
              variant="outline"
              size="sm"
              loading={scanningQr}
              onPress={handleScanNearbyQr}
              accessibilityLabel="Scan nearby room QR code"
            />

            {scanError ? (
              <View style={styles.errorBox}>
                <Icon name="bluetooth" size={15} color={colors.orange} />
                <AppText variant="caption" color={colors.orange} style={{ flex: 1 }}>
                  {scanError}
                </AppText>
              </View>
            ) : null}

            {peers.length ? (
              <View style={styles.peerList}>
                {peers.map((peer) => (
                  <Pressable
                    key={peer.peerKey || peer.id}
                    onPress={() => handleSelectDiscoveredPeer(peer)}
                    disabled={probingPeer || joining}
                    style={({ pressed }) => [styles.peer, pressed && { opacity: 0.82 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Join nearby room ${peer.code || 'without code'}`}
                  >
                    <View style={styles.peerIcon}>
                      <Icon name="wifi" size={18} color={colors.yellow} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AppText variant="label" weight="800">
                        {peer.name || 'Nearby room'} {peer.code ? `· ${peer.code}` : ''}
                      </AppText>
                      <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
                        {peer.hostName || peer.baseUrl} {peer.rssi ? `· ${peer.rssi} dBm` : ''} · tap to join
                      </AppText>
                    </View>
                    <Icon name="arrowRight" size={16} color={colors.orange} />
                  </Pressable>
                ))}
              </View>
            ) : scanning ? (
              <View style={styles.scanning}>
                <ActivityIndicator color={colors.orange} />
                <AppText variant="caption" color={colors.textMuted} style={{ textAlign: 'center' }}>
                  Listening for nearby VibeSync rooms. Ask the host to keep their app open and
                  Bluetooth on.
                </AppText>
              </View>
            ) : (
              <View style={styles.scanning}>
                <View style={styles.scanIcon}>
                  <Icon name="bluetooth" size={22} color={colors.yellow} />
                </View>
                <AppText variant="caption" color={colors.textMuted} style={{ textAlign: 'center' }}>
                  Tap the scan button to discover rooms hosted on nearby phones. Bluetooth
                  permissions may be requested the first time.
                </AppText>
              </View>
            )}
          </Card>

          <Card style={styles.manualCard}>
            <View style={styles.sectionHeader}>
              <View style={{ flex: 1 }}>
                <AppText variant="section">Join by address</AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  Use this if Bluetooth discovery is unavailable
                </AppText>
              </View>
              <Icon name="link" size={17} color={colors.orange} />
            </View>
            <Input
              label="YOUR NAME"
              value={joinName}
              onChangeText={setJoinName}
              placeholder="How should the room see you?"
              maxLength={60}
              autoCapitalize="words"
              leftIcon="user"
            />
            <Input
              label="HOST ADDRESS"
              value={manualAddress}
              onChangeText={setManualAddress}
              placeholder="192.168.1.20:8787"
              autoCapitalize="none"
              keyboardType="url"
              leftIcon="globe"
            />
            <Input label="NEARBY ROOM CODE" value={manualCode} onChangeText={setManualCode}
              placeholder="ABCD" maxLength={4} autoCapitalize="characters" leftIcon="lock" />
            {manualError ? (
              <View style={styles.errorBox}>
                <Icon name="close" size={15} color={colors.orange} />
                <AppText variant="caption" color={colors.orange} style={{ flex: 1 }}>
                  {manualError}
                </AppText>
              </View>
            ) : null}
            <Button
              title="Connect"
              icon="arrowRight"
              onPress={() => submitJoin(null)}
              loading={joining}
              size="lg"
            />
          </Card>
        </View>
      )}

      <Card style={styles.limitsCard}>
        <AppText variant="micro" color={colors.textMuted} style={styles.sectionLabel}>
          WHAT NEARBY CAN DO
        </AppText>
        <View style={styles.limitRow}>
          <Icon name="check" size={14} color={colors.yellow} />
          <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
            Cross-platform Android ↔ iOS on the same Wi-Fi: BLE discovers the host; local HTTP
            carries playback state, media, and messages.
          </AppText>
        </View>
        <View style={styles.limitRow}>
          <Icon name="close" size={14} color={colors.orange} />
          <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
            iOS cannot create a Wi-Fi hotspot for others, and Wi-Fi Direct is Android-only.
            Nearby rooms still need a shared network or Android hotspot.
          </AppText>
        </View>
        <View style={styles.limitRow}>
          <Icon name="close" size={14} color={colors.orange} />
          <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
            BLE discovery works while the host app is in the foreground. Background hosting
            depends on OS rules and is not supported in this build.
          </AppText>
        </View>
        <View style={styles.limitRow}>
          <Icon name="check" size={14} color={colors.yellow} />
          <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
            Media files are served from the host device with range requests, so seeking stays
            local and private.
          </AppText>
        </View>
      </Card>

      <Card style={styles.tipsCard}>
        <View style={styles.tipIcon}>
          <Icon name="bluetooth" size={18} color={colors.black} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="label" weight="700">
            Best results
          </AppText>
          <AppText variant="caption" color={colors.textMuted} style={{ marginTop: 2 }}>
            Keep both phones within a few metres for discovery, then stay on the same Wi-Fi.
            Turn off VPNs and client isolation on public networks. Performance depends on your
            router or hotspot.
          </AppText>
        </View>
      </Card>

      <Sheet
        visible={Boolean(joinTarget)}
        onClose={() => {
          if (!joining && !probingPeer) setJoinTarget(null);
        }}
        title={joinTarget?.name || 'Join nearby room'}
      >
        {joinTarget ? (
          <View style={styles.connectingCard}>
            <AppText variant="caption" color={colors.textMuted}>
              {joinTarget.code ? `Room ${joinTarget.code} · ` : ''}
              {joinTarget.baseUrl}
              {joinTarget.memberCount != null ? ` · ${joinTarget.memberCount} listener(s)` : ''}
            </AppText>
            <Input
              label="YOUR NAME IN THE ROOM"
              value={joinName}
              onChangeText={setJoinName}
              placeholder="Guest Listener"
              maxLength={60}
              autoCapitalize="words"
              leftIcon="user"
            />
            {probingPeer || joining ? (
              <View style={styles.connectingStatusRow}>
                <ActivityIndicator size="small" color={colors.orange} />
                <AppText variant="caption" color={colors.offWhite}>
                  {probingPeer
                    ? 'Verifying nearby room on local Wi-Fi…'
                    : 'Joining session and syncing playback…'}
                </AppText>
              </View>
            ) : null}
            {manualError ? (
              <View style={styles.errorBox}>
                <Icon name="close" size={15} color={colors.orange} />
                <AppText variant="caption" color={colors.orange} style={{ flex: 1 }}>
                  {manualError}
                </AppText>
              </View>
            ) : null}
            <Button
              title={manualError ? 'Retry connection' : 'Join room'}
              icon="arrowRight"
              onPress={() => handleSelectDiscoveredPeer(joinTarget)}
              loading={joining || probingPeer}
              style={{ marginTop: spacing.xs }}
            />
            <AppText variant="caption" color={colors.textFaint} style={{ textAlign: 'center' }}>
              Connects directly to the host device over local Wi-Fi or hotspot.
            </AppText>
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={setupBrowserOpen}
        onClose={() => setSetupBrowserOpen(false)}
        title="Stream from Local (Offline)"
      >
        <View style={{ minHeight: 340 }}>
          <LocalMediaBrowser
            confirmLabel="Add to offline queue"
            hint="Browse local audio & video on this device or open System File Picker to multi-select any number of tracks."
            onConfirmSelection={handleConfirmSetupBrowser}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  eyebrow: {
    letterSpacing: 1.6,
    marginBottom: spacing.xs,
  },
  subhead: {
    marginTop: spacing.xs,
    maxWidth: 355,
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeOnline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.yellow,
  },
  unsupportedCard: {
    gap: spacing.sm,
    borderColor: 'rgba(253,133,73,0.28)',
    backgroundColor: 'rgba(253,133,73,0.06)',
  },
  unsupportedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  unsupportedIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unsupportedText: {
    lineHeight: 17,
  },
  setup: {
    gap: spacing.md,
  },
  setupCard: {
    gap: spacing.md,
  },
  sectionLabel: {
    letterSpacing: 1.3,
  },
  fieldLabel: {
    letterSpacing: 0.4,
    marginBottom: spacing.xs,
  },
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,193,35,0.25)',
    backgroundColor: colors.yellowSoft,
    padding: spacing.sm,
  },
  fileIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickCard: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.input,
  },
  pickIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.yellowSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  infoLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(253,133,73,0.28)',
    backgroundColor: colors.orangeSoft,
  },
  scanCard: {
    gap: spacing.md,
  },
  scanButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.yellowSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  scanning: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  peerList: {
    gap: spacing.xs,
  },
  peer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.raised,
  },
  peerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.yellowSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manualCard: {
    gap: spacing.sm,
  },
  limitsCard: {
    gap: spacing.sm,
  },
  limitRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  tipsCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  tipIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectingCard: {
    gap: spacing.sm,
  },
  sessionCard: {
    gap: spacing.sm,
  },
  sessionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.offWhiteSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sessionStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  sessionStat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  noticeInline: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.orangeSoft,
  },
  playerCard: {
    gap: spacing.sm,
  },
  mediaHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  mediaIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  video: {
    ...StyleSheet.absoluteFillObject,
  },
  hiddenVideo: {
    width: 1,
    height: 1,
    opacity: 0,
  },
  audioWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.border,
  },
  queueChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,193,35,0.3)',
    backgroundColor: colors.yellowSoft,
  },
  queueSetupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  setupQueueList: {
    gap: spacing.xs,
  },
  setupQueueButtons: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 4,
  },
  setupEmptyWrap: {
    gap: spacing.xs,
  },
  sheetTabs: {
    flexDirection: 'row',
    backgroundColor: colors.raised,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: spacing.sm,
  },
  sheetTab: {
    flex: 1,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },
  sheetTabActive: {
    backgroundColor: colors.offWhite,
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 4,
  },
  queueRowActive: {
    backgroundColor: colors.orangeSoft,
    borderColor: 'rgba(253,133,73,0.35)',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.xs,
  },
  roundControl: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.offWhiteSoft,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButton: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlDisabled: {
    opacity: 0.35,
  },
  guestHint: {
    textAlign: 'center',
  },
  peopleCard: {
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  memberRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  member: {
    alignItems: 'center',
    maxWidth: 58,
  },
  hostCrown: {
    position: 'absolute',
    right: -2,
    bottom: 13,
    width: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: colors.yellow,
    borderWidth: 1,
    borderColor: colors.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberName: {
    marginTop: 3,
    maxWidth: 56,
    textAlign: 'center',
  },
  shareRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  connectionCard: {
    gap: spacing.xs,
  },
  connectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 26,
  },
  connectionLabel: {
    width: 76,
    letterSpacing: 0.6,
  },
  connectionValue: {
    flex: 1,
    textAlign: 'right',
  },
  connectionHint: {
    marginTop: spacing.xs,
    lineHeight: 17,
  },
  chatCard: {
    gap: spacing.sm,
  },
  messages: {
    gap: spacing.sm,
  },
  emptyChat: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.lg,
  },
  message: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  messageMeta: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
    marginBottom: 2,
  },
  messageBody: {
    lineHeight: 19,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  chatInput: {
    ...typography.body,
    flex: 1,
    minHeight: 44,
    maxHeight: 100,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.input,
    color: colors.offWhite,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: {
    opacity: 0.4,
  },
  sessionTopBarWrap: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  videoSlotInline: {
    marginHorizontal: spacing.md,
    height: 220,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.black,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  videoSlotFullscreen: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 40,
    backgroundColor: colors.black,
  },
  collapsedScroll: {
    flex: 0,
    height: 0,
    opacity: 0,
  },
  bodyScroll: {
    flex: 1,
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
  pressedControl: {
    opacity: 0.72,
    transform: [{ scale: 0.95 }],
  },
  quickAddChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.orange,
  },
  queueQuickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  inlineUtilitiesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  utilityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.offWhiteSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  utilityBtnActive: {
    backgroundColor: colors.yellow,
    borderColor: colors.yellow,
  },
  inlineVolumePopover: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.modalCard,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  volumeSlider: {
    flex: 1,
    height: 30,
  },
  inlinePopover: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
    backgroundColor: colors.modalCard,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: 6,
  },
  popoverChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(241,243,245,0.08)',
  },
  popoverChipActive: {
    backgroundColor: colors.orange,
  },
  queueHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
    gap: spacing.sm,
  },
  clearQueueBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.orangeSoft,
  },
  connectingStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
});
