import { supabase } from './supabaseClient.js';
import { trackError, trackEvent } from './analytics.js';

export const FEEDBACK_KINDS = [
  { id: 'feature', label: 'Feature suggestion' },
  { id: 'bug', label: 'Bug report' },
];

export const FEEDBACK_AREAS = [
  { id: 'generator', label: 'Timetable generator' },
  { id: 'pdf_parsing', label: 'PDF upload / parsing' },
  { id: 'friends', label: 'Friends sharing' },
  { id: 'books', label: 'Textbook marketplace' },
  { id: 'general', label: 'Website / other' },
];

const VALID_KINDS = new Set(FEEDBACK_KINDS.map((k) => k.id));
const VALID_AREAS = new Set(FEEDBACK_AREAS.map((a) => a.id));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateFeedback({ kind, area, title, description, contactEmail }) {
  const cleanKind = VALID_KINDS.has(kind) ? kind : 'feature';
  const cleanArea = VALID_AREAS.has(area) ? area : 'general';
  const cleanTitle = String(title || '').trim();
  const cleanDescription = String(description || '').trim();
  const cleanEmail = String(contactEmail || '').trim();

  if (cleanTitle.length < 3) {
    return { error: 'Please add a short title (at least 3 characters).' };
  }
  if (cleanTitle.length > 140) {
    return { error: 'Title must be 140 characters or fewer.' };
  }
  if (cleanDescription.length < 10) {
    return { error: 'Please include a bit more detail (at least 10 characters).' };
  }
  if (cleanDescription.length > 2000) {
    return { error: 'Description must be 2,000 characters or fewer.' };
  }
  if (cleanEmail && (cleanEmail.length > 160 || !EMAIL_RE.test(cleanEmail))) {
    return { error: 'Please enter a valid email address or leave it blank.' };
  }

  return {
    data: {
      kind: cleanKind,
      area: cleanArea,
      title: cleanTitle,
      description: cleanDescription,
      contactEmail: cleanEmail || null,
    },
  };
}

const COOLDOWN_KEY = 'studystack_feedback_last_sent_v1';
const COOLDOWN_MS = 30000;

export async function submitFeedback(input) {
  // Honeypot field: real users never see or fill this; bots blindly fill every input.
  if (input?.website && String(input.website).trim() !== '') {
    return {
      kind: 'feature',
      area: 'general',
      title: String(input.title || 'Feedback').trim().slice(0, 140),
      description: '',
      contactEmail: null,
    };
  }

  try {
    const lastSent = Number(window.localStorage.getItem(COOLDOWN_KEY) || 0);
    if (lastSent > 0 && Date.now() - lastSent < COOLDOWN_MS) {
      const waitSec = Math.ceil((COOLDOWN_MS - (Date.now() - lastSent)) / 1000);
      throw new Error(`Please wait ${waitSec}s before sending another report.`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Please wait ')) throw err;
  }

  const { data: validated, error: validationError } = validateFeedback(input);
  if (validationError) {
    throw new Error(validationError);
  }

  let userId = null;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    userId = sessionData?.session?.user?.id || null;
  } catch {
    userId = null;
  }

  const pagePath = typeof window !== 'undefined'
    ? String(window.location.pathname || '/feedback').slice(0, 120)
    : '/feedback';

  const { error } = await supabase
    .from('feedback_reports')
    .insert({
      kind: validated.kind,
      area: validated.area,
      title: validated.title,
      description: validated.description,
      contact_email: validated.contactEmail,
      user_id: userId,
      page_path: pagePath,
    });

  if (error) {
    trackError('feedback', error.message || 'Feedback insert failed', { area: validated.area });
    const msg = String(error.message || '').toLowerCase();
    if (error.code === '42P01' || msg.includes('feedback_reports')) {
      throw new Error('Feedback storage is not set up yet. Please try again shortly.');
    }
    if (msg.includes('not configured') || msg.includes('supabase')) {
      throw new Error('Could not connect to send feedback right now. Please try again later.');
    }
    throw new Error('Could not send your report right now. Please try again in a moment.');
  }

  try {
    window.localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
  } catch {
    // Ignore storage quota / private-mode errors.
  }

  trackEvent('feedback_submitted', { kind: validated.kind, area: validated.area });
  return validated;
}
