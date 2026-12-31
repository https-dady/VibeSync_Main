import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  errorCodes,
  isErrorWithCode,
  pick,
  types,
} from '@react-native-documents/picker';
import { NativeModules, Platform } from 'react-native';
import { readableFileName } from '../utils/format';

const OFFLINE_QUEUE_KEY = 'vibesync.offlineQueue.v1';

function getNativeMedia() {
  return NativeModules.VibeSyncMedia;
}

const AUDIO_EXT_REGEX = /\.(?:mp3|m4a|aac|wav|flac|ogg|opus|weba)(?:\?|$)/i;

export function inferLocalMediaType(item) {
  const mime = String(item?.mimeType || item?.type || '').toLowerCase();
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  const label = String(item?.name || item?.title || item?.uri || '').toLowerCase();
  if (AUDIO_EXT_REGEX.test(label)) return 'audio';
  return 'video';
}

export function guessLocalMimeType(item, mediaType) {
  const explicit = String(item?.mimeType || item?.type || '').toLowerCase();
  if (explicit.includes('/')) return explicit;
  const label = String(item?.name || item?.uri || '').toLowerCase();
  if (label.endsWith('.mp3')) return 'audio/mpeg';
  if (label.endsWith('.m4a')) return 'audio/mp4';
  if (label.endsWith('.aac')) return 'audio/aac';
  if (label.endsWith('.wav')) return 'audio/wav';
  if (label.endsWith('.flac')) return 'audio/flac';
  if (label.endsWith('.ogg') || label.endsWith('.opus')) return 'audio/ogg';
  if (label.endsWith('.webm')) return mediaType === 'audio' ? 'audio/webm' : 'video/webm';
  if (label.endsWith('.mkv')) return 'video/x-matroska';
  if (label.endsWith('.mov')) return 'video/quicktime';
  return mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4';
}

export function normalizePickedMediaItem(raw) {
  if (!raw || !raw.uri || typeof raw.uri !== 'string') return null;
  const uri = raw.uri.trim();
  if (!uri) return null;
  const size = Number(raw.sizeBytes ?? raw.size ?? 0);
  if (Number.isFinite(size) && size < 0) return null;

  const mediaType = inferLocalMediaType(raw);
  const mimeType = guessLocalMimeType(raw, mediaType);
  const rawName = String(raw.title || raw.name || '').trim() || 'Local media';
  const title = readableFileName(rawName) || rawName;

  return {
    id: String(raw.id || `${uri}:${rawName}`),
    uri,
    name: rawName,
    title,
    artist: String(raw.artist || '').trim(),
    mediaType,
    type: mediaType,
    mimeType,
    size: Number.isFinite(size) ? size : 0,
    sizeBytes: Number.isFinite(size) ? size : 0,
    durationMs: Math.max(0, Number(raw.durationMs) || 0),
    valid: size !== 0 || uri.startsWith('content://') || uri.startsWith('file://'),
    corrupted: raw.sizeBytes === 0 && raw.size === 0,
  };
}

export function mergeSelectedMedia(existing = [], incoming = []) {
  const seen = new Set();
  const merged = [];
  for (const raw of [...existing, ...incoming]) {
    const item = normalizePickedMediaItem(raw);
    if (!item) continue;
    const key = item.uri || item.id;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

export async function getMediaPermissionState() {
  const nativeMedia = getNativeMedia();
  if (Platform.OS !== 'android' || !nativeMedia?.getPermissionState) {
    return {
      granted: Platform.OS === 'ios',
      audioGranted: Platform.OS === 'ios',
      videoGranted: Platform.OS === 'ios',
      partialAccess: false,
      sdkInt: 0,
    };
  }
  return nativeMedia.getPermissionState();
}

const MEDIA_QUERY_CACHE_TTL_MS = 15000;
let mediaLibraryCache = new Map();

export async function requestMediaPermissions() {
  mediaLibraryCache.clear();
  const nativeMedia = getNativeMedia();
  if (Platform.OS !== 'android' || !nativeMedia?.requestMediaPermissions) {
    return getMediaPermissionState();
  }
  return nativeMedia.requestMediaPermissions();
}

export async function queryDeviceMediaLibrary({
  mediaType = 'all',
  query = '',
  limit = 150,
  offset = 0,
  forceRefresh = false,
} = {}) {
  const nativeMedia = getNativeMedia();
  if (Platform.OS !== 'android' || !nativeMedia?.queryLocalMedia) {
    return {
      items: [],
      totalCount: 0,
      hasMore: false,
      permissionRequired: false,
      nativeUnavailable: true,
    };
  }
  const cacheKey = `${mediaType}:${query}:${limit}:${offset}`;
  const isTestEnv = typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);
  if (!forceRefresh && !isTestEnv && offset === 0) {
    const cached = mediaLibraryCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < MEDIA_QUERY_CACHE_TTL_MS) {
      return cached.value;
    }
  }
  const response = await nativeMedia.queryLocalMedia({
    mediaType,
    query,
    limit,
    offset,
  });
  const items = (response?.items || [])
    .map(normalizePickedMediaItem)
    .filter(Boolean);
  const result = {
    items,
    totalCount: Number(response?.totalCount) || items.length,
    hasMore: Boolean(response?.hasMore),
    permissionRequired: Boolean(response?.permissionRequired),
    permission: response?.permission || null,
    nativeUnavailable: false,
  };
  if (!isTestEnv && offset === 0 && !result.permissionRequired) {
    mediaLibraryCache.set(cacheKey, { ts: Date.now(), value: result });
  }
  return result;
}

/**
 * Multi-selection document picker supporting 1, 2, 5, 10, or large collections.
 * Preserves every valid file without silently discarding entries; separates any
 * 0-byte or unreadable entries into `invalidFiles` so the UI informs the user.
 */
export async function pickMultipleMediaFiles() {
  try {
    const picked = await pick({
      type: [types.audio, types.video],
      mode: 'import',
      allowMultiSelection: true,
    });
    const list = Array.isArray(picked) ? picked : picked ? [picked] : [];
    const items = [];
    const invalidFiles = [];
    const seen = new Set();

    for (const raw of list) {
      if (!raw?.uri) {
        invalidFiles.push(raw?.name || 'Unknown file');
        continue;
      }
      if (Number(raw.size) === 0 && raw.size !== null && raw.size !== undefined) {
        invalidFiles.push(`${raw.name || 'File'} (empty file)`);
        continue;
      }
      const normalized = normalizePickedMediaItem(raw);
      if (!normalized) {
        invalidFiles.push(raw?.name || 'Unreadable file');
        continue;
      }
      if (seen.has(normalized.uri)) continue;
      seen.add(normalized.uri);
      items.push(normalized);
    }

    return {
      canceled: false,
      items,
      invalidFiles,
    };
  } catch (caught) {
    if (isErrorWithCode(caught) && caught.code === errorCodes.OPERATION_CANCELED) {
      return { canceled: true, items: [], invalidFiles: [] };
    }
    throw caught;
  }
}

export async function loadSavedOfflineQueue() {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizePickedMediaItem).filter(Boolean);
  } catch {
    return [];
  }
}

export async function saveOfflineQueue(items = []) {
  try {
    const normalized = mergeSelectedMedia([], items);
    await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(normalized));
    return normalized;
  } catch {
    return [];
  }
}
