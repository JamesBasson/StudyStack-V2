// Extracted from FriendsModal.jsx so App.jsx can manage sharing state
// without eagerly bundling the modal UI and qrcode.react on initial load.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addFriendByCode,
  extractCode,
  loadFriends,
  loadMyShare,
  removeFriendByCode,
  rotateMyShare,
  setShareEnabled,
  upsertMyShare,
} from './shareStore.js';
import { toBusyEvents } from './freeTime.js';

const PENDING_KEY = 'studystack_pending_friend';
const NAME_KEY = 'studystack_share_name';

function friendlyError(e) {
  const msg = String(e?.message || e || '');
  if (msg.includes('No shared timetable found')) {
    return 'No timetable matches that link or code. Double-check it or ask your friend to resume sharing.';
  }
  if (msg.includes('your own link')) return "That's your own code. Send it to a friend instead.";
  if (e?.code === 'PGRST202' || e?.code === '42P01' || /does not exist|schema cache/i.test(msg)) {
    return "Friend sharing isn't configured on the database yet.";
  }
  return msg || 'Something went wrong. Please try again.';
}

export function useFriendsShare({ userKey, events, semester, ready }) {
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState(null); // { code, name, semester, enabled } | null
  const [friends, setFriends] = useState([]);
  const [selected, setSelected] = useState([]); // friend codes included in comparison
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null); // { code, name, friend }

  const myBusy = useMemo(() => toBusyEvents(events), [events]);
  const mineRef = useRef(null);
  mineRef.current = mine;
  const lastSyncRef = useRef('');
  const seenCodesRef = useRef(new Set());
  const deleteTimerRef = useRef(null);
  const pendingDeleteRef = useRef(null);
  pendingDeleteRef.current = pendingDelete;

  const commitDelete = useCallback(async (item) => {
    if (!item) return;
    try {
      await removeFriendByCode(item.code);
    } catch (e) {
      setFriends((prev) => (prev.some((x) => x.code === item.code) ? prev : [...prev, item.friend]));
      setError(friendlyError(e));
    }
  }, []);

  const flushPendingDelete = useCallback(() => {
    if (deleteTimerRef.current) {
      clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }
    const current = pendingDeleteRef.current;
    if (current) {
      setPendingDelete(null);
      pendingDeleteRef.current = null;
      commitDelete(current);
    }
  }, [commitDelete]);

  // Flush any queued removal on unmount
  useEffect(() => () => flushPendingDelete(), [flushPendingDelete]);

  // Handle ?friend=CODE in URL query
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const rawCode = url.searchParams.get('friend');
      if (rawCode) {
        const cleanCode = extractCode(rawCode);
        if (cleanCode) localStorage.setItem(PENDING_KEY, cleanCode);
        url.searchParams.delete('friend');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch { /* ignore */ }
  }, []);

  const addFriend = useCallback(async (input) => {
    const code = extractCode(input);
    if (!code) {
      setError("That doesn't look like a valid StudyStack friend link or 8-letter code.");
      return false;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const f = await addFriendByCode(code);
      seenCodesRef.current.add(f.code);
      setFriends((prev) => [...prev.filter((x) => x.code !== f.code), f]);
      setSelected((prev) => (prev.includes(f.code) ? prev : [...prev, f.code]));
      setNotice(
        mineRef.current?.enabled
          ? `Connected with ${f.name} — you're now on each other's friends lists.`
          : `Added ${f.name}. Create your share link to appear on their list too.`
      );
      return true;
    } catch (e) {
      setError(friendlyError(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  // Load user share + friends on login
  useEffect(() => {
    if (!userKey) {
      seenCodesRef.current = new Set();
      setMine(null);
      setFriends([]);
      setSelected([]);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [m, f] = await Promise.all([loadMyShare(), loadFriends()]);
        if (cancelled) return;
        seenCodesRef.current = new Set(f.map((x) => x.code));
        setMine(m);
        setFriends(f);
        setSelected(f.map((x) => x.code));
      } catch (e) {
        if (!cancelled) console.error('Could not load sharing data:', e);
      }
      let pending = null;
      try { pending = localStorage.getItem(PENDING_KEY); } catch { /* ignore */ }
      if (pending && !cancelled) {
        try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
        await addFriend(pending);
        if (!cancelled) setOpen(true);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [userKey, addFriend]);

  // Keep shared timetable synced
  useEffect(() => {
    if (!mine?.enabled || !ready || !semester || myBusy.length === 0) return undefined;
    const payload = JSON.stringify([semester, mine.name, myBusy]);
    if (payload === lastSyncRef.current) return undefined;
    const t = setTimeout(async () => {
      try {
        await upsertMyShare(mineRef.current, { name: mine.name, semester, events: myBusy, enabled: true });
        lastSyncRef.current = payload;
      } catch (e) {
        console.error('Could not update shared timetable:', e);
      }
    }, 2000);
    return () => clearTimeout(t);
  }, [mine, ready, semester, myBusy]);

  const refresh = useCallback(async () => {
    try {
      const list = await loadFriends();
      const hiddenCode = pendingDeleteRef.current?.code;
      const visible = hiddenCode ? list.filter((x) => x.code !== hiddenCode) : list;
      const newlyAdded = [];
      for (const f of visible) {
        if (!seenCodesRef.current.has(f.code)) {
          seenCodesRef.current.add(f.code);
          newlyAdded.push(f.code);
        }
      }
      setFriends(visible);
      if (newlyAdded.length > 0) {
        setSelected((prev) => {
          const next = new Set(prev);
          newlyAdded.forEach((c) => next.add(c));
          return Array.from(next);
        });
      }
    } catch (e) {
      setError(friendlyError(e));
    }
  }, []);

  useEffect(() => {
    if (open && userKey) refresh();
  }, [open, userKey, refresh]);

  const enableSharing = async (name) => {
    const clean = String(name || '').trim().slice(0, 30);
    if (!clean) {
      setError('Enter your name so friends know whose timetable this is.');
      return false;
    }
    if (myBusy.length === 0 || !semester) {
      setError('Upload and generate your timetable first before creating a share link.');
      return false;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const row = await upsertMyShare(mineRef.current, { name: clean, semester, events: myBusy, enabled: true });
      try { localStorage.setItem(NAME_KEY, clean); } catch { /* ignore */ }
      lastSyncRef.current = JSON.stringify([semester, clean, myBusy]);
      const hadMine = Boolean(mineRef.current);
      setMine(row);
      setNotice(
        hadMine
          ? 'Display name updated.'
          : friends.length > 0
            ? 'Share link ready. Friends you added will now see you on their list too.'
            : 'Share link ready. Copy it or let friends scan your QR code.'
      );
      return true;
    } catch (e) {
      setError(friendlyError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const setSharing = async (enabled) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await setShareEnabled(enabled);
      lastSyncRef.current = '';
      setMine((m) => (m ? { ...m, enabled } : m));
      setNotice(enabled ? 'Sharing resumed.' : 'Sharing paused. Friends cannot view your timetable.');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const rotateLink = async () => {
    if (!mineRef.current?.code) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const row = await rotateMyShare(mineRef.current);
      setMine(row);
      setNotice('New link and QR code created. Your old link no longer works.');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const removeFriend = (code) => {
    const target = friends.find((f) => f.code === code);
    if (!target) return;
    setError('');
    setNotice('');
    flushPendingDelete();
    const item = { code: target.code, name: target.name, friend: target };
    setFriends((prev) => prev.filter((f) => f.code !== code));
    setSelected((prev) => prev.filter((c) => c !== code));
    setPendingDelete(item);
    deleteTimerRef.current = setTimeout(() => {
      deleteTimerRef.current = null;
      setPendingDelete(null);
      pendingDeleteRef.current = null;
      commitDelete(item);
    }, 5500);
  };

  const undoRemoveFriend = () => {
    if (deleteTimerRef.current) {
      clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }
    const item = pendingDeleteRef.current;
    if (!item) return;
    setPendingDelete(null);
    pendingDeleteRef.current = null;
    setFriends((prev) => (prev.some((x) => x.code === item.code) ? prev : [...prev, item.friend]));
    setSelected((prev) => (prev.includes(item.code) ? prev : [...prev, item.code]));
  };

  const toggleSelected = (code) =>
    setSelected((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));

  const selectAll = () => setSelected(friends.filter((f) => f.enabled && f.semester === semester).map((f) => f.code));
  const clearSelection = () => setSelected([]);
  const setSelection = (codes) => setSelected(codes);

  return {
    open,
    openModal: () => { setError(''); setNotice(''); setOpen(true); },
    closeModal: () => { flushPendingDelete(); setOpen(false); },
    mine, friends, selected, loading, busy, error, notice,
    myBusy, semester,
    hasTimetable: myBusy.length > 0 && !!semester,
    enableSharing,
    stopSharing: () => setSharing(false),
    resumeSharing: () => setSharing(true),
    rotateLink,
    addFriend, removeFriend, undoRemoveFriend, pendingDelete,
    toggleSelected, selectAll, clearSelection, setSelection, refresh,
  };
}
