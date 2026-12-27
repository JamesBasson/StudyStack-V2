// src/lib/timetableStore.js
// Reads/writes the signed-in student's saved timetable (one row per account).
import { supabase } from './supabaseClient.js';

const TABLE = 'saved_timetables';
const LOCAL_KEY = 'studystack_local_timetable_v1';

// Drop redundant csvContent from storage — CSV is rebuilt on demand when downloading.
function compactParsedData(parsedData) {
  if (!parsedData) return null;
  return {
    originalName: parsedData.originalName || 'timetable.pdf',
    records: parsedData.records || [],
    recordsCount: parsedData.recordsCount ?? (parsedData.records?.length || 0),
  };
}

export function loadLocalTimetable() {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.parsedData?.records?.length) return null;
    return {
      parsedData: parsed.parsedData,
      settings: parsed.settings || {},
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return null;
  }
}

export function saveLocalTimetable({ parsedData, settings }) {
  try {
    if (!parsedData?.records?.length) return;
    const payload = {
      parsedData: compactParsedData(parsedData),
      settings: settings || {},
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode access errors cleanly.
  }
}

export function clearLocalTimetable() {
  try {
    window.localStorage.removeItem(LOCAL_KEY);
  } catch {
    // Ignore storage access errors cleanly.
  }
}

async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id || null;
}

// Returns { parsedData, settings, updatedAt } or null when nothing is saved yet.
export async function loadTimetable() {
  const uid = await currentUserId();
  if (!uid) return null;

  const { data, error } = await supabase
    .from(TABLE)
    .select('parsed_data, settings, updated_at')
    .eq('user_id', uid)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return { parsedData: data.parsed_data, settings: data.settings, updatedAt: data.updated_at };
}

// Creates the row on first save, updates it afterwards.
export async function saveTimetable({ parsedData, settings }) {
  const uid = await currentUserId();
  if (!uid) throw new Error('Not signed in');

  const { error } = await supabase.from(TABLE).upsert(
    {
      user_id: uid,
      parsed_data: compactParsedData(parsedData),
      settings,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  if (error) throw error;
}
