import { supabase } from './supabaseClient.js';

const VISITOR_STORAGE_KEY = 'studystack_visitor_id_v1';
const MAX_ERRORS_PER_LOAD = 15;
const ERROR_DEDUP_MS = 10000;

let errorTrackingInstalled = false;
let errorsSentThisLoad = 0;
const recentErrorTimestamps = new Map();
let lastTrackedPath = '';
let lastTrackedAt = 0;

function getVisitorId() {
  if (typeof window === 'undefined') return null;
  try {
    let id = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    if (!id || id.length < 8) {
      id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(VISITOR_STORAGE_KEY, id);
    }
    return id.slice(0, 64);
  } catch {
    return null;
  }
}

function getDeviceType() {
  if (typeof window === 'undefined') return 'unknown';
  const w = window.innerWidth || 0;
  if (w > 0 && w <= 640) return 'mobile';
  if (w > 640 && w <= 1024) return 'tablet';
  return 'desktop';
}

function sanitizePath(rawPath) {
  const path = String(rawPath || (typeof window !== 'undefined' ? window.location.pathname : '/'));
  const clean = path.split('?')[0].split('#')[0].trim() || '/';
  return clean.slice(0, 120);
}

function scrubText(value, maxLen) {
  return String(value || '')
    // Redact emails and bearer/token-like strings before sending telemetry.
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/(access_token|refresh_token|token|apikey|authorization)=[^&\s]+/gi, '$1=[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function scrubStack(value, maxLen = 1200) {
  return String(value || '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/(access_token|refresh_token|token|apikey)=[^&\s]+/gi, '$1=[redacted]')
    .trim()
    .slice(0, maxLen);
}

function safeMeta(meta) {
  if (!meta || typeof meta !== 'object') return {};
  const allowed = {};
  const keys = Object.keys(meta).slice(0, 12);
  for (const key of keys) {
    const val = meta[key];
    if (val === null || val === undefined) continue;
    if (typeof val === 'number' && Number.isFinite(val)) {
      allowed[key.slice(0, 40)] = val;
    } else if (typeof val === 'boolean') {
      allowed[key.slice(0, 40)] = val;
    } else if (typeof val === 'string') {
      allowed[key.slice(0, 40)] = scrubText(val, 80);
    }
  }
  return allowed;
}

const ALLOWED_EVENTS = new Set([
  'page_view',
  'pdf_parsed',
  'pdf_parse_failed',
  'timetable_generated',
  'pdf_exported',
  'friends_opened',
  'feedback_submitted',
  'auth_signed_in',
]);

export function trackEvent(eventName, meta = {}, options = {}) {
  if (typeof window === 'undefined') return;
  const cleanName = String(eventName || '').trim().toLowerCase().slice(0, 48);
  if (!ALLOWED_EVENTS.has(cleanName)) return;

  const pagePath = sanitizePath(options.path);
  // Skip tracking admin owner browsing so analytics reflect real students.
  if (pagePath.startsWith('/admin') && cleanName === 'page_view') return;

  if (cleanName === 'page_view') {
    const now = Date.now();
    if (pagePath === lastTrackedPath && now - lastTrackedAt < 2500) return;
    lastTrackedPath = pagePath;
    lastTrackedAt = now;
  }

  const payload = {
    event_name: cleanName,
    visitor_id: getVisitorId(),
    page_path: pagePath,
    device_type: getDeviceType(),
    meta: safeMeta(meta),
  };

  Promise.resolve()
    .then(() => supabase.from('app_events').insert(payload))
    .catch(() => {
      // Analytics must never interrupt the student experience.
    });
}

export function trackError(source, err, extraMeta = {}) {
  if (typeof window === 'undefined') return;
  if (errorsSentThisLoad >= MAX_ERRORS_PER_LOAD) return;

  const rawMsg = err instanceof Error ? err.message : String(err || 'Unknown error');
  const message = scrubText(rawMsg, 320);
  if (!message) return;

  // Ignore noisy browser extension / WebSocket HMR messages.
  const lower = message.toLowerCase();
  if (
    lower.includes('resizeobserver loop') ||
    lower.includes('websocket') ||
    lower.includes('script error.')
  ) {
    return;
  }

  const cleanSource = String(source || 'runtime').replace(/[^a-z0-9_]/gi, '_').toLowerCase().slice(0, 32) || 'runtime';
  const dedupKey = `${cleanSource}:${message}`;
  const now = Date.now();
  const prev = recentErrorTimestamps.get(dedupKey) || 0;
  if (now - prev < ERROR_DEDUP_MS) return;

  recentErrorTimestamps.set(dedupKey, now);
  errorsSentThisLoad += 1;

  const stack = err instanceof Error && err.stack ? scrubStack(err.stack) : null;

  const payload = {
    source: cleanSource,
    message,
    stack,
    page_path: sanitizePath(extraMeta.path),
    device_type: getDeviceType(),
    meta: safeMeta(extraMeta),
  };

  Promise.resolve()
    .then(() => supabase.from('app_errors').insert(payload))
    .catch(() => {
      // Error reporting must never cause cascading errors.
    });
}

export function installErrorTracking() {
  if (typeof window === 'undefined' || errorTrackingInstalled) return () => {};
  errorTrackingInstalled = true;

  const onError = (event) => {
    trackError('runtime', event?.error || event?.message || 'Runtime error', {
      filename: event?.filename ? String(event.filename).split('/').pop() : '',
      line: typeof event?.lineno === 'number' ? event.lineno : undefined,
    });
  };

  const onRejection = (event) => {
    trackError('promise', event?.reason || 'Unhandled promise rejection');
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    errorTrackingInstalled = false;
  };
}

export async function checkIsAdmin() {
  try {
    const { data, error } = await supabase.rpc('is_admin');
    if (error) return false;
    return Boolean(data);
  } catch {
    return false;
  }
}

export async function fetchAdminDashboard(days = 30) {
  const { data, error } = await supabase.rpc('get_admin_dashboard', {
    p_days: Number.isFinite(days) ? days : 30,
  });

  if (error) {
    const msg = String(error.message || '').toLowerCase();
    if (error.code === '42883' || msg.includes('get_admin_dashboard')) {
      throw new Error('Analytics SQL setup has not been run in Supabase yet.');
    }
    if (error.code === '42501' || msg.includes('not authorized') || msg.includes('permission')) {
      throw new Error('This account is not authorized to view analytics.');
    }
    throw new Error(error.message || 'Could not load analytics data.');
  }

  return data || null;
}

export async function updateFeedbackStatus(id, status) {
  const { error } = await supabase
    .from('feedback_reports')
    .update({ status })
    .eq('id', id);

  if (error) {
    throw new Error(error.message || 'Could not update feedback status.');
  }
}

export async function deleteErrorLog(id) {
  const { error } = await supabase
    .from('app_errors')
    .delete()
    .eq('id', id);

  if (error) {
    throw new Error(error.message || 'Could not delete error entry.');
  }
}
