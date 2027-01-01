import { NativeModules, Platform } from 'react-native';
import { APP_SCHEME, WEB_URL } from '../config';
import { normalizeInviteCode, parseInviteUrl } from './deepLinks';
import { formatNearbyCode, normalizeNearbyAddress } from '../services/nearby';

const DEFAULT_ONLINE_QR_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_NEARBY_QR_TTL_MS = 12 * 60 * 60 * 1000;

function stripControlChars(input) {
  let out = '';
  const text = String(input || '');
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out += code <= 0x1f || code === 0x7f ? ' ' : text[i];
  }
  return out;
}

const qrNative = NativeModules.VibeSyncQrScanner || null;

export const QR_SCANNER_SUPPORTED = Boolean(qrNative?.scanQrCode);

export async function scanRoomQrCode({ title, hint } = {}) {
  if (!qrNative?.scanQrCode) {
    const error = new Error(
      Platform.OS === 'android'
        ? 'Camera QR scanner is unavailable in this build. Enter the room code manually.'
        : 'Camera QR scanning requires the native scanner module.',
    );
    error.code = 'QR_SCANNER_UNAVAILABLE';
    throw error;
  }
  return qrNative.scanQrCode({
    ...(title ? { title } : {}),
    ...(hint ? { hint } : {}),
  });
}

/**
 * Generates a token-free online room QR URI containing ONLY the public room
 * invite reference and issuance/expiry metadata. Never includes auth tokens.
 */
export function createOnlineRoomQr(
  roomCode,
  { expiresInMs = DEFAULT_ONLINE_QR_TTL_MS, now = Date.now() } = {},
) {
  const normalized = normalizeInviteCode(roomCode);
  if (!normalized) {
    throw new Error('Cannot generate QR code without a valid 7-character room code.');
  }
  const scheme = String(APP_SCHEME || 'vibesync').toLowerCase();
  const exp = Math.round(now + Math.max(60_000, expiresInMs));
  return `${scheme}://room/${normalized}?v=1&exp=${exp}`;
}

/**
 * Generates a token-free offline/nearby QR payload containing ONLY the local
 * LAN endpoint, 4-character room code, room name, and expiry. Never includes
 * recoveryKey or session bearer credentials.
 */
export function createNearbyRoomQr(
  { code, baseUrl, name = '' },
  { expiresInMs = DEFAULT_NEARBY_QR_TTL_MS, now = Date.now() } = {},
) {
  const safeCode = formatNearbyCode(code);
  if (!/^[A-Z0-9]{4}$/.test(safeCode)) {
    throw new Error('Nearby QR requires a valid 4-character local room code.');
  }
  const normalizedUrl = normalizeNearbyAddress(baseUrl);
  const exp = Math.round(now + Math.max(60_000, expiresInMs));
  const safeName = stripControlChars(name).trim().slice(0, 60);

  const params = new URLSearchParams({
    v: '1',
    code: safeCode,
    addr: normalizedUrl,
    exp: String(exp),
  });
  if (safeName) params.set('name', safeName);
  const scheme = String(APP_SCHEME || 'vibesync').toLowerCase();
  return `${scheme}://nearby?${params.toString()}`;
}

export function buildOnlineShareLink(roomCode, shareLink) {
  const normalized = normalizeInviteCode(roomCode);
  if (shareLink) return shareLink;
  return normalized ? `${WEB_URL}/r/${normalized}` : '';
}

/**
 * Parses and validates any VibeSync QR string cleanly, enforcing expiry,
 * validating LAN address bounds for nearby links, and stripping/ignoring any
 * accidentally appended sensitive fields.
 */
