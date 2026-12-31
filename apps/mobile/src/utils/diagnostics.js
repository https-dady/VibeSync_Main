const SENSITIVE_KEY_RE = /(token|authorization|secret|password|cookie|email|refresh)/i;
const MAX_ENTRIES = 250;

function isDevEnabled() {
  return typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
}

function nowHighResMs() {
  if (typeof global !== 'undefined' && typeof global.performance?.now === 'function') {
    return global.performance.now();
  }
  return Date.now();
}

export function sanitizeDiagPayload(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 3) return '[max-depth]';
  if (typeof value === 'string') {
    return value.length > 240 ? `${value.slice(0, 240)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 12).map((item) => sanitizeDiagPayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        clean[key] = '[REDACTED]';
      } else {
        clean[key] = sanitizeDiagPayload(val, depth + 1);
      }
    }
    return clean;
  }
  return String(value);
}

const ringBuffer = [];

export function logDiag(category, event, details = null, { force = false } = {}) {
  if (!force && !isDevEnabled()) return null;

  const entry = {
    ts: Date.now(),
    category: String(category || 'app'),
    event: String(event || 'event'),
    ...(details ? { details: sanitizeDiagPayload(details) } : {}),
  };

  ringBuffer.push(entry);
  if (ringBuffer.length > MAX_ENTRIES) {
    ringBuffer.shift();
  }

  if (isDevEnabled() && !(typeof process !== 'undefined' && process.env?.JEST_WORKER_ID)) {
    // Only emit console diagnostics in dev builds, never with tokens/PII.
    console.debug(`[VibeSync:${entry.category}] ${entry.event}`, entry.details || '');
  }

  return entry;
}

export function startTiming(category, name, meta = null) {
  if (!isDevEnabled()) {
    return () => 0;
  }
  const start = nowHighResMs();
  let ended = false;
  return (extra = null) => {
    if (ended) return 0;
    ended = true;
    const durationMs = Math.round((nowHighResMs() - start) * 100) / 100;
    logDiag(category, name, {
      durationMs,
      ...(meta || {}),
      ...(extra || {}),
    });
    return durationMs;
  };
}

export function getDiagnosticsSnapshot() {
  if (!isDevEnabled()) return [];
  return [...ringBuffer];
}

export function clearDiagnostics() {
  ringBuffer.length = 0;
}
