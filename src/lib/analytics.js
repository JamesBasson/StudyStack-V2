import { supabase } from './supabaseClient.js';

const VISITOR_STORAGE_KEY = 'studystack_visitor_id_v1';
const OWNER_FLAG_KEY = 'studystack_is_owner_v1';
const GEO_CACHE_KEY = 'studystack_geo_v1';
const GEO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ERRORS_PER_LOAD = 15;
const ERROR_DEDUP_MS = 10000;

const BOT_UA_RE = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|pingdom|gtmetrix|uptime|monitor|facebookexternalhit|whatsapp|telegrambot|twitterbot|discordbot|slackbot|linkedinbot|embedly|pinterest|vercel-screenshot|curl|wget|python-requests|go-http-client|axios|node-fetch|puppeteer|playwright|phantomjs/i;

let errorTrackingInstalled = false;
let errorsSentThisLoad = 0;
const recentErrorTimestamps = new Map();
let lastTrackedPath = '';
let lastTrackedAt = 0;
let cachedGeo = null;
let geoPromise = null;
let isOwnerCached = null;

function isLikelyBot() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
  if (navigator.webdriver === true) return true;
  const ua = String(navigator.userAgent || '');
  if (!ua || BOT_UA_RE.test(ua)) return true;
  return false;
}

function isNonProductionHost() {
  if (typeof window === 'undefined') return true;
  const host = String(window.location?.hostname || '').toLowerCase();
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  ) {
    return true;
  }
  return false;
}

function isOwnerBrowser() {
  if (isOwnerCached === true) return true;
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(OWNER_FLAG_KEY) === '1') {
      isOwnerCached = true;
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export function markOwnerBrowser(isOwner) {
  isOwnerCached = Boolean(isOwner);
  if (typeof window === 'undefined') return;
  try {
    if (isOwner) {
      window.localStorage.setItem(OWNER_FLAG_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
}

function shouldSkipTracking() {
  return isLikelyBot() || isNonProductionHost() || isOwnerBrowser();
}

function readCachedGeo() {
  if (cachedGeo) return cachedGeo;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(GEO_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.country === 'string' &&
      /^[A-Z]{2}$/.test(parsed.country) &&
      typeof parsed.ts === 'number' &&
      Date.now() - parsed.ts < GEO_CACHE_TTL_MS
    ) {
      cachedGeo = {
        country: parsed.country,
        country_name: typeof parsed.country_name === 'string' ? parsed.country_name.slice(0, 64) : '',
      };
      return cachedGeo;
    }
  } catch {
    // ignore storage/parse errors
  }
  return null;
}

function writeCachedGeo(geo) {
  cachedGeo = geo;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GEO_CACHE_KEY, JSON.stringify({ ...geo, ts: Date.now() }));
  } catch {
    // ignore storage errors
  }
}

/**
 * Resolves the visitor's 2-letter country code once per week without storing
 * their IP address. Never throws or blocks rendering.
 */
function ensureGeoLookup() {
  const existing = readCachedGeo();
  if (existing) return Promise.resolve(existing);
  if (geoPromise) return geoPromise;
  if (typeof window === 'undefined' || typeof fetch !== 'function' || shouldSkipTracking()) {
    return Promise.resolve(null);
  }

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 3500) : null;

  geoPromise = fetch('https://get.geojs.io/v1/ip/country.json', {
    method: 'GET',
    credentials: 'omit',
    cache: 'force-cache',
    signal: controller?.signal,
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const code = String(data?.country || '').toUpperCase().trim();
      if (!/^[A-Z]{2}$/.test(code) || code === 'XX') return null;
      const geo = {
        country: code,
        country_name: scrubText(data?.name || '', 64),
      };
      writeCachedGeo(geo);
      return geo;
    })
    .catch(() => null)
    .finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
    });

  return geoPromise;
}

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
  const keys = Object.keys(meta).slice(0, 14);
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

