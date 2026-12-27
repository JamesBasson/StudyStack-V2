import React from 'react';

/** Full-screen overlay shown while the solver runs, or briefly with a reassuring notice when clashes are found. */
export function GeneratingOverlay({ show, label, notice }) {
  if (!show && !notice) return null;

  return (
    <div
      className="generating-overlay"
      role={notice ? 'alertdialog' : 'status'}
      aria-live="polite"
      aria-modal={notice ? 'true' : undefined}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.38)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 1000,
      }}
    >
      <div
        style={{
          background: 'var(--bg, #fff)',
          borderRadius: 16,
          padding: notice ? '28px 30px' : '28px 36px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 12,
          boxShadow: '0 16px 48px rgba(0, 0, 0, 0.2)',
          minWidth: 220,
          maxWidth: 400,
          width: '100%',
        }}
      >
        {notice ? (
          <>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: '#fef3c7',
                border: '1px solid #fde68a',
                color: '#b45309',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              aria-hidden="true"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <div style={{ fontSize: 17, fontWeight: 700, color: '#0d1b2e', lineHeight: 1.3 }}>
              {notice.title}
            </div>
            <div style={{ fontSize: 13.5, color: '#43536b', lineHeight: 1.5 }}>
              {notice.message}
            </div>
            {notice.onDismiss && (
              <button
                type="button"
                onClick={notice.onDismiss}
                style={{
                  marginTop: 6,
                  padding: '9px 18px',
                  borderRadius: 9,
                  border: 'none',
                  background: 'var(--ss-navy, #0d3460)',
                  color: '#ffffff',
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                {notice.buttonLabel || 'View my timetable'}
              </button>
            )}
          </>
        ) : (
          <>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                border: '3px solid var(--bg-subtle, #e5e7eb)',
                borderTopColor: 'var(--ss-navy, #0d3460)',
                animation: 'generating-spin 0.7s linear infinite',
              }}
            />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted, #475569)' }}>
              {label}
            </span>
          </>
        )}
      </div>
      <style>{`
        @keyframes generating-spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
