import React, { useEffect, useMemo, useState } from 'react';

const SHORT_DAYS = {
  Monday: 'Mon',
  Tuesday: 'Tue',
  Wednesday: 'Wed',
  Thursday: 'Thu',
  Friday: 'Fri',
  Saturday: 'Sat',
  Sunday: 'Sun',
};

function formatActivityLabel(unit) {
  if (unit.isMixed && unit.activity === 'L') {
    return `Lecture (${unit.period})`;
  }
  if (unit.activity === 'L') return 'Lecture';
  if (unit.activity === 'P') return 'Practical';
  if (unit.activity === 'T') return 'Tutorial';
  return unit.activity || 'Session';
}

function formatShortActivityLabel(unit) {
  if (unit.isMixed && unit.activity === 'L') return `Lec (${unit.period})`;
  if (unit.activity === 'L') return 'Lecture';
  if (unit.activity === 'P') return 'Practical';
  if (unit.activity === 'T') return 'Tutorial';
  return unit.activity || 'Session';
}

function formatOptionSchedule(option) {
  if (!option?.meetings?.length) return '';
  const slots = option.meetings
    .slice(0, 3)
    .map((m) => {
      const day = SHORT_DAYS[m.day] || (m.day ? m.day.slice(0, 3) : '');
      const time = (m.time || '').split('-')[0].trim();
      return `${day} ${time}`.trim();
    })
    .filter(Boolean);
  const extra = option.meetings.length > 3 ? ` +${option.meetings.length - 3}` : '';
  return slots.join(', ') + extra;
}

function locksEqual(a = {}, b = {}) {
  const keysA = Object.keys(a).filter((k) => Boolean(a[k]));
  const keysB = Object.keys(b).filter((k) => Boolean(b[k]));
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => a[k] === b[k]);
}

function LockIcon({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
      <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
    </svg>
  );
}

const DAY_ORDER = {
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
  Sunday: 7,
};

function mergeLectureUnits(module, lectureUnits) {
  const groupMeetingsMap = new Map();
  for (const unit of lectureUnits) {
    for (const opt of unit.options || []) {
      if (!groupMeetingsMap.has(opt.group)) {
        groupMeetingsMap.set(opt.group, new Map());
      }
      const seen = groupMeetingsMap.get(opt.group);
      for (const m of opt.meetings || []) {
        const key = `${m.day}|${m.time}`;
        if (!seen.has(key)) seen.set(key, m);
      }
    }
  }

  const options = Array.from(groupMeetingsMap.entries())
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([group, meetingsMap]) => {
      const meetings = Array.from(meetingsMap.values()).sort((a, b) => {
        const dA = DAY_ORDER[a.day] || 99;
        const dB = DAY_ORDER[b.day] || 99;
        if (dA !== dB) return dA - dB;
        return (a.startMinutes ?? 0) - (b.startMinutes ?? 0);
      });
      return {
        module,
        activity: 'L',
        unitKey: `${module}_L`,
        group,
        meetings,
      };
    });

  return {
    module,
    activity: 'L',
    unitKey: `${module}_L`,
    isMixed: false,
    options,
    sourceUnits: lectureUnits,
  };
}