const ENGAGED_EVENTS = new Set([
  'pdf_parsed',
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
  if (pagePath.startsWith('/admin')) {
    markOwnerBrowser(true);
    return;
  }

  // Skip bots, link previewers, local/preview hosts, and the owner's browser.
  if (shouldSkipTracking()) return;

  if (cleanName === 'page_view') {
    const now = Date.now();
    if (pagePath === lastTrackedPath && now - lastTrackedAt < 2500) return;
    lastTrackedPath = pagePath;
    lastTrackedAt = now;
  }

  const baseMeta = safeMeta(meta);
  const visitorId = getVisitorId();
  const deviceType = getDeviceType();

  const waitForGeo = readCachedGeo()
    ? Promise.resolve(readCachedGeo())
    : Promise.race([
        ensureGeoLookup(),
        new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);

  Promise.resolve(waitForGeo)
    .then((geo) => {
      // Re-check owner flag in case checkIsAdmin() resolved while waiting.
      if (shouldSkipTracking()) return null;
      const mergedMeta = { ...baseMeta };
      if (geo?.country) {
        mergedMeta.country = geo.country;
        if (geo.country_name) mergedMeta.country_name = geo.country_name;
      }
      return supabase.from('app_events').insert({
        event_name: cleanName,
        visitor_id: visitorId,
        page_path: pagePath,
        device_type: deviceType,
        meta: mergedMeta,
      });
    })
    .catch(() => {
      // Analytics must never interrupt the student experience.
    });
}

export function trackError(source, err, extraMeta = {}) {
  if (typeof window === 'undefined') return;
  if (shouldSkipTracking()) return;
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

  // Warm the cached country lookup in the background for returning/new visitors.
  if (!shouldSkipTracking()) {
    ensureGeoLookup();
  }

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
    const ok = Boolean(data);
    if (ok) markOwnerBrowser(true);
    return ok;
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

/**
 * Fetches owner-readable rows from `app_events` to compute country choropleth
 * counts (from `meta.country`) and visitor-quality diagnostics (engaged vs
 * single-view/bounce IDs). Returns `{ available: false }` gracefully if RLS
 * only exposes the `get_admin_dashboard` RPC.
 */
export async function fetchVisitorDiagnostics(days = 30) {
  try {
    const span = Number.isFinite(days) && days > 0 ? days : 30;
    const sinceIso = new Date(Date.now() - span * 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await supabase
      .from('app_events')
      .select('visitor_id, event_name, page_path, meta, created_at')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(5000);

    if (error || !Array.isArray(data)) {
      return { available: false, countries: [], quality: null };
    }

    const visitorMap = new Map();
    const countryMap = new Map();
    let missingVisitorIdEvents = 0;
    let totalEvents = 0;
    let taggedEvents = 0;

    for (const row of data) {
      totalEvents += 1;
      const vid = row?.visitor_id ? String(row.visitor_id) : '';
      const ev = String(row?.event_name || '');
      const meta = row?.meta && typeof row.meta === 'object' ? row.meta : {};
      const country = String(meta.country || '').toUpperCase().trim();
      const countryName = String(meta.country_name || '').trim();

      if (!vid) {
        missingVisitorIdEvents += 1;
      } else {
        let info = visitorMap.get(vid);
        if (!info) {
          info = { events: 0, pageViews: 0, engaged: false, country: '', firstAt: row.created_at, lastAt: row.created_at };
          visitorMap.set(vid, info);
        }
        info.events += 1;
        if (ev === 'page_view') info.pageViews += 1;
        if (ENGAGED_EVENTS.has(ev)) info.engaged = true;
        if (!info.country && /^[A-Z]{2}$/.test(country)) info.country = country;
        if (row.created_at && row.created_at < info.firstAt) info.firstAt = row.created_at;
        if (row.created_at && row.created_at > info.lastAt) info.lastAt = row.created_at;
      }

      if (/^[A-Z]{2}$/.test(country) && country !== 'XX') {
        taggedEvents += 1;
        let cEntry = countryMap.get(country);
        if (!cEntry) {
          cEntry = { code: country, name: countryName, visitors: new Set(), views: 0, events: 0 };
          countryMap.set(country, cEntry);
        }
        if (countryName && !cEntry.name) cEntry.name = countryName;
        if (vid) cEntry.visitors.add(vid);
        if (ev === 'page_view') cEntry.views += 1;
        cEntry.events += 1;
      }
    }

    let engagedVisitors = 0;
    let viewOnlyVisitors = 0;
    let singleEventVisitors = 0;
    for (const info of visitorMap.values()) {
      if (info.engaged) engagedVisitors += 1;
      else viewOnlyVisitors += 1;
      if (info.events === 1 && !info.engaged) singleEventVisitors += 1;
    }

    const countries = Array.from(countryMap.values())
      .map((c) => ({
        code: c.code,
        name: c.name,
        visitors: c.visitors.size,
        views: c.views,
        events: c.events,
      }))
      .sort((a, b) => b.visitors - a.visitors || b.views - a.views);

    return {
      available: true,
      truncated: data.length >= 5000,
      countries,
      quality: {
        total_events: totalEvents,
        tagged_events: taggedEvents,
        unique_ids: visitorMap.size,
        engaged_visitors: engagedVisitors,
        view_only_visitors: viewOnlyVisitors,
        single_event_visitors: singleEventVisitors,
        missing_id_events: missingVisitorIdEvents,
      },
    };
  } catch {
    return { available: false, countries: [], quality: null };
  }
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
