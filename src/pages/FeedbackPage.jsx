import React, { useEffect, useState } from 'react';
import { NavLink } from '../components/NavLink.jsx';
import { useSeo } from '../lib/useSeo.js';
import { FEEDBACK_AREAS, FEEDBACK_KINDS, submitFeedback } from '../lib/feedbackStore.js';

export function FeedbackPage({ session, onNavigate }) {
  useSeo({
    title: 'Feedback & Bug Reports | StudyStack',
    description: 'Suggest a new feature or report a bug on StudyStack to help improve the UP timetable generator and textbook marketplace.',
    path: '/feedback',
  });

  const [kind, setKind] = useState('feature');
  const [area, setArea] = useState('generator');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [contactEmail, setContactEmail] = useState(session?.email || '');
  const [website, setWebsite] = useState(''); // Honeypot trap for bots
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(null);

  useEffect(() => {
    if (session?.email) {
      setContactEmail((prev) => prev || session.email);
    }
  }, [session?.email]);

  const isBug = kind === 'bug';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const saved = await submitFeedback({
        kind,
        area,
        title,
        description,
        contactEmail,
        website,
      });
      setSubmitted(saved);
      setTitle('');
      setDescription('');
    } catch (err) {
      setError(err?.message || 'Could not send your report right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setSubmitted(null);
    setError('');
  };

  return (
    <div className="fb-root">
      <style>{`
        .fb-root {
          font-family: var(--ss-font-body, 'Plus Jakarta Sans', sans-serif);
          color: #0d1b2e;
          background: #f6f8fb;
          min-height: 100vh;
          min-height: 100dvh;
          display: flex;
          flex-direction: column;
          line-height: 1.6;
          overflow-x: hidden;
          -webkit-text-size-adjust: 100%;
        }
        .fb-root, .fb-root *, .fb-root *::before, .fb-root *::after { box-sizing: border-box; }

        .fb-topbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 14px clamp(16px, 4vw, 48px);
          background: rgba(255, 255, 255, 0.92);
          -webkit-backdrop-filter: blur(10px);
          backdrop-filter: blur(10px);
          border-bottom: 1px solid #e2e7ef;
          position: sticky;
          top: 0;
          z-index: 10;
        }

        .fb-back {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          background: none;
          border: none;
          font: inherit;
          font-size: 13.5px;
          font-weight: 600;
          color: #43536b;
          padding: 8px 10px;
          margin-left: -10px;
          border-radius: 8px;
          text-decoration: none;
          cursor: pointer;
          transition: color 0.15s ease, background 0.15s ease;
        }
        .fb-back:hover { color: #0d3460; background: #eff3f8; }

        .fb-brand {
          display: flex;
          align-items: center;
          gap: 9px;
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-weight: 700;
          font-size: 17px;
          letter-spacing: -0.025em;
          color: #0d3460;
          text-decoration: none;
        }
        .fb-brand-logo {
          width: 24px;
          height: 24px;
          object-fit: contain;
        }

        .fb-content {
          max-width: 680px;
          margin: 0 auto;
          padding: 52px clamp(16px, 4vw, 32px) 72px;
          width: 100%;
        }

        .fb-kicker {
          display: block;
          font-size: 13px;
          font-weight: 600;
          color: #1d5cd1;
          margin-bottom: 10px;
        }

        .fb-title {
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-size: clamp(28px, 4.2vw, 38px);
          font-weight: 700;
          color: #0d1b2e;
          line-height: 1.14;
          margin: 0 0 12px;
          letter-spacing: -0.03em;
          text-wrap: balance;
        }

        .fb-subtitle {
          font-size: 15.5px;
          color: #43536b;
          margin: 0 0 32px;
          line-height: 1.6;
          max-width: 58ch;
        }

        .fb-card {
          background: #ffffff;
          border: 1px solid #e2e7ef;
          border-radius: 14px;
          padding: 28px;
          box-shadow: 0 1px 2px rgba(13, 27, 46, 0.04);
        }

        .fb-form {
          display: flex;
          flex-direction: column;
          gap: 20px;
        }

        .fb-field {
          display: flex;
          flex-direction: column;
          gap: 7px;
        }

        .fb-label-row {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 12px;
        }

        .fb-label {
          font-size: 13.5px;
          font-weight: 600;
          color: #0d1b2e;
        }

        .fb-hint {
          font-size: 12.5px;
          color: #64748b;
        }

        .fb-kind-toggle {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
          background: #f1f4f9;
          padding: 4px;
          border-radius: 10px;
          border: 1px solid #e2e7ef;
        }

        .fb-kind-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          font: inherit;
          font-size: 13.5px;
          font-weight: 600;
          color: #43536b;
          background: transparent;
          border: 1px solid transparent;
          border-radius: 7px;
          padding: 10px 12px;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
        }
        .fb-kind-btn:hover { color: #0d1b2e; }
        .fb-kind-btn.active {
          background: #ffffff;
          color: #0d3460;
          border-color: #dce3ee;
          box-shadow: 0 1px 2px rgba(13, 27, 46, 0.06);
        }
        .fb-kind-btn.active.is-bug {
          color: #9a3412;
        }

        .fb-input,
        .fb-select,
        .fb-textarea {
          width: 100%;
          font: inherit;
          font-size: 14.5px;
          color: #0d1b2e;
          background: #ffffff;
          border: 1px solid #cfd8e4;
          border-radius: 9px;
          padding: 11px 13px;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .fb-input::placeholder,
        .fb-textarea::placeholder {
          color: #8795a8;
        }
        .fb-input:focus,
        .fb-select:focus,
        .fb-textarea:focus {
          outline: none;
          border-color: #1d5cd1;
          box-shadow: 0 0 0 3px rgba(29, 92, 209, 0.14);
        }

        .fb-textarea {
          min-height: 136px;
          resize: vertical;
          line-height: 1.55;
        }

        .fb-select {
          appearance: none;
          background-image: url("data:image/svg+xml,%3Csvg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%2343536b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' xmlns='http://www.w3.org/2000/svg'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
          background-repeat: no-repeat;
          background-position: right 12px center;
          padding-right: 38px;
          cursor: pointer;
        }

        .fb-error {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          background: #fef2f2;
          border: 1px solid #fecaca;
          color: #991b1b;
          font-size: 13.5px;
          font-weight: 500;
          padding: 12px 14px;
          border-radius: 9px;
          line-height: 1.45;
        }

        .fb-actions {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding-top: 4px;
          flex-wrap: wrap;
        }

        .fb-submit {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          font: inherit;
          font-size: 14.5px;
          font-weight: 600;
          color: #ffffff;
          background: #0d3460;
          border: none;
          border-radius: 9px;
          padding: 12px 22px;
          cursor: pointer;
          transition: background 0.15s ease, transform 0.15s ease, opacity 0.15s ease;
        }
        .fb-submit:hover:not(:disabled) {
          background: #14437a;
          transform: translateY(-1px);
        }
        .fb-submit:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        .fb-privacy {
          font-size: 12.5px;
          color: #64748b;
          margin: 16px 0 0;
          text-align: center;
        }

        .fb-success {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 14px;
        }
        .fb-success-icon {
          width: 44px;
          height: 44px;
          border-radius: 12px;
          background: #ecfdf5;
          border: 1px solid #a7f3d0;
          color: #047857;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .fb-success h2 {
          font-family: var(--ss-font-display, 'Bricolage Grotesque', sans-serif);
          font-size: 23px;
          font-weight: 700;
          letter-spacing: -0.025em;
          margin: 0;
          color: #0d1b2e;
        }
        .fb-success p {
          margin: 0;
          font-size: 14.5px;
          color: #43536b;
          line-height: 1.6;
        }
        .fb-success-summary {
          width: 100%;
          background: #f6f8fb;
          border: 1px solid #e2e7ef;
          border-radius: 10px;
          padding: 13px 15px;
          font-size: 13.5px;
          color: #334155;
        }
        .fb-success-summary strong {
          display: block;
          color: #0d1b2e;
          margin-bottom: 2px;
        }
        .fb-success-actions {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
          margin-top: 6px;
        }
        .fb-secondary-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font: inherit;
          font-size: 14px;
          font-weight: 600;
          color: #0d3460;
          background: #ffffff;
          border: 1px solid #cfd8e4;
          border-radius: 9px;
          padding: 11px 18px;
          cursor: pointer;
          text-decoration: none;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .fb-secondary-btn:hover {
          background: #f1f5f9;
          border-color: #94a3b8;
        }

        .fb-footer {
          padding: 24px clamp(16px, 4vw, 48px) calc(24px + env(safe-area-inset-bottom, 0px));
          text-align: center;
          font-size: 12.5px;
          color: #64748b;
          border-top: 1px solid #e2e7ef;
          background: #ffffff;
          margin-top: auto;
        }

        @media (max-width: 640px) {
          .fb-topbar { position: static; padding: 10px 16px; }
          .fb-back { min-height: 44px; padding: 0 6px; }
          .fb-content { padding: 30px 16px 48px; }
          .fb-subtitle { font-size: 14.5px; margin-bottom: 24px; }
          .fb-card { padding: 20px 16px; }
          .fb-submit, .fb-secondary-btn { width: 100%; min-height: 46px; }
          .fb-actions { flex-direction: column; align-items: stretch; }
          .fb-success-actions { width: 100%; flex-direction: column; align-items: stretch; }
        }
      `}</style>

      <header className="fb-topbar">
        <NavLink view="landing" onNavigate={onNavigate} className="fb-back">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6"></polyline>
          </svg>
          Back to home
        </NavLink>
        <NavLink view="landing" onNavigate={onNavigate} className="fb-brand">
          <img src="/studystack-mark.png" alt="" className="fb-brand-logo" />
          <span>StudyStack</span>
        </NavLink>
      </header>

      <main className="fb-content">
        <span className="fb-kicker">Help improve StudyStack</span>
        <h1 className="fb-title">Suggest a feature or report a bug</h1>
        <p className="fb-subtitle">
          Spotted something broken, a module that didn&apos;t parse right, or an idea that would make scheduling easier? Send it straight to the developer.
        </p>

        <section className="fb-card" aria-live="polite">
          {submitted ? (
            <div className="fb-success">
              <div className="fb-success-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
              </div>
              <h2>{submitted.kind === 'bug' ? 'Bug report received' : 'Suggestion received'}</h2>
              <p>
                Thanks for taking the time to help make StudyStack better.
                {submitted.contactEmail ? ' If we need more details, we will reach out to your email.' : ''}
              </p>
              <div className="fb-success-summary">
                <strong>{submitted.title}</strong>
                <span>{FEEDBACK_AREAS.find((a) => a.id === submitted.area)?.label || 'Website / other'}</span>
              </div>
              <div className="fb-success-actions">
                <button type="button" className="fb-submit" onClick={handleReset}>
                  Submit another
                </button>
                <NavLink view="generator" onNavigate={onNavigate} className="fb-secondary-btn">
                  Back to timetable generator
                </NavLink>
              </div>
            </div>
          ) : (
            <form className="fb-form" onSubmit={handleSubmit} noValidate>
              {/* Offscreen honeypot field: hidden from humans and screen readers, catches simple bots */}
              <div
                aria-hidden="true"
                style={{ position: 'absolute', left: '-10000px', top: 'auto', width: 1, height: 1, overflow: 'hidden' }}
              >
                <label htmlFor="fb-website">Leave this field empty</label>
                <input
                  id="fb-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>
              <div className="fb-field">
                <span className="fb-label">What are you sending?</span>
                <div className="fb-kind-toggle" role="radiogroup" aria-label="Report type">
                  {FEEDBACK_KINDS.map((option) => {
                    const active = kind === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`fb-kind-btn ${active ? 'active' : ''} ${option.id === 'bug' ? 'is-bug' : ''}`}
                        onClick={() => setKind(option.id)}
                      >
                        {option.id === 'feature' ? (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M9 18h6"></path>
                            <path d="M10 22h4"></path>
                            <path d="M12 2a7 7 0 0 0-4 12.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26A7 7 0 0 0 12 2z"></path>
                          </svg>
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="8" y="6" width="8" height="14" rx="4"></rect>
                            <path d="M19 7l-3 2"></path>
                            <path d="M5 7l3 2"></path>
                            <path d="M19 19l-3-2"></path>
                            <path d="M5 19l3-2"></path>
                            <path d="M20 13h-4"></path>
                            <path d="M4 13h4"></path>
                            <path d="M10 4l1 2"></path>
                            <path d="M14 4l-1 2"></path>
                          </svg>
                        )}
                        <span>{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="fb-field">
                <label className="fb-label" htmlFor="fb-area">Where is this about?</label>
                <select
                  id="fb-area"
                  className="fb-select"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                >
                  {FEEDBACK_AREAS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="fb-field">
                <div className="fb-label-row">
                  <label className="fb-label" htmlFor="fb-title">Title</label>
                  <span className="fb-hint">{title.length}/140</span>
                </div>
                <input
                  id="fb-title"
                  type="text"
                  className="fb-input"
                  maxLength={140}
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={isBug ? 'e.g. STK 110 practicals show the wrong time' : 'e.g. Export timetable straight to Google Calendar'}
                />
              </div>

              <div className="fb-field">
                <div className="fb-label-row">
                  <label className="fb-label" htmlFor="fb-description">
                    {isBug ? 'What happened & how to reproduce it?' : 'Describe your idea'}
                  </label>
                  <span className="fb-hint">{description.length}/2000</span>
                </div>
                <textarea
                  id="fb-description"
                  className="fb-textarea"
                  maxLength={2000}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={
                    isBug
                      ? 'Tell us what you clicked, what you expected to happen, and what happened instead. Mention module codes or your device (laptop / phone) if helpful.'
                      : 'Explain what you would like to see and how it would make planning your semester easier.'
                  }
                />
              </div>

              <div className="fb-field">
                <div className="fb-label-row">
                  <label className="fb-label" htmlFor="fb-email">Contact email</label>
                  <span className="fb-hint">Optional — if you&apos;d like a reply</span>
                </div>
                <input
                  id="fb-email"
                  type="email"
                  className="fb-input"
                  maxLength={160}
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="u12345678@tuks.co.za"
                />
              </div>

              {error && (
                <div className="fb-error" role="alert">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }}>
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="8" x2="12" y2="12"></line>
                    <line x1="12" y1="16" x2="12.01" y2="16"></line>
                  </svg>
                  <span>{error}</span>
                </div>
              )}

              <div className="fb-actions">
                <button type="submit" className="fb-submit" disabled={submitting}>
                  {submitting
                    ? 'Sending…'
                    : isBug
                      ? 'Submit bug report'
                      : 'Send suggestion'}
                </button>
                <span className="fb-hint">No account required</span>
              </div>
            </form>
          )}
        </section>

        <p className="fb-privacy">
          Reports go privately to the developer — nothing you submit is posted publicly.
        </p>
      </main>

      <footer className="fb-footer">
        © {new Date().getFullYear()} StudyStack. Independent student project — not affiliated with or endorsed by the University of Pretoria.
      </footer>
    </div>
  );
}

export default FeedbackPage;
