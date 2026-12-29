import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink } from '../components/NavLink.jsx';
import { useSeo } from '../lib/useSeo.js';
import { supabase } from '../lib/supabaseClient.js';
import {
  checkIsAdmin,
  deleteErrorLog,
  fetchAdminDashboard,
  fetchVisitorDiagnostics,
  updateFeedbackStatus,
} from '../lib/analytics.js';
import { WorldVisitorsMap } from '../components/WorldVisitorsMap.jsx';

const RANGE_OPTIONS = [
  { label: '24h', days: 1 },
  { label: '7d', days: 7 },
  { label: '30d', days: 30 },
  { label: 'All', days: 3650 },
];

const PREF_LABELS = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  free_day: 'Free day',
  early_friday: 'Early Friday',
};

const SOURCE_LABELS = {
  pdf_parse: 'PDF parse',
  pdf_export: 'PDF export',
  solver: 'Solver',
  runtime: 'Runtime',
  promise: 'Promise',
  feedback: 'Feedback',
};

const STATUS_OPTIONS = ['open', 'planned', 'fixed', 'closed'];

function formatNumber(n) {
  const val = Number(n || 0);
  return Number.isFinite(val) ? val.toLocaleString('en-ZA') : '0';
}

function formatPercent(part, total) {
  const p = Number(part || 0);
  const t = Number(total || 0);
  if (t <= 0) return '—';
  return `${Math.round((p / t) * 100)}%`;
}

