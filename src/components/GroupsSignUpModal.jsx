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

function LockIcon({ locked = false, size = 13 }) {
  if (locked) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
        <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
      <path d="M7 11V7a5 5 0 0 1 9.9-1"></path>
    </svg>
  );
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
    return Array.from(byMod.entries()).map(([module, modUnits]) => ({
      module,
      theme: moduleThemesMap[module] || { bg: '#eff6ff', border: '#93c5fd', text: '#1d4ed8' },
      units: modUnits,
    }));
  }, [units, moduleThemesMap]);

  const getPlannedGroup = (unit) => {
    const direct = selectedGroups?.[unit.unitKey];
    if (direct) return direct;
    const base = selectedGroups?.[`${unit.module}_${unit.activity}`];
    if (base) return base;
    return unit.options?.[0]?.group || '';
  };

  const getDraftLockForUnit = (unit) => {
    if (draftLocks[unit.unitKey]) return draftLocks[unit.unitKey];
    if (draftLocks[`${unit.module}_${unit.activity}`]) {
      return draftLocks[`${unit.module}_${unit.activity}`];
    }
    return '';
  };

  const toggleUnitLock = (unit) => {
    const currentForced = getDraftLockForUnit(unit);
    setDraftLocks((prev) => {
      const next = { ...prev };
      if (currentForced) {
        delete next[unit.unitKey];
        // Also clear base lecture key if present when toggling an unmixed or mixed period off
        if (!unit.isMixed || next[`${unit.module}_${unit.activity}`]) {
          delete next[`${unit.module}_${unit.activity}`];
        }
        return next;
      }

      const defaultGroup =
        (mode === 'timetable' ? getPlannedGroup(unit) : '') ||
        unit.options?.[0]?.group ||
        'G01';

      next[unit.unitKey] = defaultGroup;
      return next;
    });
  };

  const setUnitLockGroup = (unit, groupCode) => {
    setDraftLocks((prev) => ({
      ...prev,
      [unit.unitKey]: groupCode,
    }));
  };

  const activeDraftCount = useMemo(() => {
    let count = 0;
    for (const unit of units) {
      if (getDraftLockForUnit(unit)) count++;
    }
    return count;
  }, [units, draftLocks]);

  const needsReSolve = useMemo(() => {
    if (mode !== 'timetable') return false;
    if (!locksEqual(draftLocks, lockedGroups)) return true;
    // Also re-solve if a locked group doesn't match what's currently on the timetable
    return units.some((unit) => {
      const locked = getDraftLockForUnit(unit);
      if (!locked) return false;
      return getPlannedGroup(unit) !== locked;
    });
  }, [mode, draftLocks, lockedGroups, units, selectedGroups]);

  const handleCopySignUpList = async () => {
    const semLabel = semester === 'S1' ? 'Semester 1' : 'Semester 2';
    const lines = moduleGroups.map(({ module, units: modUnits }) => {
      const parts = modUnits.map((u) => {
        const grp = getPlannedGroup(u);
        const locked = Boolean(getDraftLockForUnit(u));
        return `${formatShortActivityLabel(u)}: ${grp}${locked ? ' (locked)' : ''}`;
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
    // Keep only locks that correspond to currently active units (or base keys)
    const cleanLocks = {};
    for (const unit of units) {
      const val = getDraftLockForUnit(unit);
      if (val && unit.options.some((o) => o.group === val)) {
        cleanLocks[unit.unitKey] = val;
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
          width: min(740px, 100%);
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
          margin: 3px 0 0;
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
          gap: 12px;
          align-items: flex-start;
          padding: 12px 14px;
          border-radius: 12px;
          background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%);
          border: 1px solid #fcd34d;
          color: #78350f;
        }
        .gsum-cheeky-emoji {
          font-size: 18px;
          line-height: 1.2;
          flex-shrink: 0;
          margin-top: 1px;
        }
        .gsum-cheeky-title {
          font-size: 13.5px;
          font-weight: 700;
          color: #92400e;
          margin: 0 0 3px;
        }
        .gsum-cheeky-text {
          font-size: 12.5px;
          line-height: 1.5;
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
          grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
          gap: 10px;
        }
        .gsum-cheat-card {
          background: #f8fafc;
          border: 1px solid #e2e7ef;
          border-radius: 11px;
          padding: 11px 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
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
        .gsum-cheat-pill strong {
          color: #0d3460;
        }
        .gsum-cheat-pill.is-locked {
          background: #fffbeb;
          border-color: #f59e0b;
          color: #92400e;
        }
        .gsum-cheat-pill.is-locked strong {
          color: #92400e;
        }

        /* Forced / Locked Groups Controls */
        .gsum-locks-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .gsum-mod-lock-card {
          border: 1px solid #e2e7ef;
          border-radius: 12px;
          background: #ffffff;
          overflow: hidden;
        }
        .gsum-mod-lock-header {
          padding: 9px 13px;
          background: #f8fafc;
          border-bottom: 1px solid #edf2f7;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .gsum-unit-rows {
          display: flex;
          flex-direction: column;
        }
        .gsum-unit-row {
          padding: 10px 13px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          border-top: 1px solid #f1f5f9;
        }
        .gsum-unit-row:first-child { border-top: none; }
        .gsum-unit-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
        }
        .gsum-unit-meta {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .gsum-unit-name {
          font-size: 13px;
          font-weight: 600;
          color: #0d1b2e;
        }
        .gsum-unit-planned {
          font-family: var(--ss-font-mono, 'JetBrains Mono', monospace);
          font-size: 11.5px;
          color: #43536b;
          background: #eff3f8;
          padding: 2px 7px;
          border-radius: 5px;
        }
        .gsum-lock-toggle {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 11px;
          border-radius: 8px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #43536b;
          font: inherit;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.12s ease;
        }
        .gsum-lock-toggle:hover {
          border-color: #94a3b8;
          background: #f8fafc;
          color: #0d1b2e;
        }
        .gsum-lock-toggle.locked {
          background: #fef3c7;
          border-color: #d97706;
          color: #92400e;
        }
        .gsum-forced-picker {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
          padding: 8px 10px;
          border-radius: 8px;
          background: #fffbeb;
          border: 1px solid #fde68a;
        }
        .gsum-forced-label {
          font-size: 12px;
          font-weight: 600;
          color: #92400e;
          white-space: nowrap;
        }
        .gsum-forced-select {
          flex: 1;
          min-width: 200px;
          font-family: var(--ss-font-mono, 'JetBrains Mono', monospace);
          font-size: 12.5px;
          font-weight: 500;
          padding: 6px 10px;
          border-radius: 7px;
          border: 1px solid #f59e0b;
          background: #ffffff;
          color: #0d1b2e;
          cursor: pointer;
        }
        .gsum-forced-select:focus {
          outline: none;
          box-shadow: 0 0 0 2px rgba(217, 119, 6, 0.2);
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
          .gsum-forced-select { font-size: 16px; min-height: 40px; }
          .gsum-lock-toggle { min-height: 38px; }
          .gsum-footer { padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)); }
          .gsum-footer-actions { width: 100%; }
          .gsum-cancel-btn, .gsum-done-btn { flex: 1; min-height: 44px; text-align: center; }
        }
      `}</style>

      <div className="gsum-panel">
        <div className="gsum-header">
          <div>
            <h2 id="gsum-title" className="gsum-title">
              {mode === 'timetable' ? 'Group Sign-Up & Forced Groups' : 'Forced Groups & Sign-Up Locks'}
            </h2>
            <p className="gsum-subtitle">
              {mode === 'timetable'
                ? 'See exactly which groups to sign up for on the UP Portal, or lock groups you are forced into.'
                : 'Stuck in a specific Practical, Tutorial, or Lecture group? Lock it here so StudyStack builds around it.'}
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
                Nobody&apos;s taking attendance in a 400-seat hall during Week 1, and everyone covers the same slides.
                Only lock a <strong>Lecture</strong> if the portal genuinely traps you there — focus mostly on{' '}
                <strong>Practicals</strong> and <strong>Tutorials</strong> where sign-up spots actually matter.
              </p>
            </div>
          </div>

          {mode === 'timetable' && moduleGroups.length > 0 && (
            <section>
              <div className="gsum-section-head">
                <h3 className="gsum-section-title">
                  What to sign up for ({semester === 'S1' ? 'Semester 1' : 'Semester 2'})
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
                      {modUnits.map((unit) => {
                        const planned = getPlannedGroup(unit);
                        const isLocked = Boolean(getDraftLockForUnit(unit));
                        return (
                          <span
                            key={unit.unitKey}
                            className={`gsum-cheat-pill ${isLocked ? 'is-locked' : ''}`}
                            title={`${formatActivityLabel(unit)}: ${planned}${isLocked ? ' (forced/locked)' : ''}`}
                          >
                            {isLocked && <LockIcon locked size={11} />}
                            <span>{formatShortActivityLabel(unit)}:</span>
                            <strong>{planned}</strong>
                          </span>
                        );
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
                Can&apos;t change a group? Lock your forced groups ({activeDraftCount} locked)
              </h3>
            </div>

            {moduleGroups.length === 0 ? (
              <div className="gsum-empty">
                Select at least one enrolled module first to see and lock its groups.
              </div>
            ) : (
              <div className="gsum-locks-list">
                {moduleGroups.map(({ module, theme, units: modUnits }) => (
                  <div className="gsum-mod-lock-card" key={module}>
                    <div className="gsum-mod-lock-header">
                      <div className="gsum-cheat-mod">
                        <span className="gsum-mod-dot" style={{ background: theme.border }} />
                        <span>{module}</span>
                      </div>
                      <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 500 }}>
                        {modUnits.length} activit{modUnits.length === 1 ? 'y' : 'ies'}
                      </span>
                    </div>

                    <div className="gsum-unit-rows">
                      {modUnits.map((unit) => {
                        const forcedGroup = getDraftLockForUnit(unit);
                        const isLocked = Boolean(forcedGroup);
                        const planned = mode === 'timetable' ? getPlannedGroup(unit) : '';
                        const singleOptionOnly = unit.options.length <= 1;

                        return (
                          <div className="gsum-unit-row" key={unit.unitKey}>
                            <div className="gsum-unit-top">
                              <div className="gsum-unit-meta">
                                <span className="gsum-unit-name">{formatActivityLabel(unit)}</span>
                                {mode === 'timetable' ? (
                                  <span className="gsum-unit-planned">
                                    Sign up: {planned}
                                  </span>
                                ) : (
                                  <span className="gsum-unit-planned">
                                    {unit.options.length === 1
                                      ? `Only ${unit.options[0].group}`
                                      : `${unit.options.length} groups`}
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                className={`gsum-lock-toggle ${isLocked ? 'locked' : ''}`}
                                onClick={() => toggleUnitLock(unit)}
                                aria-pressed={isLocked}
                              >
                                <LockIcon locked={isLocked} size={13} />
                                <span>
                                  {isLocked
                                    ? `Forced: ${forcedGroup}`
                                    : singleOptionOnly
                                      ? 'Only 1 group'
                                      : "Can't change group"}
                                </span>
                              </button>
                            </div>

                            {isLocked && (
                              <div className="gsum-forced-picker">
                                <label
                                  htmlFor={`lock-select-${unit.unitKey}`}
                                  className="gsum-forced-label"
                                >
                                  Forced into group:
                                </label>
                                <select
                                  id={`lock-select-${unit.unitKey}`}
                                  className="gsum-forced-select"
                                  value={forcedGroup}
                                  onChange={(e) => setUnitLockGroup(unit, e.target.value)}
                                >
                                  {unit.options.map((opt) => {
                                    const sched = formatOptionSchedule(opt);
                                    return (
                                      <option key={opt.group} value={opt.group}>
                                        {opt.group}{sched ? ` — ${sched}` : ''}
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>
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
                Clear all locks ({activeDraftCount})
              </button>
            ) : (
              <span className="gsum-lock-summary">
                No forced groups — full flexibility enabled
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
                  ? 'Re-generate around locked groups'
                  : 'Done'
                : activeDraftCount > 0
                  ? `Save locks (${activeDraftCount})`
                  : 'Done'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default GroupsSignUpModal;