export function parseRoomQrPayload(rawValue, { now = Date.now() } = {}) {
  const text = String(rawValue || '').trim();
  if (!text) {
    return { valid: false, errorCode: 'QR_INVALID', message: 'Empty QR code scanned.' };
  }

  // Reject any payload attempting to smuggle credentials via URL userinfo or query params
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*@/i.test(text)) {
    return {
      valid: false,
      errorCode: 'QR_INVALID',
      message: 'This QR code contains an invalid address format.',
    };
  }

  // Direct 7-character online room code
  const plainOnline = normalizeInviteCode(text);
  if (plainOnline) {
    return {
      valid: true,
      kind: 'online',
      roomCode: plainOnline,
      rawValue: text,
      expired: false,
    };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(text);
  } catch {
    return {
      valid: false,
      errorCode: 'QR_INVALID',
      message: 'Not a recognized VibeSync room QR code.',
    };
  }

  if (parsedUrl.username || parsedUrl.password) {
    return {
      valid: false,
      errorCode: 'QR_INVALID',
      message: 'This QR code contains disallowed credential info.',
    };
  }
  const forbiddenKeys = ['token', 'jwt', 'access_token', 'password', 'recoverykey', 'secret'];
  for (const key of parsedUrl.searchParams.keys()) {
    if (forbiddenKeys.includes(String(key).toLowerCase())) {
      return {
        valid: false,
        errorCode: 'QR_INVALID',
        message: 'Rejected QR code containing unsafe credential parameters.',
      };
    }
  }

  const protocol = parsedUrl.protocol.toLowerCase();
  const host = parsedUrl.hostname.toLowerCase();
  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  const expParam = parsedUrl.searchParams.get('exp');
  const expiresAt = expParam !== null ? Number(expParam) : null;

  if (expParam !== null && (!Number.isFinite(expiresAt) || expiresAt <= 0)) {
    return {
      valid: false,
      errorCode: 'QR_INVALID',
      message: 'This VibeSync QR code has invalid expiration metadata.',
    };
  }

  const isExpired = Boolean(expiresAt && now > expiresAt);

  // Offline / Nearby QR format: vibesync://nearby?code=XXXX&addr=http://192.168.1.5:8787
  const isNearbyUri =
    (protocol === `${String(APP_SCHEME || 'vibesync').toLowerCase()}:` ||
      protocol === 'vibesync:') &&
    (host === 'nearby' || segments[0] === 'nearby');

  if (isNearbyUri) {
    if (isExpired) {
      return {
        valid: false,
        kind: 'nearby',
        errorCode: 'QR_EXPIRED',
        expired: true,
        message: 'This offline room QR code has expired. Ask the host for a fresh QR.',
      };
    }

    const code = formatNearbyCode(parsedUrl.searchParams.get('code') || '');
    const rawAddr = parsedUrl.searchParams.get('addr') || '';
    const roomName = stripControlChars(parsedUrl.searchParams.get('name') || '')
      .trim()
      .slice(0, 80);

    if (!/^[A-Z0-9]{4}$/.test(code)) {
      return {
        valid: false,
        kind: 'nearby',
        errorCode: 'QR_INVALID',
        message: 'This nearby QR code does not contain a valid 4-character room code.',
      };
    }

    let normalizedAddr;
    try {
      normalizedAddr = normalizeNearbyAddress(rawAddr);
    } catch (addrErr) {
      return {
        valid: false,
        kind: 'nearby',
        errorCode: 'QR_INVALID',
        message: addrErr?.message || 'Nearby QR contains an invalid local address.',
      };
    }

    return {
      valid: true,
      kind: 'nearby',
      code,
      baseUrl: normalizedAddr,
      name: roomName,
      expiresAt,
      expired: false,
      rawValue: text,
    };
  }

  // Online Room QR (ignore query params like ?v=1&exp=... after verifying exp)
  const cleanInviteUrl = `${parsedUrl.protocol}//${parsedUrl.host}${parsedUrl.pathname}`;
  const online = parseInviteUrl(cleanInviteUrl);
  if (online?.roomCode) {
    if (isExpired) {
      return {
        valid: false,
        kind: 'online',
        roomCode: online.roomCode,
        errorCode: 'QR_EXPIRED',
        expired: true,
        message: 'This room QR code has expired. Ask the host for a current invite.',
      };
    }
    return {
      valid: true,
      kind: 'online',
      roomCode: online.roomCode,
      expiresAt,
      expired: false,
      rawValue: text,
    };
  }

  return {
    valid: false,
    errorCode: 'QR_INVALID',
    message: 'Unrecognized QR code. Scan a VibeSync online or nearby room QR.',
  };
}