function formatRelativeTime(iso) {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatDayShort(dayStr) {
  if (!dayStr) return '';
  const d = new Date(`${dayStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dayStr;
  return d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function ActivityChart({ series, metric }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  const items = Array.isArray(series) ? series : [];
  if (items.length === 0) {
    return (
      <div className="adm-empty-chart">
        No activity recorded in this time range yet.
      </div>
    );
  }

  const maxVal = Math.max(
    1,
    ...items.map((d) => Number(d[metric] || 0))
  );

  const barGap = items.length > 18 ? 3 : 6;
  const active = hoverIdx !== null ? items[hoverIdx] : null;
  const metricLabel =
    metric === 'timetables' ? 'Timetables generated' : metric === 'visitors' ? 'Unique visitors' : 'Page views';
  const barColor =
    metric === 'timetables' ? '#1d5cd1' : metric === 'visitors' ? '#0f766e' : '#0d3460';

  return (
    <div className="adm-chart-wrap">
      <div className="adm-chart-tooltip-row">
        {active ? (
          <>
            <span className="adm-chart-date">{formatDayShort(active.day)}</span>
            <strong className="adm-chart-val" style={{ color: barColor }}>
              {formatNumber(active[metric])} {metricLabel.toLowerCase()}
            </strong>
          </>
        ) : (
          <span className="adm-chart-hint">Hover or tap a bar to inspect a day</span>
        )}
      </div>

      <div className="adm-chart-area" onMouseLeave={() => setHoverIdx(null)}>
        <div className="adm-chart-gridline" style={{ bottom: '100%' }}>
          <span>{formatNumber(maxVal)}</span>
        </div>
        <div className="adm-chart-gridline" style={{ bottom: '50%' }}>
          <span>{formatNumber(Math.round(maxVal / 2))}</span>
        </div>
        <div className="adm-chart-gridline" style={{ bottom: '0%' }}>
          <span>0</span>
        </div>

        <div className="adm-bars" style={{ gap: barGap }}>
          {items.map((row, idx) => {
            const v = Number(row[metric] || 0);
            const pct = v > 0 ? Math.max(4, (v / maxVal) * 100) : 0;
            const isActive = hoverIdx === idx;
            return (
              <button
                key={row.day}
                type="button"
                className={`adm-bar-col ${isActive ? 'active' : ''}`}
                onMouseEnter={() => setHoverIdx(idx)}
                onFocus={() => setHoverIdx(idx)}
                onClick={() => setHoverIdx(idx)}
                aria-label={`${formatDayShort(row.day)}: ${v} ${metricLabel}`}
              >
                <span
                  className="adm-bar"
                  style={{
                    height: `${pct}%`,
                    background: isActive ? barColor : `${barColor}cc`,
                    opacity: v > 0 ? 1 : 0.14,
                    minHeight: v > 0 ? 4 : 2,
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>

      <div className="adm-chart-axis">
        <span>{formatDayShort(items[0]?.day)}</span>
        {items.length > 2 && (
          <span>{formatDayShort(items[Math.floor(items.length / 2)]?.day)}</span>
        )}
        <span>{formatDayShort(items[items.length - 1]?.day)}</span>
      </div>
    </div>
  );
}

function BarBreakdown({ rows, color = '#1d5cd1', emptyText = 'No data yet.' }) {
  const clean = Array.isArray(rows) ? rows.filter((r) => Number(r.count || 0) > 0) : [];
  if (clean.length === 0) {
    return <p className="adm-muted-empty">{emptyText}</p>;
  }
  const total = clean.reduce((acc, r) => acc + Number(r.count || 0), 0);
  const max = Math.max(1, ...clean.map((r) => Number(r.count || 0)));

  return (
    <div className="adm-breakdown-list">
      {clean.map((row) => {
        const pctWidth = Math.max(3, (Number(row.count) / max) * 100);
        const share = total > 0 ? Math.round((Number(row.count) / total) * 100) : 0;
        return (
          <div className="adm-bd-row" key={row.label}>
            <div className="adm-bd-top">
              <span className="adm-bd-label">{row.label}</span>
              <span className="adm-bd-num">
                <strong>{formatNumber(row.count)}</strong>
                <span className="adm-bd-pct">{share}%</span>
              </span>
            </div>
            <div className="adm-bd-track">
              <div className="adm-bd-fill" style={{ width: `${pctWidth}%`, background: color }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AdminPage({ onNavigate }) {
  useSeo({
    title: 'Owner Analytics | StudyStack',
    description: 'Private analytics, error log, and feedback inbox for StudyStack.',
    path: '/admin',
    noindex: true,
  });

  const [authChecking, setAuthChecking] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);

  const [rangeDays, setRangeDays] = useState(30);
  const [tab, setTab] = useState('overview'); // 'overview' | 'errors' | 'feedback'
  const [chartMetric, setChartMetric] = useState('timetables'); // 'timetables' | 'visitors' | 'views'
  const [mapMetric, setMapMetric] = useState('visitors'); // 'visitors' | 'views'
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [dashboard, setDashboard] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [expandedErrorId, setExpandedErrorId] = useState(null);
  const [errorSourceFilter, setErrorSourceFilter] = useState('all');
  const [feedbackFilter, setFeedbackFilter] = useState('all');
  const [actionMsg, setActionMsg] = useState('');

  useEffect(() => {
    let live = true;
    const verify = async () => {
      try {
        const ok = await checkIsAdmin();
        if (live) setIsAuthorized(ok);
      } finally {
        if (live) setAuthChecking(false);
      }
    };
    verify();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!live) return;
      if (!nextSession) {
        setIsAuthorized(false);
        return;
      }
      verify();
    });

    return () => {
      live = false;
      sub?.subscription?.unsubscribe();
    };
  }, []);

  const loadData = useCallback(async (daysToFetch = rangeDays) => {
    setLoading(true);
    setLoadError('');
    try {
      const [res, diag] = await Promise.all([
        fetchAdminDashboard(daysToFetch),
        fetchVisitorDiagnostics(daysToFetch),
      ]);
      setDashboard(res);
      setDiagnostics(diag);
      setLastUpdated(new Date());
    } catch (err) {
      setLoadError(err?.message || 'Could not load analytics.');
    } finally {
      setLoading(false);
    }
  }, [rangeDays]);

  useEffect(() => {
    if (!authChecking && !isAuthorized) {
      onNavigate('landing');
    }
  }, [authChecking, isAuthorized, onNavigate]);

  useEffect(() => {
    if (isAuthorized) {
      loadData(rangeDays);
    }
  }, [isAuthorized, rangeDays, loadData]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setIsAuthorized(false);
    setDashboard(null);
    onNavigate('landing');
  };

  const handleStatusChange = async (id, nextStatus) => {
    setActionMsg('');
    try {
      await updateFeedbackStatus(id, nextStatus);
      setDashboard((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          recent_feedback: (prev.recent_feedback || []).map((item) =>
            item.id === id ? { ...item, status: nextStatus } : item
          ),
        };
      });
      setActionMsg(`Marked report as ${nextStatus}.`);
    } catch (err) {
      setActionMsg(err?.message || 'Could not update status.');
    }
  };

  const handleDeleteError = async (id) => {
    setActionMsg('');
    try {
      await deleteErrorLog(id);
      setDashboard((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          recent_errors: (prev.recent_errors || []).filter((e) => e.id !== id),
          summary: {
            ...prev.summary,
            errors: Math.max(0, Number(prev.summary?.errors || 0) - 1),
          },
        };
      });
      setActionMsg('Error log entry dismissed.');
    } catch (err) {
      setActionMsg(err?.message || 'Could not remove error log.');
    }
  };

  const summary = dashboard?.summary || {};
  const totals = dashboard?.totals || {};
  const dailySeries = dashboard?.daily || [];

  const countryRows = useMemo(() => {
    if (Array.isArray(dashboard?.countries) && dashboard.countries.length > 0) {
      return dashboard.countries.map((c) => ({
        code: c.code || c.country || '',
        name: c.name || c.country_name || '',
        visitors: Number(c.visitors || c.unique_visitors || 0),
        views: Number(c.views || c.count || 0),
        events: Number(c.events || c.count || 0),
      }));
    }
    return diagnostics?.countries || [];
  }, [dashboard, diagnostics]);

  const countriesAvailable = Boolean(
    (Array.isArray(dashboard?.countries) && dashboard.countries.length > 0) ||
    diagnostics?.available
  );

  const visitorQuality = diagnostics?.quality || null;

  const prefRows = useMemo(() => {
    const raw = dashboard?.preferences || [];
    return raw.map((r) => ({
      label: PREF_LABELS[r.preference] || r.preference || 'Other',
      count: Number(r.count || 0),
    }));
  }, [dashboard]);

  const pageRows = useMemo(() => {
    const raw = dashboard?.top_pages || [];
    return raw.map((r) => ({
      label: r.page_path || '/',
      count: Number(r.count || 0),
    }));
  }, [dashboard]);

  const deviceRows = useMemo(() => {
    const raw = dashboard?.devices || [];
    return raw.map((r) => ({
      label: (r.device_type || 'unknown').replace(/^./, (c) => c.toUpperCase()),
      count: Number(r.count || 0),
    }));
  }, [dashboard]);

  const filteredErrors = useMemo(() => {
    const list = dashboard?.recent_errors || [];
    if (errorSourceFilter === 'all') return list;
    return list.filter((e) => e.source === errorSourceFilter);
  }, [dashboard, errorSourceFilter]);

  const filteredFeedback = useMemo(() => {
    const list = dashboard?.recent_feedback || [];
    if (feedbackFilter === 'all') return list;
    return list.filter((f) => f.status === feedbackFilter);
  }, [dashboard, feedbackFilter]);

  const errorSources = useMemo(() => {
    const set = new Set((dashboard?.recent_errors || []).map((e) => e.source).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [dashboard]);

  const clashFreeCount = Math.max(0, Number(summary.timetables_generated || 0) - Number(summary.clashing_generations || 0));

  return (
    <div className="adm-root">
      <style>{`
        .adm-root {
          font-family: var(--ss-font-body, 'Plus Jakarta Sans', sans-serif);
          color: #0d1b2e;
          background: #f6f8fb;
          min-height: 100vh;
          min-height: 100dvh;
          display: flex;
          flex-direction: column;
        }
        .adm-root, .adm-root *, .adm-root *::before, .adm-root *::after { box-sizing: border-box; }

        .adm-topbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 12px clamp(16px, 3vw, 36px);
          background: rgba(255, 255, 255, 0.94);
          backdrop-filter: blur(10px);
          border-bottom: 1px solid #e2e7ef;
          position: sticky;
          top: 0;
          z-index: 20;
        }
        .adm-topbar-left {
          display: flex;
          align-items: center;
          gap: 14px;
          min-width: 0;
        }
        .adm-brand {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-weight: 700;
          font-size: 16px;
          color: #0d3460;
          text-decoration: none;
          letter-spacing: -0.02em;
        }
        .adm-brand img { width: 22px; height: 22px; object-fit: contain; }
        .adm-badge {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: #1d5cd1;
          background: #eff6ff;
          border: 1px solid #bfdbfe;
          padding: 3px 8px;
          border-radius: 6px;
        }
        .adm-topbar-right {
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .adm-ghost-btn {
          font: inherit;
          font-size: 13px;
          font-weight: 600;
          color: #43536b;
          background: #ffffff;
          border: 1px solid #d5dce6;
          border-radius: 8px;
          padding: 7px 12px;
          cursor: pointer;
          text-decoration: none;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
        }
        .adm-ghost-btn:hover:not(:disabled) {
          background: #f1f5f9;
          color: #0d1b2e;
          border-color: #94a3b8;
        }
        .adm-ghost-btn:disabled { opacity: 0.6; cursor: not-allowed; }

        .adm-auth-shell {
          max-width: 420px;
          width: 100%;
          margin: 72px auto;
          padding: 0 16px;
        }
        .adm-auth-card {
          background: #ffffff;
          border: 1px solid #e2e7ef;
          border-radius: 14px;
          padding: 28px;
          box-shadow: 0 2px 8px rgba(13, 27, 46, 0.04);
        }
        .adm-auth-card h1 {
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-size: 24px;
          letter-spacing: -0.025em;
          margin: 0 0 8px;
        }
        .adm-auth-card p {
          margin: 0 0 22px;
          font-size: 14px;
          color: #43536b;
          line-height: 1.55;
        }
        .adm-field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }
        .adm-field label { font-size: 13px; font-weight: 600; color: #0d1b2e; }
        .adm-input {
          width: 100%;
          font: inherit;
          font-size: 14px;
          padding: 10px 12px;
          border: 1px solid #cfd8e4;
          border-radius: 8px;
          background: #ffffff;
          color: #0d1b2e;
        }
        .adm-input:focus {
          outline: none;
          border-color: #1d5cd1;
          box-shadow: 0 0 0 3px rgba(29, 92, 209, 0.14);
        }
        .adm-primary-btn {
          width: 100%;
          font: inherit;
          font-size: 14px;
          font-weight: 600;
          color: #ffffff;
          background: #0d3460;
          border: none;
          border-radius: 9px;
          padding: 11px 16px;
          cursor: pointer;
          transition: background 0.15s ease;
        }
        .adm-primary-btn:hover:not(:disabled) { background: #14437a; }
        .adm-primary-btn:disabled { opacity: 0.65; cursor: not-allowed; }
        .adm-alert {
          background: #fef2f2;
          border: 1px solid #fecaca;
          color: #991b1b;
          font-size: 13px;
          padding: 10px 12px;
          border-radius: 8px;
          margin-bottom: 14px;
        }

        .adm-main {
          max-width: 1200px;
          width: 100%;
          margin: 0 auto;
          padding: 28px clamp(16px, 3vw, 36px) 56px;
        }
        .adm-header-row {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 16px;
          margin-bottom: 22px;
          flex-wrap: wrap;
        }
        .adm-title {
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-size: clamp(24px, 3vw, 30px);
          font-weight: 700;
          letter-spacing: -0.03em;
          margin: 0 0 4px;
          color: #0d1b2e;
        }
        .adm-sub {
          margin: 0;
          font-size: 13.5px;
          color: #5b6b82;
        }
        .adm-controls {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .adm-segmented {
          display: inline-flex;
          background: #ebeff5;
          padding: 3px;
          border-radius: 9px;
          border: 1px solid #dde3ec;
        }
        .adm-seg-btn {
          font: inherit;
          font-size: 12.5px;
          font-weight: 600;
          color: #4b5c74;
          background: transparent;
          border: none;
          border-radius: 6px;
          padding: 6px 11px;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
        }
        .adm-seg-btn.active {
          background: #ffffff;
          color: #0d3460;
          box-shadow: 0 1px 2px rgba(13, 27, 46, 0.08);
        }

        .adm-tabs {
          display: flex;
          gap: 6px;
          border-bottom: 1px solid #e2e7ef;
          margin-bottom: 22px;
          overflow-x: auto;
        }
        .adm-tab {
          font: inherit;
          font-size: 13.5px;
          font-weight: 600;
          color: #52627a;
          background: none;
          border: none;
          border-bottom: 2px solid transparent;
          padding: 10px 14px;
          margin-bottom: -1px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          white-space: nowrap;
        }
        .adm-tab:hover { color: #0d1b2e; }
        .adm-tab.active {
          color: #0d3460;
          border-bottom-color: #1d5cd1;
        }
        .adm-tab-count {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 11px;
          background: #e8edf5;
          color: #334155;
          padding: 1px 6px;
          border-radius: 999px;
        }
        .adm-tab-count.warn {
          background: #fee2e2;
          color: #b91c1c;
        }

        .adm-action-toast {
          font-size: 13px;
          font-weight: 500;
          color: #0d3460;
          background: #eff6ff;
          border: 1px solid #bfdbfe;
          padding: 9px 14px;
          border-radius: 9px;
          margin-bottom: 16px;
        }

        .adm-kpi-grid {
          display: grid;
          grid-template-columns: repeat(6, minmax(0, 1fr));
          gap: 12px;
          margin-bottom: 16px;
        }
        .adm-kpi {
          background: #ffffff;
          border: 1px solid #e2e7ef;
          border-radius: 12px;
          padding: 16px;
        }
        .adm-kpi-label {
          font-size: 12px;
          font-weight: 600;
          color: #5b6b82;
          margin-bottom: 8px;
          display: block;
        }
        .adm-kpi-num {
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-size: 28px;
          font-weight: 700;
          letter-spacing: -0.03em;
          line-height: 1;
          color: #0d1b2e;
          font-variant-numeric: tabular-nums;
        }
        .adm-kpi-num.is-err { color: #b91c1c; }
        .adm-kpi-foot {
          font-size: 11.5px;
          color: #64748b;
          margin-top: 8px;
          display: block;
        }

        .adm-totals-strip {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          margin-bottom: 18px;
        }
        .adm-mini-stat {
          background: #0d3460;
          color: #ffffff;
          border-radius: 12px;
          padding: 14px 16px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        .adm-mini-label {
          font-size: 12.5px;
          color: rgba(255, 255, 255, 0.78);
        }
        .adm-mini-val {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 20px;
          font-weight: 700;
          color: #ffffff;
        }

        .adm-quality-card {
          background: #ffffff;
          border: 1px solid #e2e7ef;
          border-radius: 14px;
          padding: 16px 20px;
          margin-bottom: 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .adm-quality-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }
        .adm-quality-note {
          margin: 0;
          font-size: 12.5px;
          color: #5b6b82;
          line-height: 1.5;
        }
        .adm-quality-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
        }
        .adm-q-box {
          background: #f8fafc;
          border: 1px solid #e5eaf1;
          border-radius: 10px;
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .adm-q-box.highlight {
          background: #eff6ff;
          border-color: #bfdbfe;
        }
        .adm-q-label {
          font-size: 11.5px;
          font-weight: 600;
          color: #5b6b82;
        }
        .adm-q-val {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 20px;
          font-weight: 700;
          color: #0d1b2e;
          font-variant-numeric: tabular-nums;
        }
        .adm-q-box.highlight .adm-q-val {
          color: #1d5cd1;
        }
        .adm-q-sub {
          font-size: 11px;
          color: #64748b;
        }

        .adm-card {
          background: #ffffff;
          border: 1px solid #e2e7ef;
          border-radius: 14px;
          padding: 20px 22px;
          margin-bottom: 16px;
        }
        .adm-card-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
          flex-wrap: wrap;
        }
        .adm-card-title {
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-size: 16.5px;
          font-weight: 700;
          letter-spacing: -0.02em;
          margin: 0;
          color: #0d1b2e;
        }

        .adm-chart-wrap { display: flex; flex-direction: column; gap: 8px; }
        .adm-chart-tooltip-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          min-height: 20px;
          font-size: 12.5px;
        }
        .adm-chart-date { font-weight: 600; color: #334155; }
        .adm-chart-val { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 12.5px; }
        .adm-chart-hint { color: #8795a8; }
        .adm-chart-area {
          position: relative;
          height: 190px;
          padding-left: 34px;
        }
        .adm-chart-gridline {
          position: absolute;
          left: 0;
          right: 0;
          border-top: 1px dashed #e5eaf1;
          pointer-events: none;
        }
        .adm-chart-gridline span {
          position: absolute;
          left: 0;
          top: -8px;
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 10.5px;
          color: #94a3b8;
        }
        .adm-bars {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: flex-end;
          height: 100%;
          width: 100%;
        }
        .adm-bar-col {
          flex: 1;
          height: 100%;
          display: flex;
          align-items: flex-end;
          padding: 0;
          background: transparent;
          border: none;
          cursor: pointer;
          border-radius: 4px;
        }
        .adm-bar-col:focus-visible { outline: 2px solid #1d5cd1; outline-offset: 2px; }
        .adm-bar {
          width: 100%;
          border-radius: 4px 4px 2px 2px;
          transition: height 0.25s ease, opacity 0.15s ease;
        }
        .adm-chart-axis {
          display: flex;
          justify-content: space-between;
          padding-left: 34px;
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 11px;
          color: #64748b;
        }
        .adm-empty-chart {
          padding: 40px 16px;
          text-align: center;
          font-size: 13.5px;
          color: #64748b;
          background: #f8fafc;
          border-radius: 10px;
          border: 1px dashed #d7e0eb;
        }

        .adm-grid-2 {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
        }
        .adm-breakdown-list { display: flex; flex-direction: column; gap: 12px; }
        .adm-bd-row { display: flex; flex-direction: column; gap: 5px; }
        .adm-bd-top {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          font-size: 13px;
          gap: 10px;
        }
        .adm-bd-label {
          color: #1e293b;
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .adm-bd-num { display: inline-flex; align-items: baseline; gap: 6px; font-variant-numeric: tabular-nums; }
        .adm-bd-pct { font-size: 11.5px; color: #64748b; font-family: 'JetBrains Mono', ui-monospace, monospace; }
        .adm-bd-track { height: 7px; border-radius: 999px; background: #edf2f7; overflow: hidden; }
        .adm-bd-fill { height: 100%; border-radius: 999px; transition: width 0.25s ease; }
        .adm-muted-empty { font-size: 13.5px; color: #64748b; margin: 8px 0 0; }

        .adm-filter-row {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .adm-chip {
          font: inherit;
          font-size: 12px;
          font-weight: 600;
          color: #43536b;
          background: #f1f5f9;
          border: 1px solid #dde3ec;
          border-radius: 7px;
          padding: 5px 10px;
          cursor: pointer;
        }
        .adm-chip.active {
          background: #0d3460;
          border-color: #0d3460;
          color: #ffffff;
        }

        .adm-list { display: flex; flex-direction: column; gap: 10px; }
        .adm-item {
          border: 1px solid #e2e7ef;
          border-radius: 10px;
          padding: 14px 16px;
          background: #fcfdff;
        }
        .adm-item-top {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }
        .adm-item-title {
          font-size: 14px;
          font-weight: 600;
          color: #0d1b2e;
          margin: 0 0 4px;
          word-break: break-word;
        }
        .adm-item-meta {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          font-size: 12px;
          color: #64748b;
        }
        .adm-source-tag {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 10.5px;
          font-weight: 600;
          text-transform: uppercase;
          padding: 2px 7px;
          border-radius: 5px;
          background: #fee2e2;
          color: #991b1b;
        }
        .adm-kind-tag {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 10.5px;
          font-weight: 600;
          text-transform: uppercase;
          padding: 2px 7px;
          border-radius: 5px;
        }
        .adm-kind-tag.feature { background: #eff6ff; color: #1d4ed8; }
        .adm-kind-tag.bug { background: #fef3c7; color: #92400e; }
        .adm-item-body {
          font-size: 13.5px;
          color: #334155;
          margin: 10px 0 0;
          line-height: 1.55;
          white-space: pre-wrap;
        }
        .adm-stack {
          margin: 10px 0 0;
          padding: 10px 12px;
          background: #0f172a;
          color: #e2e8f0;
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 11.5px;
          border-radius: 8px;
          overflow-x: auto;
          white-space: pre-wrap;
          line-height: 1.5;
        }
        .adm-status-select {
          font: inherit;
          font-size: 12px;
          font-weight: 600;
          color: #0d1b2e;
          background: #ffffff;
          border: 1px solid #cbd5e1;
          border-radius: 7px;
          padding: 5px 8px;
          cursor: pointer;
        }

        .adm-setup-note {
          background: #fffbeb;
          border: 1px solid #fde68a;
          color: #78350f;
          border-radius: 12px;
          padding: 18px 20px;
          font-size: 14px;
          line-height: 1.55;
        }

        @media (max-width: 1080px) {
          .adm-kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        }
        @media (max-width: 780px) {
          .adm-totals-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .adm-quality-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .adm-grid-2 { grid-template-columns: 1fr; }
        }
        @media (max-width: 560px) {
          .adm-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .adm-totals-strip { grid-template-columns: 1fr; }
          .adm-quality-grid { grid-template-columns: 1fr; }
        }
      `}</style>

      <header className="adm-topbar">
        <div className="adm-topbar-left">
          <NavLink view="landing" onNavigate={onNavigate} className="adm-brand">
            <img src="/studystack-mark.png" alt="" />
            <span>StudyStack</span>
          </NavLink>
          <span className="adm-badge">Owner Analytics</span>
        </div>
        <div className="adm-topbar-right">
          <NavLink view="generator" onNavigate={onNavigate} className="adm-ghost-btn">
            Generator
          </NavLink>
          {isAuthorized && (
            <button type="button" className="adm-ghost-btn" onClick={handleSignOut}>
              Sign out
            </button>
          )}
        </div>
      </header>

      {authChecking || !isAuthorized ? null : (
        <main className="adm-main">
          <div className="adm-header-row">
            <div>
              <h1 className="adm-title">Site analytics &amp; health</h1>
              <p className="adm-sub">
                {lastUpdated
                  ? `Updated ${lastUpdated.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}`
                  : 'Loading live metrics from Supabase'}
              </p>
            </div>
            <div className="adm-controls">
              <div className="adm-segmented" role="group" aria-label="Date range">
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.days}
                    type="button"
                    className={`adm-seg-btn ${rangeDays === opt.days ? 'active' : ''}`}
                    onClick={() => setRangeDays(opt.days)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="adm-ghost-btn"
                onClick={() => loadData(rangeDays)}
                disabled={loading}
              >
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          </div>

          {loadError ? (
            <div className="adm-setup-note">
              <strong>Could not load analytics:</strong> {loadError}
              <br />
              Make sure you have run the analytics SQL snippet in your Supabase SQL Editor.
            </div>
          ) : (
            <>
              <div className="adm-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'overview'}
                  className={`adm-tab ${tab === 'overview' ? 'active' : ''}`}
                  onClick={() => setTab('overview')}
                >
                  Overview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'errors'}
                  className={`adm-tab ${tab === 'errors' ? 'active' : ''}`}
                  onClick={() => setTab('errors')}
                >
                  Errors
                  <span className={`adm-tab-count ${Number(summary.errors || 0) > 0 ? 'warn' : ''}`}>
                    {formatNumber(summary.errors)}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'feedback'}
                  className={`adm-tab ${tab === 'feedback' ? 'active' : ''}`}
                  onClick={() => setTab('feedback')}
                >
                  Feedback inbox
                  <span className="adm-tab-count">{formatNumber(totals.open_feedback)}</span>
                </button>
              </div>

              {actionMsg && <div className="adm-action-toast">{actionMsg}</div>}

              {tab === 'overview' && (
                <>
                  <div className="adm-kpi-grid">
                    <div className="adm-kpi">
                      <span className="adm-kpi-label">Unique visitors</span>
                      <span className="adm-kpi-num">{formatNumber(summary.unique_visitors)}</span>
                      <span className="adm-kpi-foot">
                        {visitorQuality
                          ? `${formatNumber(visitorQuality.engaged_visitors)} engaged · ${formatNumber(summary.page_views)} views`
                          : `${formatNumber(summary.page_views)} page views`}
                      </span>
                    </div>
                    <div className="adm-kpi">
                      <span className="adm-kpi-label">Timetables generated</span>
                      <span className="adm-kpi-num">{formatNumber(summary.timetables_generated)}</span>
                      <span className="adm-kpi-foot">
                        {formatPercent(clashFreeCount, summary.timetables_generated)} clash-free
                      </span>
                    </div>
                    <div className="adm-kpi">
                      <span className="adm-kpi-label">PDFs parsed</span>
                      <span className="adm-kpi-num">{formatNumber(summary.pdfs_parsed)}</span>
                      <span className="adm-kpi-foot">{formatNumber(summary.pdf_parse_failed)} failed</span>
                    </div>
                    <div className="adm-kpi">
                      <span className="adm-kpi-label">PDF exports</span>
                      <span className="adm-kpi-num">{formatNumber(summary.pdfs_exported)}</span>
                      <span className="adm-kpi-foot">Downloads</span>
                    </div>
                    <div className="adm-kpi">
                      <span className="adm-kpi-label">Friends opened</span>
                      <span className="adm-kpi-num">{formatNumber(summary.friends_opened)}</span>
                      <span className="adm-kpi-foot">Share modal visits</span>
                    </div>
                    <div className="adm-kpi">
                      <span className="adm-kpi-label">Errors logged</span>
                      <span className={`adm-kpi-num ${Number(summary.errors || 0) > 0 ? 'is-err' : ''}`}>
                        {formatNumber(summary.errors)}
                      </span>
                      <span className="adm-kpi-foot">Across all browsers</span>
                    </div>
                  </div>

                  <div className="adm-totals-strip">
                    <div className="adm-mini-stat">
                      <span className="adm-mini-label">Registered users</span>
                      <span className="adm-mini-val">{formatNumber(totals.users)}</span>
                    </div>
                    <div className="adm-mini-stat">
                      <span className="adm-mini-label">Saved timetables</span>
                      <span className="adm-mini-val">{formatNumber(totals.saved_timetables)}</span>
                    </div>
                    <div className="adm-mini-stat">
                      <span className="adm-mini-label">Friend links</span>
                      <span className="adm-mini-val">{formatNumber(totals.friend_links)}</span>
                    </div>
                    <div className="adm-mini-stat">
                      <span className="adm-mini-label">Textbook listings</span>
                      <span className="adm-mini-val">{formatNumber(totals.book_listings)}</span>
                    </div>
                  </div>

                  <section className="adm-quality-card">
                    <div className="adm-quality-head">
                      <h2 className="adm-card-title">Visitor quality check</h2>
                      <p className="adm-quality-note">
                        Past counts included bots, link previews, local/preview sessions, and your own visits. Those are now filtered out automatically.
                      </p>
                    </div>
                    {visitorQuality ? (
                      <div className="adm-quality-grid">
                        <div className="adm-q-box highlight">
                          <span className="adm-q-label">Engaged visitors</span>
                          <span className="adm-q-val">{formatNumber(visitorQuality.engaged_visitors)}</span>
                          <span className="adm-q-sub">Used PDF, solver, Friends, feedback or login</span>
                        </div>
                        <div className="adm-q-box">
                          <span className="adm-q-label">View-only IDs</span>
                          <span className="adm-q-val">{formatNumber(visitorQuality.view_only_visitors)}</span>
                          <span className="adm-q-sub">Only loaded a page (often bots or bounces)</span>
                        </div>
                        <div className="adm-q-box">
                          <span className="adm-q-label">Single-event bounces</span>
                          <span className="adm-q-val">{formatNumber(visitorQuality.single_event_visitors)}</span>
                          <span className="adm-q-sub">One ping with a fresh localStorage ID</span>
                        </div>
                        <div className="adm-q-box">
                          <span className="adm-q-label">Country-tagged events</span>
                          <span className="adm-q-val">{formatNumber(visitorQuality.tagged_events)}</span>
                          <span className="adm-q-sub">Of {formatNumber(visitorQuality.total_events)} events in range</span>
                        </div>
                      </div>
                    ) : (
                      <p className="adm-quality-note">
                        Unique visitors counts distinct browser IDs stored in <code>localStorage</code>. Each incognito window, bot, link previewer, or cleared browser generates a new ID. New visits from bots, previews, and your own browser are now skipped before saving.
                      </p>
                    )}
                  </section>

                  <section className="adm-card">
                    <div className="adm-card-head">
                      <h2 className="adm-card-title">Daily activity</h2>
                      <div className="adm-segmented" role="group" aria-label="Chart metric">
                        <button
                          type="button"
                          className={`adm-seg-btn ${chartMetric === 'timetables' ? 'active' : ''}`}
                          onClick={() => setChartMetric('timetables')}
                        >
                          Timetables
                        </button>
                        <button
                          type="button"
                          className={`adm-seg-btn ${chartMetric === 'visitors' ? 'active' : ''}`}
                          onClick={() => setChartMetric('visitors')}
                        >
                          Visitors
                        </button>
                        <button
                          type="button"
                          className={`adm-seg-btn ${chartMetric === 'views' ? 'active' : ''}`}
                          onClick={() => setChartMetric('views')}
                        >
                          Views
                        </button>
                      </div>
                    </div>
                    <ActivityChart series={dailySeries} metric={chartMetric} />
                  </section>

                  <section className="adm-card">
                    <div className="adm-card-head">
                      <h2 className="adm-card-title">Visitors by country</h2>
                      <div className="adm-segmented" role="group" aria-label="Map metric">
                        <button
                          type="button"
                          className={`adm-seg-btn ${mapMetric === 'visitors' ? 'active' : ''}`}
                          onClick={() => setMapMetric('visitors')}
                        >
                          Visitors
                        </button>
                        <button
                          type="button"
                          className={`adm-seg-btn ${mapMetric === 'views' ? 'active' : ''}`}
                          onClick={() => setMapMetric('views')}
                        >
                          Views
                        </button>
                      </div>
                    </div>
                    <WorldVisitorsMap
                      countries={countryRows}
                      metric={mapMetric}
                      available={countriesAvailable}
                    />
                  </section>

                  <div className="adm-grid-2">
                    <section className="adm-card">
                      <div className="adm-card-head">
                        <h2 className="adm-card-title">Popular schedule styles</h2>
                      </div>
                      <BarBreakdown
                        rows={prefRows}
                        color="#1d5cd1"
                        emptyText="No timetable generations yet in this range."
                      />
                    </section>

                    <section className="adm-card">
                      <div className="adm-card-head">
                        <h2 className="adm-card-title">Solver clash breakdown</h2>
                      </div>
                      <BarBreakdown
                        rows={[
                          { label: 'Clash-free timetables', count: clashFreeCount },
                          { label: 'Least-clash fallback', count: Math.max(0, Number(summary.clashing_generations || 0) - Number(summary.override_generations || 0)) },
                          { label: 'Manual style override', count: Number(summary.override_generations || 0) },
                        ]}
                        color="#0f766e"
                        emptyText="No solver runs yet in this range."
                      />
                    </section>

                    <section className="adm-card">
                      <div className="adm-card-head">
                        <h2 className="adm-card-title">Top pages</h2>
                      </div>
                      <BarBreakdown
                        rows={pageRows}
                        color="#0d3460"
                        emptyText="No page views recorded yet."
                      />
                    </section>

                    <section className="adm-card">
                      <div className="adm-card-head">
                        <h2 className="adm-card-title">Devices</h2>
                      </div>
                      <BarBreakdown
                        rows={deviceRows}
                        color="#475569"
                        emptyText="No device data recorded yet."
                      />
                    </section>
                  </div>
                </>
              )}

              {tab === 'errors' && (
                <section className="adm-card">
                  <div className="adm-card-head">
                    <h2 className="adm-card-title">Recent errors</h2>
                    <div className="adm-filter-row">
                      {errorSources.map((src) => (
                        <button
                          key={src}
                          type="button"
                          className={`adm-chip ${errorSourceFilter === src ? 'active' : ''}`}
                          onClick={() => setErrorSourceFilter(src)}
                        >
                          {src === 'all' ? 'All' : SOURCE_LABELS[src] || src}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredErrors.length === 0 ? (
                    <p className="adm-muted-empty">No errors logged for this filter. Everything looks healthy.</p>
                  ) : (
                    <div className="adm-list">
                      {filteredErrors.map((err) => {
                        const expanded = expandedErrorId === err.id;
                        return (
                          <article className="adm-item" key={err.id}>
                            <div className="adm-item-top">
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <p className="adm-item-title">{err.message}</p>
                                <div className="adm-item-meta">
                                  <span className="adm-source-tag">{SOURCE_LABELS[err.source] || err.source}</span>
                                  <span>{err.page_path || '/'}</span>
                                  <span>·</span>
                                  <span>{err.device_type || 'unknown'}</span>
                                  <span>·</span>
                                  <span>{formatRelativeTime(err.created_at)}</span>
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: 6 }}>
                                {err.stack && (
                                  <button
                                    type="button"
                                    className="adm-ghost-btn"
                                    onClick={() => setExpandedErrorId(expanded ? null : err.id)}
                                  >
                                    {expanded ? 'Hide stack' : 'Stack'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="adm-ghost-btn"
                                  onClick={() => handleDeleteError(err.id)}
                                >
                                  Dismiss
                                </button>
                              </div>
                            </div>
                            {expanded && err.stack && <pre className="adm-stack">{err.stack}</pre>}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {tab === 'feedback' && (
                <section className="adm-card">
                  <div className="adm-card-head">
                    <h2 className="adm-card-title">Student feedback &amp; bug reports</h2>
                    <div className="adm-filter-row">
                      {['all', ...STATUS_OPTIONS].map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`adm-chip ${feedbackFilter === st ? 'active' : ''}`}
                          onClick={() => setFeedbackFilter(st)}
                        >
                          {st.replace(/^./, (c) => c.toUpperCase())}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredFeedback.length === 0 ? (
                    <p className="adm-muted-empty">No feedback reports matching this status yet.</p>
                  ) : (
                    <div className="adm-list">
                      {filteredFeedback.map((fb) => (
                        <article className="adm-item" key={fb.id}>
                          <div className="adm-item-top">
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <p className="adm-item-title">{fb.title}</p>
                              <div className="adm-item-meta">
                                <span className={`adm-kind-tag ${fb.kind}`}>{fb.kind}</span>
                                <span>{fb.area}</span>
                                <span>·</span>
                                <span>{formatRelativeTime(fb.created_at)}</span>
                                {fb.contact_email && (
                                  <>
                                    <span>·</span>
                                    <span>{fb.contact_email}</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <select
                              className="adm-status-select"
                              value={fb.status || 'open'}
                              onChange={(e) => handleStatusChange(fb.id, e.target.value)}
                              aria-label="Report status"
                            >
                              {STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {st.replace(/^./, (c) => c.toUpperCase())}
                                </option>
                              ))}
                            </select>
                          </div>
                          <p className="adm-item-body">{fb.description}</p>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}

export default AdminPage;