export function GroupsSignUpModal({
  open,
  onClose,
  mode = 'timetable', // 'setup' | 'timetable'
  semester = 'S2',
  units = [],
  selectedGroups = {},
  lockedGroups = {},
  moduleThemesMap = {},
  onApply,
}) {
  const [draftLocks, setDraftLocks] = useState({});
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraftLocks({ ...(lockedGroups || {}) });
    setCopied(false);
  }, [open, lockedGroups]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const moduleGroups = useMemo(() => {
    const byMod = new Map();
    for (const unit of units) {
      if (!byMod.has(unit.module)) {
        byMod.set(unit.module, []);
      }
      byMod.get(unit.module).push(unit);
    }

    return Array.from(byMod.entries()).map(([module, modUnits]) => {
      const lectureUnits = modUnits.filter((u) => (u.activity || '').toUpperCase() === 'L');
      const otherUnits = modUnits.filter((u) => (u.activity || '').toUpperCase() !== 'L');
      const rows = [];

      if (lectureUnits.length > 0) {
        rows.push(
          lectureUnits.length === 1
            ? { ...lectureUnits[0], unitKey: `${module}_L`, sourceUnits: lectureUnits }
            : mergeLectureUnits(module, lectureUnits)
        );
      }

      for (const u of otherUnits) {
        rows.push({ ...u, sourceUnits: [u] });
      }

      return {
        module,
        theme: moduleThemesMap[module] || { bg: '#eff6ff', border: '#93c5fd', text: '#1d4ed8' },
        units: rows,
        rawUnits: modUnits,
      };
    });
  }, [units, moduleThemesMap]);

  const getPlannedGroupForRawUnit = (unit) => {
    const direct = selectedGroups?.[unit.unitKey];
    if (direct) return direct;
    const base = selectedGroups?.[`${unit.module}_${unit.activity}`];
    if (base) return base;
    return unit.options?.[0]?.group || '';
  };

  const getPlannedSummaryForRow = (row) => {
    const sources = row.sourceUnits || [row];
    const groups = sources.map((u) => getPlannedGroupForRawUnit(u)).filter(Boolean);
    const unique = Array.from(new Set(groups));
    if (unique.length <= 1) {
      return { isMixedAssigned: false, group: unique[0] || '', details: [] };
    }
    return {
      isMixedAssigned: true,
      group: unique[0] || '',
      details: sources.map((u) => ({
        unit: u,
        group: getPlannedGroupForRawUnit(u),
      })),
    };
  };

  const getDraftLockForRow = (row) => {
    const baseKey = `${row.module}_${row.activity}`;
    if (draftLocks[baseKey]) return draftLocks[baseKey];
    if (draftLocks[row.unitKey]) return draftLocks[row.unitKey];
    for (const src of row.sourceUnits || []) {
      if (draftLocks[src.unitKey]) return draftLocks[src.unitKey];
    }
    return '';
  };

  const setRowLockGroup = (row, groupCode) => {
    const baseKey = `${row.module}_${row.activity}`;
    setDraftLocks((prev) => {
      const next = { ...prev };
      // Clear any per-period keys for this module + activity so one group covers all lectures
      for (const src of row.sourceUnits || []) {
        delete next[src.unitKey];
      }
      delete next[row.unitKey];
      delete next[baseKey];
      if (groupCode) {
        next[baseKey] = groupCode;
      }
      return next;
    });
  };

  const activeDraftCount = useMemo(() => {
    let count = 0;
    for (const modGroup of moduleGroups) {
      for (const row of modGroup.units) {
        if (getDraftLockForRow(row)) count++;
      }
    }
    return count;
  }, [moduleGroups, draftLocks]);

  const needsReSolve = useMemo(() => {
    if (mode !== 'timetable') return false;
    if (!locksEqual(draftLocks, lockedGroups)) return true;
    return moduleGroups.some((modGroup) =>
      modGroup.units.some((row) => {
        const locked = getDraftLockForRow(row);
        if (!locked) return false;
        return (row.sourceUnits || [row]).some((u) => getPlannedGroupForRawUnit(u) !== locked);
      })
    );
  }, [mode, draftLocks, lockedGroups, moduleGroups, selectedGroups]);

  const handleCopySignUpList = async () => {
    const semLabel = semester === 'S1' ? 'Semester 1' : 'Semester 2';
    const lines = moduleGroups.map(({ module, units: modRows }) => {
      const parts = modRows.flatMap((row) => {
        const locked = Boolean(getDraftLockForRow(row));
        const summary = getPlannedSummaryForRow(row);
        if (summary.isMixedAssigned && !locked) {
          return summary.details.map(
            (d) => `${formatShortActivityLabel(d.unit)}: ${d.group}`
          );
        }
        return [`${formatShortActivityLabel(row)}: ${summary.group}${locked ? ' (locked)' : ''}`];
      });
      return `${module} — ${parts.join(' | ')}`;
    });
    const text = `My UP Group Sign-Ups (${semLabel}):\n${lines.join('\n')}`;

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        setTimeout(() => setCopied(false), 2200);
      } catch {
        // Ignore clipboard errors in restricted browsers
      }
    }
  };

  const handlePrimaryAction = () => {
    const cleanLocks = {};
    for (const modGroup of moduleGroups) {
      for (const row of modGroup.units) {
        const val = getDraftLockForRow(row);
        if (val && row.options.some((o) => o.group === val)) {
          cleanLocks[`${row.module}_${row.activity}`] = val;
        }
      }
    }
    onApply?.(cleanLocks, needsReSolve);
    onClose?.();
  };

  if (!open) return null;

  return (
    <div
      className="gsum-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gsum-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <style>{`
        .gsum-overlay {
          position: fixed;
          inset: 0;
          background: rgba(13, 27, 46, 0.46);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 210;
          padding: 20px;
        }
        .gsum-panel {
          background: #ffffff;
          border: 1px solid #e2e7ef;
          border-radius: 16px;
          width: min(680px, 100%);
          max-height: min(820px, 90vh);
          max-height: min(820px, 90dvh);
          box-shadow: 0 22px 54px rgba(13, 27, 46, 0.18);
          overflow: hidden;
          display: flex;
          flex-direction: column;
          font-family: var(--ss-font-body, 'Plus Jakarta Sans', sans-serif);
        }
        .gsum-header {
          padding: 16px 22px;
          border-bottom: 1px solid #e2e7ef;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          background: #f6f8fb;
          flex-shrink: 0;
        }
        .gsum-title {
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-size: 18px;
          font-weight: 700;
          letter-spacing: -0.02em;
          color: #0d1b2e;
          margin: 0;
        }
        .gsum-subtitle {
          margin: 4px 0 0;
          font-size: 13px;
          color: #43536b;
          line-height: 1.45;
        }
        .gsum-close-btn {
          background: transparent;
          border: none;
          color: #64748b;
          cursor: pointer;
          padding: 6px;
          border-radius: 8px;
          display: flex;
          line-height: 0;
          flex-shrink: 0;
          transition: color 0.15s ease, background 0.15s ease;
        }
        .gsum-close-btn:hover { color: #0d3460; background: #e2e7ef; }

        .gsum-body {
          padding: 18px 22px 22px;
          overflow-y: auto;
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 18px;
        }

        .gsum-cheeky-banner {
          display: flex;
          gap: 11px;
          align-items: flex-start;
          padding: 11px 14px;
          border-radius: 12px;
          background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%);
          border: 1px solid #fcd34d;
          color: #78350f;
        }
        .gsum-cheeky-emoji {
          font-size: 17px;
          line-height: 1.2;
          flex-shrink: 0;
          margin-top: 1px;
        }
        .gsum-cheeky-title {
          font-size: 13px;
          font-weight: 700;
          color: #92400e;
          margin: 0 0 2px;
        }
        .gsum-cheeky-text {
          font-size: 12.5px;
          line-height: 1.45;
          margin: 0;
          color: #78350f;
        }

        .gsum-section-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
          margin-bottom: 10px;
        }
        .gsum-section-title {
          font-size: 12px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: #43536b;
          margin: 0;
        }
        .gsum-copy-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 11px;
          border-radius: 8px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #0d3460;
          font: inherit;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.12s ease, border-color 0.12s ease;
        }
        .gsum-copy-btn:hover { background: #f1f5f9; border-color: #94a3b8; }
        .gsum-copy-btn.copied { background: #ecfdf5; border-color: #6ee7b7; color: #047857; }

        /* Sign-up Cheat Sheet Grid */
        .gsum-cheatsheet-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
          gap: 10px;
        }
        .gsum-cheat-card {
          background: #f8fafc;
          border: 1px solid #e2e7ef;
          border-radius: 11px;
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 7px;
        }
        .gsum-cheat-mod {
          display: flex;
          align-items: center;
          gap: 7px;
          font-family: var(--ss-font-mono, 'JetBrains Mono', monospace);
          font-size: 13px;
          font-weight: 700;
          color: #0d1b2e;
        }
        .gsum-mod-dot {
          width: 9px;
          height: 9px;
          border-radius: 3px;
          flex-shrink: 0;
        }
        .gsum-cheat-pills {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
        }
        .gsum-cheat-pill {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 3px 8px;
          border-radius: 6px;
          background: #ffffff;
          border: 1px solid #cbd5e1;
          font-family: var(--ss-font-mono, 'JetBrains Mono', monospace);
          font-size: 11.5px;
          color: #0d1b2e;
        }
        .gsum-cheat-pill strong { color: #0d3460; }
        .gsum-cheat-pill.is-locked {
          background: #fffbeb;
          border-color: #f59e0b;
          color: #92400e;
        }
        .gsum-cheat-pill.is-locked strong { color: #92400e; }

        /* Simple Single-Row Group Pickers */
        .gsum-locks-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .gsum-mod-card {
          border: 1px solid #e2e7ef;
          border-radius: 12px;
          background: #ffffff;
          overflow: hidden;
        }
        .gsum-mod-header {
          padding: 8px 13px;
          background: #f8fafc;
          border-bottom: 1px solid #edf2f7;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .gsum-unit-row {
          padding: 9px 13px;
          display: grid;
          grid-template-columns: minmax(115px, 145px) 1fr auto;
          align-items: center;
          gap: 10px;
          border-top: 1px solid #f1f5f9;
          transition: background 0.12s ease;
        }
        .gsum-unit-row:first-child { border-top: none; }
        .gsum-unit-row.is-locked {
          background: #fffbeb;
        }
        .gsum-unit-info {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
        }
        .gsum-unit-name {
          font-size: 13px;
          font-weight: 600;
          color: #0d1b2e;
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .gsum-unit-sub {
          font-family: var(--ss-font-mono, 'JetBrains Mono', monospace);
          font-size: 11px;
          color: #64748b;
        }
        .gsum-unit-row.is-locked .gsum-unit-sub {
          color: #92400e;
          font-weight: 600;
        }
        .gsum-select {
          width: 100%;
          font-family: var(--ss-font-body, 'Plus Jakarta Sans', sans-serif);
          font-size: 13px;
          font-weight: 500;
          padding: 7px 10px;
          border-radius: 8px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #0d1b2e;
          cursor: pointer;
          transition: border-color 0.12s ease, box-shadow 0.12s ease;
        }
        .gsum-select:hover { border-color: #94a3b8; }
        .gsum-select:focus {
          outline: none;
          border-color: #1d5cd1;
          box-shadow: 0 0 0 2px rgba(29, 92, 209, 0.16);
        }
        .gsum-select.is-locked {
          border-color: #d97706;
          font-weight: 600;
          color: #78350f;
        }
        .gsum-select.is-locked:focus {
          box-shadow: 0 0 0 2px rgba(217, 119, 6, 0.2);
        }
        .gsum-only-badge {
          font-family: var(--ss-font-mono, 'JetBrains Mono', monospace);
          font-size: 12px;
          color: #64748b;
          background: #f1f5f9;
          padding: 6px 10px;
          border-radius: 8px;
          border: 1px solid #e2e7ef;
          grid-column: 2 / 4;
        }
        .gsum-reset-btn {
          background: #ffffff;
          border: 1px solid #fcd34d;
          color: #92400e;
          border-radius: 7px;
          padding: 6px 9px;
          font: inherit;
          font-size: 11.5px;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
        }
        .gsum-reset-btn:hover { background: #fef3c7; }
        .gsum-reset-placeholder {
          width: 0;
        }

        .gsum-empty {
          padding: 28px 18px;
          text-align: center;
          border: 1px dashed #cbd5e1;
          border-radius: 12px;
          color: #64748b;
          font-size: 13.5px;
        }

        .gsum-footer {
          padding: 14px 22px;
          border-top: 1px solid #e2e7ef;
          background: #f6f8fb;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          flex-shrink: 0;
        }
        .gsum-footer-left {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .gsum-clear-btn {
          background: none;
          border: none;
          padding: 4px 2px;
          font: inherit;
          font-size: 12.5px;
          font-weight: 600;
          color: #b45309;
          cursor: pointer;
        }
        .gsum-clear-btn:hover { text-decoration: underline; }
        .gsum-lock-summary {
          font-size: 12.5px;
          color: #43536b;
          font-weight: 500;
        }
        .gsum-footer-actions {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-left: auto;
        }
        .gsum-cancel-btn {
          background: #ffffff;
          color: #43536b;
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          padding: 9px 15px;
          font: inherit;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .gsum-cancel-btn:hover { background: #f1f5f9; }
        .gsum-done-btn {
          background: #0d3460;
          color: #ffffff;
          border: none;
          border-radius: 8px;
          padding: 9px 18px;
          font: inherit;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.15s ease;
        }
        .gsum-done-btn:hover { background: #144985; }

        @media (max-width: 640px) {
          .gsum-overlay { align-items: flex-end; padding: 0; }
          .gsum-panel {
            width: 100%;
            max-height: 92dvh;
            border-radius: 18px 18px 0 0;
            border-bottom: none;
          }
          .gsum-header { padding: 14px 16px; }
          .gsum-close-btn { width: 42px; height: 42px; align-items: center; justify-content: center; }
          .gsum-body { padding: 14px 16px 18px; -webkit-overflow-scrolling: touch; }
          .gsum-cheatsheet-grid { grid-template-columns: 1fr; }
          .gsum-unit-row {
            grid-template-columns: 1fr auto;
            gap: 7px 8px;
          }
          .gsum-select {
            grid-column: 1 / -1;
            font-size: 16px;
            min-height: 42px;
          }
          .gsum-only-badge {
            grid-column: 1 / -1;
          }
          .gsum-reset-btn {
            grid-row: 1;
            grid-column: 2;
          }
          .gsum-footer { padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)); }
          .gsum-footer-actions { width: 100%; }
          .gsum-cancel-btn, .gsum-done-btn { flex: 1; min-height: 44px; text-align: center; }
        }
      `}</style>

      <div className="gsum-panel">
        <div className="gsum-header">
          <div>
            <h2 id="gsum-title" className="gsum-title">
              {mode === 'timetable'
                ? 'Which groups to sign up for'
                : "I can't choose groups for all my modules"}
            </h2>
            <p className="gsum-subtitle">
              {mode === 'timetable'
                ? 'Here are the exact groups to pick on the UP Portal. Stuck in a different group? Just pick it in the dropdown below.'
                : 'Stuck in a group the portal won’t let you change? Just pick that group below and leave everything else on “Any group”.'}
            </p>
          </div>
          <button type="button" className="gsum-close-btn" onClick={onClose} aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        <div className="gsum-body">
          <div className="gsum-cheeky-banner" role="note">
            <span className="gsum-cheeky-emoji" aria-hidden="true">🤫</span>
            <div>
              <p className="gsum-cheeky-title">
                Psst — the first few weeks of lectures don&apos;t really matter anyway
              </p>
              <p className="gsum-cheeky-text">
                Nobody checks attendance in Week 1, and every group covers the same slides. Mostly worry about{' '}
                <strong>Practicals</strong> and <strong>Tutorials</strong> — only pick a <strong>Lecture</strong> below if the portal genuinely won&apos;t let you move.
              </p>
            </div>
          </div>

          {mode === 'timetable' && moduleGroups.length > 0 && (
            <section>
              <div className="gsum-section-head">
                <h3 className="gsum-section-title">
                  Your sign-up list ({semester === 'S1' ? 'Semester 1' : 'Semester 2'})
                </h3>
                <button
                  type="button"
                  className={`gsum-copy-btn ${copied ? 'copied' : ''}`}
                  onClick={handleCopySignUpList}
                >
                  {copied ? '✓ Copied list' : 'Copy sign-up list'}
                </button>
              </div>

              <div className="gsum-cheatsheet-grid">
                {moduleGroups.map(({ module, theme, units: modUnits }) => (
                  <div className="gsum-cheat-card" key={module}>
                    <div className="gsum-cheat-mod">
                      <span className="gsum-mod-dot" style={{ background: theme.border }} />
                      <span>{module}</span>
                    </div>
                    <div className="gsum-cheat-pills">
                      {modUnits.flatMap((row) => {
                        const isLocked = Boolean(getDraftLockForRow(row));
                        const summary = getPlannedSummaryForRow(row);
                        if (summary.isMixedAssigned && !isLocked) {
                          return summary.details.map((d) => (
                            <span
                              key={d.unit.unitKey}
                              className="gsum-cheat-pill"
                              title={`${formatActivityLabel(d.unit)}: ${d.group}`}
                            >
                              <span>{formatShortActivityLabel(d.unit)}:</span>
                              <strong>{d.group}</strong>
                            </span>
                          ));
                        }
                        return [
                          <span
                            key={row.unitKey}
                            className={`gsum-cheat-pill ${isLocked ? 'is-locked' : ''}`}
                            title={`${formatActivityLabel(row)}: ${summary.group}${isLocked ? ' (locked)' : ''}`}
                          >
                            {isLocked && <LockIcon size={11} />}
                            <span>{formatShortActivityLabel(row)}:</span>
                            <strong>{summary.group}</strong>
                          </span>,
                        ];
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section>
            <div className="gsum-section-head">
              <h3 className="gsum-section-title">
                Stuck in a group? Pick it here ({activeDraftCount} set)
              </h3>
            </div>

            {moduleGroups.length === 0 ? (
              <div className="gsum-empty">
                Select at least one enrolled module first to see its groups.
              </div>
            ) : (
              <div className="gsum-locks-list">
                {moduleGroups.map(({ module, theme, units: modUnits }) => (
                  <div className="gsum-mod-card" key={module}>
                    <div className="gsum-mod-header">
                      <div className="gsum-cheat-mod">
                        <span className="gsum-mod-dot" style={{ background: theme.border }} />
                        <span>{module}</span>
                      </div>
                      <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 500 }}>
                        {modUnits.length} part{modUnits.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div>
                      {modUnits.map((row) => {
                        const forcedGroup = getDraftLockForRow(row);
                        const isLocked = Boolean(forcedGroup);
                        const summary = mode === 'timetable' ? getPlannedSummaryForRow(row) : null;
                        const singleOptionOnly = row.options.length <= 1;
                        const hasMultiplePeriods = (row.sourceUnits?.length || 1) > 1;

                        return (
                          <div
                            className={`gsum-unit-row ${isLocked ? 'is-locked' : ''}`}
                            key={row.unitKey}
                          >
                            <div className="gsum-unit-info">
                              <span className="gsum-unit-name">
                                {isLocked && <LockIcon size={12} />}
                                <span>
                                  {formatActivityLabel(row)}
                                  {hasMultiplePeriods ? ' (all)' : ''}
                                </span>
                              </span>
                              <span className="gsum-unit-sub">
                                {isLocked
                                  ? `Locked to ${forcedGroup}${hasMultiplePeriods ? ' for all lectures' : ''}`
                                  : mode === 'timetable'
                                    ? summary?.isMixedAssigned
                                      ? `Mixed (${summary.details.map((d) => `${d.unit.period} ${d.group}`).join(', ')})`
                                      : `Currently ${summary?.group || ''}`
                                    : `${row.options.length} option${row.options.length === 1 ? '' : 's'}`}
                              </span>
                            </div>

                            {singleOptionOnly ? (
                              <div className="gsum-only-badge">
                                Only {row.options[0]?.group || '1 group'} available
                                {row.options[0] && formatOptionSchedule(row.options[0])
                                  ? ` — ${formatOptionSchedule(row.options[0])}`
                                  : ''}
                              </div>
                            ) : (
                              <>
                                <select
                                  id={`lock-select-${row.unitKey}`}
                                  aria-label={`${module} ${formatActivityLabel(row)} group`}
                                  className={`gsum-select ${isLocked ? 'is-locked' : ''}`}
                                  value={forcedGroup}
                                  onChange={(e) => setRowLockGroup(row, e.target.value)}
                                >
                                  <option value="">
                                    Any group (let StudyStack choose)
                                  </option>
                                  {row.options.map((opt) => {
                                    const sched = formatOptionSchedule(opt);
                                    return (
                                      <option key={opt.group} value={opt.group}>
                                        Must be {opt.group}{sched ? ` — ${sched}` : ''}
                                      </option>
                                    );
                                  })}
                                </select>
                                {isLocked ? (
                                  <button
                                    type="button"
                                    className="gsum-reset-btn"
                                    onClick={() => setRowLockGroup(row, '')}
                                    title="Let StudyStack choose any group again"
                                  >
                                    Reset
                                  </button>
                                ) : (
                                  <span className="gsum-reset-placeholder" aria-hidden="true" />
                                )}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="gsum-footer">
          <div className="gsum-footer-left">
            {activeDraftCount > 0 ? (
              <button
                type="button"
                className="gsum-clear-btn"
                onClick={() => setDraftLocks({})}
              >
                Clear all ({activeDraftCount})
              </button>
            ) : (
              <span className="gsum-lock-summary">
                All modules flexible — StudyStack picks the best groups
              </span>
            )}
          </div>
          <div className="gsum-footer-actions">
            <button type="button" className="gsum-cancel-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="gsum-done-btn" onClick={handlePrimaryAction}>
              {mode === 'timetable'
                ? needsReSolve
                  ? 'Rebuild timetable with these groups'
                  : 'Done'
                : activeDraftCount > 0
                  ? `Save (${activeDraftCount} set)`
                  : 'Done'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default GroupsSignUpModal;
