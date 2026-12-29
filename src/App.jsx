import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { buildDecisionUnits, generateTimetable, isMatchingSemester, parseTimeRange } from './lib/timetableGenerator.js';
import { LandingPage } from './pages/LandingPage.jsx';
import { checkIsAdmin, installErrorTracking, trackError, trackEvent } from './lib/analytics.js';
import { clearAuthLanding, getAuthLanding, getSession, onSessionChange, signOut } from './lib/auth.js';
import {
  clearLocalTimetable,
  loadLocalTimetable,
  loadTimetable,
  saveLocalTimetable,
  saveTimetable,
} from './lib/timetableStore.js';
import { DAYS, PERIODS, MODULE_THEMES, recordsToEvents } from './lib/timetableEvents.js';
import { useHashRoute } from './lib/useHashRoute.js';
import { useSeo } from './lib/useSeo.js';
import { useFriendsShare } from './lib/useFriendsShare.js';
import { Icons } from './components/Icons.jsx';
import { EventInspector } from './components/EventInspector.jsx';
import { GeneratingOverlay } from './components/GeneratingOverlay.jsx';

const AuthPage = lazy(() => import('./pages/AuthPage.jsx'));
const EmailConfirmedPage = lazy(() => import('./pages/EmailConfirmedPage.jsx'));
const BooksPage = lazy(() => import('./pages/BooksPage.jsx'));
const LegalPage = lazy(() => import('./pages/LegalPage.jsx'));
const GuidePage = lazy(() => import('./pages/GuidePage.jsx'));
const FeedbackPage = lazy(() => import('./pages/FeedbackPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));
const PortalGuideModal = lazy(() => import('./components/PortalGuideModal.jsx'));
const GroupsSignUpModal = lazy(() => import('./components/GroupsSignUpModal.jsx'));
const FriendsModal = lazy(() => import('./components/FriendsModal.jsx').then((m) => ({ default: m.FriendsModal })));
const ClassListView = lazy(() => import('./components/ClassListView.jsx'));

const PageFallback = () => (
  <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: 14 }}>
    Loading…
  </div>
);

function GeneratorSeo() {
  useSeo({
    title: 'Timetable Generator | StudyStack',
    description: 'Generate your clash-free University of Pretoria timetable.',
    path: '/generator',
    noindex: true,
  });
  return null;
}

function App() {
  const { currentView, navigateTo } = useHashRoute();

  // Auth: the signed-in student (or null), and whether the stored session has finished loading.
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  // Set when this visit came from the link in a confirmation email (see EmailConfirmedPage).
  const [authLanding, setAuthLanding] = useState(() => getAuthLanding());

  useEffect(() => {
    let live = true;
    const safetyTimer = setTimeout(() => {
      if (live) setAuthReady(true);
    }, 2500);
    getSession()
      .then((s) => {
        if (live) {
          setSession(s);
          setAuthReady(true);
        }
      })
      .catch(() => {
        if (live) setAuthReady(true);
      })
      .finally(() => clearTimeout(safetyTimer));
    const stop = onSessionChange((s) => {
      setSession(s);
      setAuthReady(true);
    });
    return () => {
      live = false;
      clearTimeout(safetyTimer);
      stop();
    };
  }, []);

  useEffect(() => {
    return installErrorTracking();
  }, []);

  useEffect(() => {
    const viewPaths = {
      landing: '/',
      books: '/books',
      terms: '/terms',
      privacy: '/privacy',
      auth: '/login',
      generator: '/generator',
      guide: '/guide/up-timetable-pdf',
      feedback: '/feedback',
      admin: '/admin',
    };
    trackEvent('page_view', { view: currentView }, { path: viewPaths[currentView] || '/' });
  }, [currentView]);

  const [isOwner, setIsOwner] = useState(false);
  const [ownerChecked, setOwnerChecked] = useState(false);

  useEffect(() => {
    let live = true;
    if (!authReady) return undefined;
    if (!session?.email) {
      setIsOwner(false);
      setOwnerChecked(true);
      return undefined;
    }
    setOwnerChecked(false);
    checkIsAdmin()
      .then((ok) => {
        if (live) {
          setIsOwner(ok);
          setOwnerChecked(true);
        }
      })
      .catch(() => {
        if (live) {
          setIsOwner(false);
          setOwnerChecked(true);
        }
      });
    return () => {
      live = false;
    };
  }, [authReady, session?.email]);

  useEffect(() => {
    if (currentView === 'admin' && authReady && ownerChecked && !isOwner) {
      navigateTo('landing');
    }
  }, [currentView, authReady, ownerChecked, isOwner, navigateTo]);

  const [activeTab, setActiveTab] = useState('list'); // 'list' | 'grid'
  const [uploadState, setUploadState] = useState('idle'); // 'idle' | 'processing' | 'done'
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [isExporting, setIsExporting] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [parsedData, setParsedData] = useState(null);
  const [selectedModuleFilter, setSelectedModuleFilter] = useState('ALL');
  const [selectedSemester, setSelectedSemester] = useState(null); // null | 'S1' | 'S2'

  // Student's active enrolled modules
  const [enrolledModules, setEnrolledModules] = useState([]);
  const [setupEnrolledModules, setSetupEnrolledModules] = useState([]);

  // Modules that allow mixing lecture groups across periods (e.g. L1 from G01, L2 from G02)
  const [mixableModules, setMixableModules] = useState([]);
  const [setupMixableModules, setSetupMixableModules] = useState([]);

  // Selected group allocations: { [unitKey]: groupCode }
  const [selectedGroups, setSelectedGroups] = useState({});
  // User-locked/forced groups: { [unitKey]: groupCode }
  const [lockedGroups, setLockedGroups] = useState({});

  // 4 Optimization Preferences: 'morning' | 'afternoon' | 'free_day' | 'early_friday'
  const [schedulePreference, setSchedulePreference] = useState('morning');
  const [setupSemester, setSetupSemester] = useState('S2');
  const [setupPreference, setSetupPreference] = useState('morning');
  const [generatorResult, setGeneratorResult] = useState(null);

  // Active solution index when multiple clash-free solutions are found
  const [solutionIndex, setSolutionIndex] = useState(0);

  const [guideOpen, setGuideOpen] = useState(false);
  const [groupsModalOpen, setGroupsModalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signInHintDismissed, setSignInHintDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem('studystack_signin_hint_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [busyLabel, setBusyLabel] = useState('');
  const [clashNotice, setClashNotice] = useState(null); // { title, message } | null
  const [clashDetailsOpen, setClashDetailsOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false); // saved timetable has been loaded (or there was none)
  const [dragZone, setDragZone] = useState(null); // null | 'sidebar' | 'welcome' | 'setup'

  const fileInputRef = useRef(null);
  const menuRef = useRef(null);
  const solverTimerRef = useRef(null);
  const dragDepthRef = useRef({ sidebar: 0, welcome: 0, setup: 0 });
  const pendingAuthIntentRef = useRef(null); // null | 'friends' | 'sync'

  useEffect(() => () => {
    if (solverTimerRef.current) clearTimeout(solverTimerRef.current);
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const records = parsedData?.records || [];

  // Semester distribution stats (matches isMatchingSemester: Y/J apply to both S1 and S2)
  const semesterStats = useMemo(() => {
    let s1 = 0;
    let s2 = 0;
    let other = 0;
    records.forEach((r) => {
      const s = (r.semester || '').toUpperCase().trim();
      const inS1 = isMatchingSemester(s, 'S1');
      const inS2 = isMatchingSemester(s, 'S2');
      if (inS1) s1++;
      if (inS2) s2++;
      if (!inS1 && !inS2) other++;
    });
    return { s1, s2, other, total: records.length };
  }, [records]);

  // All distinct modules in the dataset for the chosen setup semester
  const availableModulesForSemester = useMemo(() => {
    const targetSem = setupSemester || 'S2';
    const matching = records.filter(r => isMatchingSemester(r.semester, targetSem));
    return Array.from(new Set(matching.map(r => r.module))).sort();
  }, [records, setupSemester]);

  // Consistent module themes map
  const moduleThemesMap = useMemo(() => {
    const map = {};
    let idx = 0;
    records.forEach((r) => {
      if (!map[r.module]) {
        map[r.module] = MODULE_THEMES[idx % MODULE_THEMES.length];
        idx++;
      }
    });
    return map;
  }, [records]);

  // Modules and their breakdown of activities (L, P, T) and available groups (per period if mixed)
  const moduleActivityGroups = useMemo(() => {
    const semesterSubset = selectedSemester
      ? records.filter((r) => isMatchingSemester(r.semester, selectedSemester) && enrolledModules.includes(r.module))
      : records;

    const map = {};
    semesterSubset.forEach((r) => {
      if (!map[r.module]) {
        map[r.module] = { L: {}, P: new Set(), T: new Set(), other: new Set() };
      }
      const act = r.activity || 'L';
      const grp = r.group || 'G01';
      const period = r.period || (act + '1');
      if (act === 'L') {
        if (!map[r.module].L[period]) map[r.module].L[period] = new Set();
        map[r.module].L[period].add(grp);
      } else if (map[r.module][act]) {
        map[r.module][act].add(grp);
      } else {
        map[r.module].other.add(grp);
      }
    });

    return Object.keys(map).sort().map((mod) => {
      const isMixed = mixableModules.includes(mod);
      const lecturePeriods = {};
      Object.keys(map[mod].L || {}).sort().forEach(p => {
        lecturePeriods[p] = Array.from(map[mod].L[p]).sort();
      });

      const allLectureGroups = Array.from(
        new Set(Object.values(map[mod].L || {}).flatMap(s => Array.from(s)))
      ).sort();

      const activities = {};
      if (isMixed && Object.keys(lecturePeriods).length > 1) {
        Object.entries(lecturePeriods).forEach(([p, grps]) => {
          activities[p] = { label: `Lecture (${p})`, unitKey: `${mod}_L_${p}`, groups: grps, isPeriod: true };
        });
      } else if (allLectureGroups.length > 0) {
        activities.L = { label: 'Lecture', unitKey: `${mod}_L`, groups: allLectureGroups, isPeriod: false };
      }

      ['P', 'T'].forEach((act) => {
        const list = Array.from(map[mod][act] || []).sort();
        if (list.length > 0) {
          activities[act] = {
            label: act === 'P' ? 'Practical' : 'Tutorial',
            unitKey: `${mod}_${act}`,
            groups: list,
            isPeriod: false
          };
        }
      });

      const otherList = Array.from(map[mod].other || []).sort();
      if (otherList.length > 0) {
        activities.other = {
          label: 'Other',
          unitKey: `${mod}_other`,
          groups: otherList,
          isPeriod: false
        };
      }

      return {
        module: mod,
        isMixed,
        theme: moduleThemesMap[mod] || MODULE_THEMES[0],
        activities,
        hasMultipleLecturePeriods: Object.keys(lecturePeriods).length > 1
      };
    });
  }, [records, selectedSemester, enrolledModules, mixableModules, moduleThemesMap]);

  const pruneLockedGroupsForModules = (locks, mods) => {
    if (!locks || typeof locks !== 'object') return {};
    const modSet = new Set(mods || []);
    const next = {};
    for (const [k, v] of Object.entries(locks)) {
      const mod = k.split('_')[0];
      if (modSet.has(mod) && v) next[k] = v;
    }
    return next;
  };

  const modalMode = selectedSemester ? 'timetable' : 'setup';
  const modalModules = selectedSemester ? enrolledModules : setupEnrolledModules;
  const modalSemester = selectedSemester || setupSemester || 'S2';
  const modalMixable = selectedSemester ? mixableModules : setupMixableModules;

  const activeModalUnits = useMemo(() => {
    if (!records.length || !modalModules.length) return [];
    return buildDecisionUnits(records, modalModules, modalSemester, modalMixable);
  }, [records, modalModules, modalSemester, modalMixable]);

  const activeLockCount = useMemo(() => {
    if (!activeModalUnits.length) return 0;
    const lockedKeys = new Set();
    for (const u of activeModalUnits) {
      const baseKey = `${u.module}_${u.activity}`;
      if (lockedGroups[baseKey] || lockedGroups[u.unitKey]) {
        lockedKeys.add(baseKey);
      }
    }
    return lockedKeys.size;
  }, [activeModalUnits, lockedGroups]);

  // Run solver for a specific module list, semester, preference, and mixable list
  const runSolverNow = (targetModules, targetSemester, targetPref, targetMixable, solverOptions = {}) => {
    const mods = targetModules && targetModules.length > 0 ? targetModules : availableModulesForSemester;
    const sem = targetSemester || selectedSemester || 'S2';
    const pref = targetPref || schedulePreference || 'morning';
    const mixMods = targetMixable !== undefined ? targetMixable : mixableModules;
    const effectiveLocks = solverOptions?.lockedGroups !== undefined ? solverOptions.lockedGroups : lockedGroups;

    const res = generateTimetable(records, mods, pref, sem, mixMods, 200, null, {
      ...solverOptions,
      lockedGroups: effectiveLocks,
    });
    setGeneratorResult(res);
    setSchedulePreference(pref);
    setSelectedSemester(sem);
    setEnrolledModules(mods);
    setMixableModules(mixMods);
    setSolutionIndex(0);

    if (res.selectedGroupsMap && Object.keys(res.selectedGroupsMap).length > 0) {
      setSelectedGroups(res.selectedGroupsMap);
    }

    trackEvent('timetable_generated', {
      preference: pref,
      semester: sem,
      modules: mods.length,
      has_clashes: Boolean(res.hasClashes),
      clash_count: Number(res.clashCount || 0),
      clash_override: Boolean(res.clashOverride),
    });
    return res;
  };

  const PREF_LABELS = {
    morning: 'Morning',
    afternoon: 'Afternoon',
    free_day: 'Free day',
    early_friday: 'Early Friday',
  };

  const dismissClashNotice = () => {
    setClashNotice(null);
  };

  // Shows the spinner, then runs the solver on the next tick so the overlay can paint first.
  const runSolver = (
    targetModules,
    targetSemester,
    targetPref,
    targetMixable,
    label = 'Updating timetable…',
    solverOptions = {}
  ) => {
    const { showClashPopup = true, ...engineOptions } = solverOptions;
    if (solverTimerRef.current) clearTimeout(solverTimerRef.current);
    dismissClashNotice();
    setBusyLabel(label);
    solverTimerRef.current = setTimeout(() => {
      solverTimerRef.current = null;
      let res = null;
      try {
        res = runSolverNow(targetModules, targetSemester, targetPref, targetMixable, engineOptions);
      } catch (err) {
        trackError('solver', err, { semester: targetSemester || selectedSemester || '' });
        throw err;
      } finally {
        setBusyLabel('');
      }
      if (res?.hasClashes && showClashPopup) {
        const prefLabel = PREF_LABELS[res.requestedPreference] || 'your preferred style';
        const clashWord = res.clashCount === 1 ? 'clash' : 'clashes';
        setClashNotice(
          res.clashOverride
            ? {
                title: `Clash found — showing ${prefLabel} override`,
                message: `Don't worry, this happens to many students. You're viewing ${prefLabel} (${res.clashCount} ${clashWord}). Click Clashless in Schedule style anytime to switch to the fewest possible clashes (${res.minClashCount}).`,
              }
            : {
                title: "Clash found — Clashless is now active",
                message: `Don't worry, this happens to many students. Every combination has a clash, so we selected Clashless by default (fewest possible: ${res.clashCount} ${clashWord}). You can click Morning, Afternoon, Free day, or Early Fri anytime to override it.`,
              }
        );
      }
    }, 40);
  };

  // Auto-generate and populate timetable with chosen semester, preference, and mixable modules
  const handleApplySetup = () => {
    const sem = setupSemester || 'S2';
    const pref = setupPreference || 'morning';
    const mods = setupEnrolledModules.length > 0 ? setupEnrolledModules : availableModulesForSemester;
    const mixMods = setupMixableModules.filter(m => mods.includes(m));
    const prunedLocks = pruneLockedGroupsForModules(lockedGroups, mods);
    setLockedGroups(prunedLocks);
    runSolver(mods, sem, pref, mixMods, 'Generating your timetable…', {
      overridePreference: false,
      lockedGroups: prunedLocks,
    });
  };

  // Switch between schedule preferences (Morning / Afternoon / Free Day / Early Fri).
  // When every option has clashes, clicking a style overrides Clashless without repeating the popup.
  const handleTogglePreference = (newPref) => {
    if (!selectedSemester || !records.length) return;
    const shouldOverride = Boolean(generatorResult?.hasClashes);
    runSolver(
      enrolledModules,
      selectedSemester,
      newPref,
      mixableModules,
      shouldOverride ? `Switching to ${PREF_LABELS[newPref] || newPref}…` : 'Updating timetable…',
      { overridePreference: shouldOverride, showClashPopup: false }
    );
  };

  const handleUseLeastClashes = () => {
    if (!selectedSemester || !records.length) return;
    runSolver(
      enrolledModules,
      selectedSemester,
      schedulePreference,
      mixableModules,
      'Switching to Clashless…',
      { overridePreference: false, showClashPopup: false }
    );
  };

  const handleSwitchSemester = (newSem) => {
    const matching = records.filter(r => isMatchingSemester(r.semester, newSem));
    const newMods = Array.from(new Set(matching.map(r => r.module))).sort();
    const newMix = mixableModules.filter(m => newMods.includes(m));
    setSelectedModuleFilter('ALL');
    setLockedGroups({});
    runSolver(newMods, newSem, schedulePreference, newMix, 'Updating timetable…', { lockedGroups: {} });
  };

  // Toggle mixable status for a module in active timetable
  const handleToggleMixableModule = (mod) => {
    let nextMix;
    if (mixableModules.includes(mod)) {
      nextMix = mixableModules.filter(m => m !== mod);
    } else {
      nextMix = [...mixableModules, mod].sort();
    }
    setMixableModules(nextMix);
    runSolver(enrolledModules, selectedSemester, schedulePreference, nextMix);
  };

  // Switch solution from the clash-free solution list
  const handleSelectSolution = (index) => {
    if (!generatorResult?.allSolutions || !generatorResult.allSolutions[index]) return;
    setSolutionIndex(index);
    const sol = generatorResult.allSolutions[index];
    if (sol.selectedGroupsMap) {
      setSelectedGroups(sol.selectedGroupsMap);
    }
  };

  // Toggle module on/off in the active timetable
  const handleToggleModule = (mod) => {
    let nextMods;
    if (enrolledModules.includes(mod)) {
      nextMods = enrolledModules.filter(m => m !== mod);
    } else {
      nextMods = [...enrolledModules, mod].sort();
    }
    const nextMix = mixableModules.filter(m => nextMods.includes(m));
    const nextLocks = pruneLockedGroupsForModules(lockedGroups, nextMods);
    setEnrolledModules(nextMods);
    setMixableModules(nextMix);
    setLockedGroups(nextLocks);
    if (selectedModuleFilter === mod) {
      setSelectedModuleFilter('ALL');
    }
    if (nextMods.length === 0) {
      setSelectedGroups({});
      setGeneratorResult(null);
      setSolutionIndex(0);
      return;
    }
    runSolver(nextMods, selectedSemester, schedulePreference, nextMix, 'Updating timetable…', {
      lockedGroups: nextLocks,
    });
  };

  const handleApplyGroupsModal = (nextLocks, shouldReSolve) => {
    setLockedGroups(nextLocks || {});
    if (selectedSemester && shouldReSolve && records.length > 0 && enrolledModules.length > 0) {
      runSolver(
        enrolledModules,
        selectedSemester,
        schedulePreference,
        mixableModules,
        'Updating around forced groups…',
        {
          lockedGroups: nextLocks || {},
          overridePreference: Boolean(generatorResult?.clashOverride),
          showClashPopup: false,
        }
      );
    }
  };

  // Manually override group for an activity or period unitKey
  const handleManualGroupChange = (unitKey, groupCode) => {
    setSelectedGroups(prev => ({
      ...prev,
      [unitKey]: groupCode
    }));
  };

  // Every session for the chosen modules and groups. This is what gets shared with friends,
  // so it ignores the "focus on one module" filter used by the grid.
  const baseEvents = useMemo(() => {
    if (!records.length || !selectedSemester || !enrolledModules.length) return [];

    let subset = records.filter((r) =>
      isMatchingSemester(r.semester, selectedSemester) &&
      enrolledModules.includes(r.module)
    );

    // STRICT SINGLE-GROUP FILTER:
    // If module is mixed and activity is 'L', check unitKey `${module}_L_${period}`
    // Otherwise check `${module}_${activity}`
    subset = subset.filter((r) => {
      const act = r.activity || 'L';
      const isMixed = mixableModules.includes(r.module) && act === 'L';
      const period = r.period || (act + '1');
      const unitKey = isMixed ? `${r.module}_${act}_${period}` : `${r.module}_${act}`;
      const chosenGroup = isMixed
        ? (selectedGroups[unitKey] || selectedGroups[`${r.module}_${act}`])
        : selectedGroups[unitKey];
      if (chosenGroup) {
        return r.group === chosenGroup;
      }
      return true;
    });

    return recordsToEvents(subset, moduleThemesMap);
  }, [records, selectedSemester, enrolledModules, selectedGroups, mixableModules, moduleThemesMap]);

  const events = useMemo(
    () => (selectedModuleFilter === 'ALL' ? baseEvents : baseEvents.filter((e) => e.title === selectedModuleFilter)),
    [baseEvents, selectedModuleFilter]
  );

  // Friends: sharing link, friend list, free-time comparison.
  const share = useFriendsShare({
    userKey: session?.email || null,
    events: baseEvents,
    semester: selectedSemester,
    ready: records.length > 0 && Boolean(selectedSemester),
  });

  const applySavedTimetable = (saved) => {
    const s = saved.settings || {};
    setParsedData(saved.parsedData);
    setSelectedFileName(s.fileName || saved.parsedData.originalName || '');
    setUploadState('done');
    initSetup(saved.parsedData.records);
    setLockedGroups(s.lockedGroups || {});
    if (s.semester) {
      setSelectedSemester(s.semester);
      setEnrolledModules(s.enrolledModules || []);
      setMixableModules(s.mixableModules || []);
      setSelectedGroups(s.selectedGroups || {});
      setSchedulePreference(s.preference || 'morning');
      setSetupPreference(s.preference || 'morning');
    }
  };

  const currentTimetableSettings = () => ({
    fileName: selectedFileName,
    semester: selectedSemester,
    preference: schedulePreference,
    enrolledModules,
    mixableModules,
    selectedGroups,
    lockedGroups,
  });

  const goToAuth = (intent) => {
    if (parsedData?.records?.length) {
      saveLocalTimetable({
        parsedData,
        settings: currentTimetableSettings(),
      });
    }
    pendingAuthIntentRef.current = intent || null;
    setMenuOpen(false);
    navigateTo('auth');
  };

  const openFriendsOrAuth = () => {
    setMenuOpen(false);
    if (!session?.email) {
      goToAuth('friends');
      return;
    }
    trackEvent('friends_opened');
    share.openModal();
  };

  // Restore saved timetable: local device copy for guests, cloud row for signed-in students.
  // When a guest signs in and their account has no cloud timetable yet, migrate their local copy up.
  useEffect(() => {
    if (!authReady) return undefined;
    let live = true;
    setHydrated(false);

    if (!session?.email) {
      const local = loadLocalTimetable();
      if (local?.parsedData?.records?.length) {
        applySavedTimetable(local);
      }
      setHydrated(true);
      return undefined;
    }

    (async () => {
      try {
        const saved = await loadTimetable();
        if (!live) return;
        if (saved?.parsedData?.records?.length) {
          applySavedTimetable(saved);
        } else {
          const local = loadLocalTimetable();
          if (local?.parsedData?.records?.length) {
            applySavedTimetable(local);
            try {
              await saveTimetable({
                parsedData: local.parsedData,
                settings: local.settings,
              });
              clearLocalTimetable();
            } catch (migrateErr) {
              console.error('Could not migrate local timetable:', migrateErr);
            }
          }
        }
      } catch (e) {
        console.error('Could not load saved timetable:', e);
      } finally {
        if (live) setHydrated(true);
      }
    })();

    return () => {
      live = false;
    };
  }, [authReady, session?.email]);

  // If the user opened sign-in specifically to use Friends, open the Friends modal once signed in.
  useEffect(() => {
    if (!session?.email || !hydrated || currentView !== 'generator') return;
    if (pendingAuthIntentRef.current === 'friends') {
      pendingAuthIntentRef.current = null;
      share.openModal();
    } else if (pendingAuthIntentRef.current === 'sync') {
      pendingAuthIntentRef.current = null;
    }
  }, [session?.email, hydrated, currentView, share]);

  // Save changes back (debounced). Waits for restore so it never overwrites existing data with nothing.
  useEffect(() => {
    if (!authReady || !hydrated || !parsedData?.records?.length) return undefined;
    const settings = {
      fileName: selectedFileName,
      semester: selectedSemester,
      preference: schedulePreference,
      enrolledModules,
      mixableModules,
      selectedGroups,
      lockedGroups,
    };

    if (!session?.email) {
      const t = setTimeout(() => {
        saveLocalTimetable({ parsedData, settings });
      }, 400);
      return () => clearTimeout(t);
    }

    const t = setTimeout(() => {
      saveTimetable({ parsedData, settings }).catch((e) =>
        console.error('Could not save timetable:', e)
      );
    }, 1200);
    return () => clearTimeout(t);
  }, [authReady, hydrated, session?.email, parsedData, selectedFileName, selectedSemester, schedulePreference, enrolledModules, mixableModules, selectedGroups, lockedGroups]);

  const handleSignOut = async () => {
    if (solverTimerRef.current) {
      clearTimeout(solverTimerRef.current);
      solverTimerRef.current = null;
    }
    pendingAuthIntentRef.current = null;
    clearLocalTimetable();
    await signOut();
    setParsedData(null);
    setSelectedSemester(null);
    setEnrolledModules([]);
    setSetupEnrolledModules([]);
    setMixableModules([]);
    setSetupMixableModules([]);
    setSelectedGroups({});
    setLockedGroups({});
    setGeneratorResult(null);
    setSolutionIndex(0);
    setSelectedFileName('');
    setSelectedEvent(null);
    setSelectedModuleFilter('ALL');
    setUploadError('');
    setUploadState('idle');
    setBusyLabel('');
    dismissClashNotice();
    setMenuOpen(false);
    setGuideOpen(false);
    setGroupsModalOpen(false);
    setActiveTab('list');
    setHydrated(false);
    navigateTo('landing');
  };

  const schedule = useMemo(() => {
    const grid = Array.from({ length: PERIODS.length }, () =>
      Array.from({ length: DAYS.length }, () => [])
    );

    events.forEach((event) => {
      const dayIndex = DAYS.indexOf(event.day);
      const periodIndex = PERIODS.indexOf(event.time);
      if (dayIndex >= 0 && periodIndex >= 0) {
        grid[periodIndex][dayIndex].push(event);
      }
    });
    return grid;
  }, [events]);

  const { clashingEventIds, totalClashes } = useMemo(() => {
    const clashIds = new Set();
    let pairCount = 0;
    const byDay = {};
    events.forEach((ev) => {
      const range = parseTimeRange(ev.fullTime || ev.time);
      const start = range.startMinutes;
      const end = range.durationMinutes > 0 ? range.endMinutes : start + (ev.duration || 1) * 60;
      if (!byDay[ev.day]) byDay[ev.day] = [];
      byDay[ev.day].push({ ev, start, end });
    });
    Object.values(byDay).forEach((dayItems) => {
      for (let i = 0; i < dayItems.length; i++) {
        for (let j = i + 1; j < dayItems.length; j++) {
          const a = dayItems[i];
          const b = dayItems[j];
          if (a.ev.id === b.ev.id) continue;
          if (a.start < b.end && b.start < a.end) {
            clashIds.add(a.ev.id);
            clashIds.add(b.ev.id);
            pairCount++;
          }
        }
      }
    });
    return { clashingEventIds: clashIds, totalClashes: pairCount };
  }, [events]);

  // Picks the dominant semester and pre-selects its modules on the setup screen.
  const initSetup = (recs) => {
    let s1Count = 0, s2Count = 0;
    recs.forEach((r) => {
      const s = (r.semester || '').toUpperCase().trim();
      if (s.startsWith('S1') || s.startsWith('Q1') || s.startsWith('Q2')) s1Count++;
      if (s.startsWith('S2') || s.startsWith('Q3') || s.startsWith('Q4')) s2Count++;
    });
    const detectedSem = s2Count >= s1Count ? 'S2' : 'S1';
    setSetupSemester(detectedSem);
    const detectedMods = Array.from(
      new Set(recs.filter((r) => isMatchingSemester(r.semester, detectedSem)).map((r) => r.module))
    ).sort();
    setSetupEnrolledModules(detectedMods);
    // Mixing lecture groups is opt-in: nothing is selected until the student chooses modules.
    setSetupMixableModules([]);
    setMixableModules([]);
  };

  const handleFile = async (file) => {
    if (!file) return;
    const name = file.name || '';
    const isPdf = file.type === 'application/pdf' || name.toLowerCase().endsWith('.pdf');
    const startsWithRequired = name.toUpperCase().startsWith('UP_MOD_XLS');
    if (!isPdf || !startsWithRequired) {
      setUploadError('Filename must start with UP_MOD_XLS and have a .pdf extension.');
      return;
    }
    const previousFileName = selectedFileName;
    const previousState = uploadState;
    setUploadError('');

    try {
      setUploadState('processing');
      // Parse 100% in-browser before clearing any currently loaded timetable so a
      // corrupt replacement PDF never wipes out the student's working schedule.
      const { parsePdf } = await import('./lib/pdfParser.js');
      const data = await parsePdf(file);

      setSelectedFileName(file.name);
      setSelectedEvent(null);
      setSelectedSemester(null);
      setSelectedGroups({});
      setLockedGroups({});
      setGroupsModalOpen(false);
      setGeneratorResult(null);
      setSolutionIndex(0);
      setParsedData(data);
      setUploadState('done');
      setSelectedModuleFilter('ALL');

      initSetup(data.records);
      trackEvent('pdf_parsed', { records: data.records?.length || 0 });
    } catch (e) {
      console.error('Client-side PDF parse error:', e);
      trackEvent('pdf_parse_failed');
      trackError('pdf_parse', e);
      setUploadError('Error parsing PDF: ' + (e.message || 'unknown error'));
      setSelectedFileName(previousFileName);
      setUploadState(previousState === 'processing' ? 'idle' : previousState);
    }
  };

  const onFileInputChange = (e) => {
    const f = e.target.files && e.target.files[0];
    handleFile(f);
    e.target.value = '';
  };

  const isFileDrag = (e) => {
    const types = e.dataTransfer?.types;
    if (!types) return false;
    return Array.from(types).includes('Files');
  };

  const makeDropHandlers = (zone) => ({
    onDragEnter: (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isFileDrag(e)) return;
      dragDepthRef.current[zone] = (dragDepthRef.current[zone] || 0) + 1;
      setDragZone(zone);
    },
    onDragOver: (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (isFileDrag(e) && dragZone !== zone) setDragZone(zone);
    },
    onDragLeave: (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isFileDrag(e)) return;
      const next = Math.max(0, (dragDepthRef.current[zone] || 0) - 1);
      dragDepthRef.current[zone] = next;
      if (next === 0) {
        setDragZone((cur) => (cur === zone ? null : cur));
      }
    },
    onDrop: (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current[zone] = 0;
      setDragZone(null);
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      handleFile(f);
    },
  });

  const sidebarDropHandlers = makeDropHandlers('sidebar');
  const welcomeDropHandlers = makeDropHandlers('welcome');
  const setupDropHandlers = makeDropHandlers('setup');

  const downloadPdf = async () => {
    if (!schedule || !selectedSemester) return;
    setIsExporting(true);
    try {
      const { exportTimetablePdf } = await import('./lib/timetablePdf.js');
      // Yield one frame so the "Generating PDF…" label paints before building the document.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      exportTimetablePdf({
        schedule,
        clashingEventIds,
        totalClashes,
        totalSessions: events.length,
        selectedSemester,
        schedulePreference,
        selectedModuleFilter,
      });
      trackEvent('pdf_exported', { semester: selectedSemester, preference: schedulePreference });
    } catch (err) {
      console.error('PDF export failed:', err);
      trackError('pdf_export', err);
    } finally {
      setIsExporting(false);
    }
  };

  const curSolution = generatorResult?.allSolutions?.[solutionIndex] || generatorResult?.bestSolution;
  const hasUnavoidableClashes = Boolean(generatorResult?.hasClashes);
  const isClashlessActive = Boolean(hasUnavoidableClashes && !generatorResult?.clashOverride);
  const activeStylePref = isClashlessActive ? null : schedulePreference;

  // The page the confirmation email links to. It comes first, even if the person is already signed in.
  if (authLanding) {
    const leaveLanding = (view) => {
      clearAuthLanding();
      setAuthLanding(null);
      navigateTo(view);
    };
    return (
      <Suspense fallback={<PageFallback />}>
        <EmailConfirmedPage
          landing={authLanding}
          onContinue={() => leaveLanding('generator')}
          onSignIn={() => leaveLanding('auth')}
        />
      </Suspense>
    );
  }

  // Public pages: they don't need to wait for the stored session.
  if (currentView === 'books') {
    return (
      <Suspense fallback={<PageFallback />}>
        <BooksPage session={session} authChecked={authReady} onNavigate={navigateTo} />
      </Suspense>
    );
  }
  if (currentView === 'guide') {
    return (
      <Suspense fallback={<PageFallback />}>
        <GuidePage onNavigate={navigateTo} />
      </Suspense>
    );
  }
  if (currentView === 'feedback') {
    return (
      <Suspense fallback={<PageFallback />}>
        <FeedbackPage session={session} onNavigate={navigateTo} />
      </Suspense>
    );
  }
  if (currentView === 'admin') {
    if (!authReady || !ownerChecked || !isOwner) return null;
    return (
      <Suspense fallback={<PageFallback />}>
        <AdminPage onNavigate={navigateTo} />
      </Suspense>
    );
  }
  if (currentView === 'terms' || currentView === 'privacy') {
    return (
      <Suspense fallback={<PageFallback />}>
        <LegalPage page={currentView} onNavigate={navigateTo} />
      </Suspense>
    );
  }

  // Only wait for stored session on /auth so signed-in visitors don't see a flash of the login form.
  if (!authReady && currentView === 'auth') return <PageFallback />;

  // Sign-in is optional: only show AuthPage when the user chooses to sign in (sync or Friends).
  if (!session && currentView === 'auth') {
    return (
      <Suspense fallback={<PageFallback />}>
        <AuthPage
          onAuthenticated={(s) => {
            setSession(s);
            navigateTo('generator');
          }}
          onBack={() => {
            const backTo = pendingAuthIntentRef.current ? 'generator' : 'landing';
            pendingAuthIntentRef.current = null;
            navigateTo(backTo);
          }}
          onNavigate={navigateTo}
        />
      </Suspense>
    );
  }

  if (currentView === 'landing') {
    return (
      <LandingPage
        onLaunchGenerator={() => navigateTo('generator')}
        onNavigate={navigateTo}
      />
    );
  }

  return (
    <div className="app-shell">
      <GeneratorSeo />
      <style>{`
        :root {
          --font-sans: var(--ss-font-body, 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif);
          --font-display: var(--ss-font-display, 'Bricolage Grotesque', 'Plus Jakarta Sans', sans-serif);
          --font-mono: var(--ss-font-mono, 'JetBrains Mono', 'SFMono-Regular', Menlo, Monaco, Consolas, monospace);
          --bg-canvas: var(--ss-canvas, #f6f8fb);
          --bg-surface: var(--ss-surface, #ffffff);
          --bg-subtle: var(--ss-subtle, #eff3f8);
          --border-color: var(--ss-line, #e2e7ef);
          --border-subtle: #edf1f6;
          --border-strong: var(--ss-line-strong, #cbd3e1);
          --text-primary: var(--ss-ink, #0d1b2e);
          --text-secondary: var(--ss-ink-secondary, #43536b);
          --text-muted: var(--ss-ink-muted, #64748b);
          --accent-blue: var(--ss-cobalt, #1d5cd1);
          --accent-blue-subtle: #eff6ff;
          --success: var(--ss-ok, #15803d);
          --success-bg: var(--ss-ok-bg, #f0fdf4);
          --success-border: var(--ss-ok-line, #bbf7d0);
          --danger: var(--ss-err, #b91c1c);
          --danger-bg: var(--ss-err-bg, #fef2f2);
          --danger-border: var(--ss-err-line, #fecaca);
          --action-primary: var(--ss-navy, #0d3460);
          --action-primary-hover: var(--ss-navy-hover, #144985);
        }

        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }

        body {
          font-family: var(--font-sans);
          font-size: 14px;
          background: var(--bg-canvas);
          color: var(--text-primary);
          line-height: 1.5;
          -webkit-font-smoothing: antialiased;
        }

        .app-shell {
          display: flex;
          flex-direction: column;
          min-height: 100vh;
          min-height: 100dvh;
        }

        /* Top Header Bar */
        .header-bar {
          height: 60px;
          background: rgba(255, 255, 255, 0.94);
          backdrop-filter: blur(8px);
          border-bottom: 1px solid var(--border-color);
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 20px;
          position: sticky;
          top: 0;
          z-index: 40;
          gap: 12px;
        }

        .header-brand {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }

        .brand-logo-mark {
          width: 34px;
          height: 34px;
          background: #ffffff;
          border-radius: 9px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 1px solid var(--border-color);
          overflow: hidden;
          flex-shrink: 0;
        }

        .brand-text-block {
          display: flex;
          flex-direction: column;
          gap: 1px;
        }

        .brand-title-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .brand-title-main {
          font-family: var(--font-display);
          font-size: 18px;
          font-weight: 700;
          color: var(--action-primary);
          letter-spacing: -0.025em;
        }

        .brand-subtext {
          font-family: var(--font-mono);
          font-size: 11px;
          color: var(--text-muted);
        }

        .header-left {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
        }

        .header-home-link {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-family: var(--font-sans);
          font-size: 13px;
          font-weight: 500;
          color: var(--text-secondary);
          background: transparent;
          border: none;
          border-left: 1px solid var(--border-color);
          padding: 4px 0 4px 12px;
          cursor: pointer;
          white-space: nowrap;
          transition: color 0.14s ease;
        }

        .header-home-link:hover {
          color: var(--action-primary);
        }

        .header-actions {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
          position: relative;
        }

        .header-feedback-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 36px;
          padding: 0 11px;
          border-radius: 9px;
          border: 1px solid #bfdbfe;
          background: #eff6ff;
          color: #0d3460;
          font-family: var(--font-sans);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease;
          white-space: nowrap;
        }
        .header-feedback-btn:hover {
          background: #dbeafe;
          border-color: #93c5fd;
        }
        @media (max-width: 640px) {
          .header-feedback-btn { padding: 0 9px; }
          .header-feedback-label { display: none; }
        }

        .header-signin-wrap {
          position: relative;
          display: inline-flex;
          align-items: center;
        }
        .header-signin-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 36px;
          padding: 0 13px;
          border-radius: 9px;
          border: 1px solid #0d3460;
          background: #0d3460;
          color: #ffffff;
          font-family: var(--font-sans);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
          box-shadow: 0 2px 6px rgba(13, 52, 96, 0.18);
          transition: background 0.15s ease, transform 0.12s ease, box-shadow 0.15s ease;
        }
        .header-signin-btn:hover {
          background: #144985;
          box-shadow: 0 4px 10px rgba(13, 52, 96, 0.24);
        }
        .header-signin-btn:active {
          transform: translateY(1px);
        }

        .signin-callout {
          position: absolute;
          top: calc(100% + 2px);
          right: 50%;
          display: flex;
          align-items: flex-start;
          gap: 2px;
          pointer-events: auto;
          z-index: 45;
          animation: signinCalloutFloat 2.8s ease-in-out infinite;
          filter: drop-shadow(0 3px 10px rgba(13, 27, 46, 0.14));
        }
        @keyframes signinCalloutFloat {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-3px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .signin-callout { animation: none; }
        }
        .signin-callout-bubble {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          margin-top: 22px;
          padding: 6px 10px 6px 11px;
          border-radius: 10px;
          background: #eff6ff;
          border: 1.5px solid #1d5cd1;
          color: #0d3460;
          font-family: var(--font-sans);
          font-size: 12px;
          font-weight: 700;
          line-height: 1.25;
          white-space: nowrap;
          cursor: pointer;
          transform: rotate(-2deg);
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .signin-callout-bubble:hover {
          background: #dbeafe;
          border-color: #0d3460;
        }
        .signin-callout-close {
          background: transparent;
          border: none;
          color: #1d5cd1;
          cursor: pointer;
          padding: 0 2px;
          font-size: 14px;
          line-height: 1;
          opacity: 0.7;
          display: inline-flex;
          align-items: center;
        }
        .signin-callout-close:hover {
          opacity: 1;
        }
        .signin-callout-arrow {
          width: 44px;
          height: 37px;
          margin-left: -2px;
          margin-top: 0;
          flex-shrink: 0;
          pointer-events: none;
          overflow: visible;
          color: #1d5cd1;
        }
        @media (max-width: 640px) {
          .header-signin-btn {
            height: 34px;
            padding: 0 10px;
            font-size: 12.5px;
            gap: 4px;
          }
          .header-signin-btn svg {
            display: none;
          }
          .signin-callout {
            right: 50%;
            top: calc(100% + 2px);
          }
          .signin-callout-bubble {
            font-size: 11px;
            padding: 5px 8px 5px 9px;
            margin-top: 18px;
          }
          .signin-callout-arrow {
            width: 34px;
            height: 29px;
          }
        }
        @media (max-width: 420px) {
          .header-home-link {
            display: none;
          }
          .signin-callout-bubble {
            max-width: 58vw;
            white-space: normal;
          }
        }

        .header-center-tabs {
          display: inline-flex;
          align-items: center;
          gap: 2px;
          background: var(--bg-subtle);
          border: 1px solid var(--border-color);
          border-radius: 10px;
          padding: 3px;
        }

        .view-tab-btn {
          font-family: var(--font-sans);
          font-size: 13px;
          font-weight: 600;
          color: var(--text-secondary);
          background: transparent;
          border: none;
          border-radius: 7px;
          padding: 6px 12px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          white-space: nowrap;
          transition: background 0.12s ease, color 0.12s ease, box-shadow 0.12s ease;
        }

        .view-tab-btn:hover {
          color: var(--text-primary);
        }

        .view-tab-btn.active {
          background: var(--bg-surface);
          color: var(--action-primary);
          box-shadow: 0 1px 2px rgba(13, 27, 46, 0.08);
        }

        /* User / Controls Dropdown Menu */
        .user-menu-wrap {
          position: relative;
        }

        .user-menu-trigger {
          font-family: var(--font-sans);
          font-size: 13px;
          font-weight: 600;
          color: var(--text-primary);
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 9px;
          padding: 6px 11px;
          min-height: 38px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          white-space: nowrap;
          transition: background 0.12s ease, border-color 0.12s ease;
        }

        .user-menu-trigger:hover,
        .user-menu-trigger[aria-expanded="true"] {
          background: var(--bg-subtle);
          border-color: var(--border-strong);
        }

        .user-menu-trigger:focus-visible {
          outline: 2px solid var(--accent-blue);
          outline-offset: 2px;
        }

        .user-menu-label-desktop {
          font-family: var(--font-mono);
          font-size: 12.5px;
          font-weight: 600;
          color: var(--action-primary);
        }

        .user-menu-label-mobile {
          display: none;
          font-size: 13px;
          font-weight: 600;
          color: var(--text-primary);
        }

        .user-menu-chevron {
          display: inline-flex;
          color: var(--text-muted);
          transition: transform 0.15s ease;
        }

        .user-menu-trigger[aria-expanded="true"] .user-menu-chevron {
          transform: rotate(180deg);
          color: var(--action-primary);
        }

        .user-menu-backdrop {
          display: none;
        }

        .user-menu-panel {
          position: absolute;
          top: calc(100% + 8px);
          right: 0;
          width: 304px;
          max-height: calc(100dvh - 76px);
          overflow-y: auto;
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 14px;
          box-shadow: 0 12px 32px rgba(13, 27, 46, 0.14), 0 2px 6px rgba(13, 27, 46, 0.06);
          z-index: 60;
          padding: 6px;
          display: flex;
          flex-direction: column;
        }

        .menu-section {
          padding: 8px 10px;
          display: flex;
          flex-direction: column;
          gap: 7px;
        }

        .menu-section + .menu-section {
          border-top: 1px solid var(--border-subtle);
        }

        .menu-section-mobile-only {
          display: none;
        }

        .menu-pref-mobile-only {
          display: none;
        }

        .sidebar-pref-section {
          display: block;
        }

        .sidebar-pref-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 6px;
        }

        .sidebar-pref-btn {
          font-family: var(--font-sans);
          font-size: 12.5px;
          font-weight: 600;
          color: var(--text-secondary);
          background: var(--bg-canvas);
          border: 1px solid var(--border-color);
          border-radius: 8px;
          padding: 8px 10px;
          min-height: 36px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          white-space: nowrap;
          transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
        }

        .sidebar-pref-btn:hover {
          background: var(--bg-subtle);
          border-color: var(--border-strong);
          color: var(--text-primary);
        }

        .sidebar-pref-btn.active {
          background: var(--accent-blue-subtle);
          border-color: var(--action-primary);
          color: var(--action-primary);
          box-shadow: 0 0 0 1px var(--action-primary);
        }

        .sidebar-pref-btn.is-clashless {
          grid-column: 1 / -1;
          justify-content: space-between;
          padding: 9px 12px;
        }
        .sidebar-pref-btn.is-clashless .clashless-btn-left {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .sidebar-pref-btn.is-clashless .clashless-btn-meta {
          font-size: 11px;
          font-weight: 600;
          opacity: 0.78;
        }
        .sidebar-pref-btn.is-clashless.active {
          background: #fef3c7;
          border-color: #d97706;
          color: #92400e;
          box-shadow: 0 0 0 1px #d97706;
        }
        .menu-seg-btn.is-clashless {
          grid-column: 1 / -1;
        }
        .menu-seg-btn.is-clashless.active {
          background: #fef3c7;
          color: #92400e;
          border-color: #f59e0b;
        }

        .menu-account-email {
          font-family: var(--font-mono);
          font-size: 12px;
          color: var(--text-secondary);
          overflow-wrap: anywhere;
        }

        .menu-account-sub {
          font-size: 12px;
          color: var(--text-muted);
        }

        .menu-label {
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--text-muted);
        }

        .menu-item-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 9px 10px;
          min-height: 40px;
          background: transparent;
          border: none;
          border-radius: 8px;
          font-family: var(--font-sans);
          font-size: 13.5px;
          font-weight: 600;
          color: var(--text-primary);
          cursor: pointer;
          text-align: left;
          transition: background 0.12s ease, color 0.12s ease;
        }

        .menu-item-btn:hover:not(:disabled) {
          background: var(--bg-subtle);
        }

        .menu-item-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .menu-item-left {
          display: inline-flex;
          align-items: center;
          gap: 9px;
        }

        .menu-item-meta {
          font-family: var(--font-mono);
          font-size: 11.5px;
          font-weight: 600;
          color: var(--text-muted);
        }

        .menu-item-primary {
          color: var(--action-primary);
        }

        .menu-item-danger {
          color: var(--danger);
        }

        .menu-view-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 3px;
          background: var(--bg-subtle);
          border: 1px solid var(--border-color);
          border-radius: 9px;
          padding: 3px;
        }

        .menu-sem-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 3px;
          background: var(--bg-subtle);
          border: 1px solid var(--border-color);
          border-radius: 9px;
          padding: 3px;
        }

        .menu-pref-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 4px;
          background: var(--bg-subtle);
          border: 1px solid var(--border-color);
          border-radius: 9px;
          padding: 3px;
        }

        .menu-seg-btn {
          font-family: var(--font-sans);
          font-size: 12.5px;
          font-weight: 600;
          color: var(--text-secondary);
          background: transparent;
          border: none;
          border-radius: 6px;
          padding: 7px 6px;
          min-height: 36px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          white-space: nowrap;
          transition: background 0.12s ease, color 0.12s ease;
        }

        .menu-seg-btn:hover {
          color: var(--text-primary);
        }

        .menu-seg-btn.active {
          background: var(--bg-surface);
          color: var(--action-primary);
          box-shadow: 0 1px 2px rgba(13, 27, 46, 0.08);
        }

        .mobile-doc-bar {
          display: none;
        }

        .mobile-upload-alert {
          display: none;
        }

        /* Slim conditional notice bar (only when filtered or clashing) */
        .focus-notice-bar {
          margin: 12px 20px 0;
          padding: 9px 14px;
          background: var(--accent-blue-subtle);
          border: 1px solid #bfdbfe;
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          font-size: 13px;
          color: var(--action-primary);
        }

        /* Buttons & Segmented Controls */
        .btn {
          font-family: var(--font-sans);
          font-size: 13px;
          font-weight: 600;
          padding: 7px 13px;
          border-radius: 9px;
          border: 1px solid var(--border-color);
          background: var(--bg-surface);
          color: var(--text-primary);
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          white-space: nowrap;
          transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
        }

        .btn:hover {
          background: var(--bg-subtle);
          border-color: var(--border-strong);
        }

        .btn-primary {
          background: var(--action-primary);
          color: #ffffff;
          border-color: var(--action-primary);
        }

        .btn-primary:hover {
          background: var(--action-primary-hover);
          border-color: var(--action-primary-hover);
        }

        .btn-sm {
          font-size: 12px;
          padding: 5px 10px;
          border-radius: 7px;
        }

        .btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .segmented-group {
          display: inline-flex;
          background: var(--bg-subtle);
          border: 1px solid var(--border-color);
          border-radius: 9px;
          padding: 3px;
          gap: 2px;
        }

        .segmented-btn {
          font-family: var(--font-sans);
          font-size: 12px;
          font-weight: 600;
          padding: 5px 10px;
          border-radius: 6px;
          border: none;
          background: transparent;
          color: var(--text-muted);
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          transition: background 0.12s ease, color 0.12s ease;
        }

        .segmented-btn:hover {
          color: var(--text-primary);
        }

        .segmented-btn.active {
          background: var(--bg-surface);
          color: var(--action-primary);
          box-shadow: 0 1px 2px rgba(13, 27, 46, 0.08);
        }

        /* Workstation Layout */
        .workspace-grid {
          display: grid;
          grid-template-columns: 320px minmax(0, 1fr);
          flex: 1;
          min-height: calc(100vh - 60px);
          min-height: calc(100dvh - 60px);
          align-items: start;
        }

        .sidebar-rail {
          background: var(--bg-surface);
          border-right: 1px solid var(--border-color);
          display: flex;
          flex-direction: column;
          position: sticky;
          top: 60px;
          align-self: start;
          height: calc(100vh - 60px);
          height: calc(100dvh - 60px);
          max-height: calc(100vh - 60px);
          max-height: calc(100dvh - 60px);
          overflow-y: auto;
          overscroll-behavior: contain;
          scrollbar-width: thin;
          scrollbar-color: #cbd5e1 transparent;
        }

        .sidebar-rail::-webkit-scrollbar {
          width: 6px;
        }

        .sidebar-rail::-webkit-scrollbar-track {
          background: transparent;
        }

        .sidebar-rail::-webkit-scrollbar-thumb {
          background: #cbd5e1;
          border-radius: 999px;
        }

        .sidebar-rail::-webkit-scrollbar-thumb:hover {
          background: #94a3b8;
        }

        .sidebar-section {
          padding: 14px 16px;
          border-bottom: 1px solid var(--border-color);
          flex-shrink: 0;
        }

        .sidebar-section-modules {
          border-bottom: none;
          padding-bottom: 32px;
        }

        .sidebar-file-compact {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          background: var(--bg-canvas);
          border: 1px solid var(--border-color);
          border-radius: 10px;
        }

        .sidebar-file-info {
          min-width: 0;
          flex: 1;
        }

        .sidebar-heading {
          font-size: 12px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--text-muted);
          margin-bottom: 10px;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        /* Dropzone Component */
        .dropzone {
          border: 1.5px dashed var(--border-strong);
          background: var(--bg-canvas);
          border-radius: 10px;
          padding: 16px 12px;
          text-align: center;
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease;
        }

        .dropzone:hover,
        .dropzone.is-drag-active {
          border-color: var(--accent-blue);
          background: #eff6ff;
        }

        .dropzone.is-drag-active {
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
        }

        .dropzone-label {
          font-size: 13px;
          font-weight: 600;
          color: var(--text-primary);
          margin-top: 6px;
        }

        .dropzone-hint {
          font-size: 11px;
          font-family: var(--font-mono);
          color: var(--text-muted);
          margin-top: 2px;
        }

        /* Main Welcome / Setup Drag-and-Drop Zone (prominent on laptop/desktop) */
        .welcome-upload-card {
          padding: 52px 28px;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
        }

        .welcome-dropzone {
          width: min(520px, 100%);
          border: 2px dashed var(--border-strong);
          background: var(--bg-canvas);
          border-radius: 14px;
          padding: 32px 24px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
        }

        .welcome-dropzone:hover,
        .welcome-dropzone.is-drag-active {
          border-color: var(--accent-blue);
          background: #eff6ff;
        }

        .welcome-dropzone.is-drag-active {
          box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.14);
          transform: translateY(-1px);
        }

        .welcome-dropzone:focus-visible {
          outline: none;
          border-color: var(--accent-blue);
          box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.16);
        }

        .welcome-dropzone-icon {
          width: 44px;
          height: 44px;
          border-radius: 12px;
          background: #ffffff;
          border: 1px solid var(--border-color);
          color: var(--action-primary);
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .welcome-dropzone.is-drag-active .welcome-dropzone-icon {
          background: var(--action-primary);
          border-color: var(--action-primary);
          color: #ffffff;
        }

        .welcome-dropzone-prompt {
          font-size: 14.5px;
          font-weight: 600;
          color: var(--text-primary);
          line-height: 1.4;
        }

        .welcome-dropzone-sub {
          font-size: 12.5px;
          color: var(--text-muted);
          margin-top: -4px;
        }

        .welcome-dropzone-or {
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--text-muted);
          margin: 2px 0;
        }

        .welcome-actions-row {
          margin-top: 14px;
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 10px;
        }

        .setup-workflow-card.is-drag-active {
          border-color: var(--accent-blue);
          box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.14);
          position: relative;
        }

        .setup-drop-hint {
          margin-top: 8px;
          font-size: 12px;
          color: var(--text-muted);
        }

        .setup-drop-overlay {
          position: absolute;
          inset: 0;
          border-radius: 16px;
          background: rgba(239, 246, 255, 0.92);
          border: 2px dashed var(--accent-blue);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          color: var(--action-primary);
          font-size: 15px;
          font-weight: 700;
          z-index: 10;
          pointer-events: none;
        }

        .file-status-card {
          margin-top: 10px;
          padding: 10px 12px;
          background: var(--bg-subtle);
          border: 1px solid var(--border-color);
          border-radius: 10px;
          font-size: 12px;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .file-status-name {
          font-family: var(--font-mono);
          font-weight: 600;
          color: var(--text-primary);
          word-break: break-all;
        }

        .file-status-count {
          color: var(--text-secondary);
          display: flex;
          align-items: center;
          gap: 5px;
          font-variant-numeric: tabular-nums;
        }

        .alert-error {
          margin-top: 10px;
          padding: 10px 12px;
          background: var(--danger-bg);
          border: 1px solid var(--danger-border);
          color: var(--danger);
          font-size: 13px;
          border-radius: 10px;
          display: flex;
          align-items: flex-start;
          gap: 6px;
        }

        /* Schedule Status Banner in Sidebar */
        .schedule-status-banner {
          background: var(--success-bg);
          border: 1px solid var(--success-border);
          padding: 11px 13px;
          border-radius: 10px;
          font-size: 12px;
        }

        .schedule-status-banner.has-clash-banner {
          background: #fffbeb;
          border-color: #fde68a;
        }

        .schedule-status-title {
          font-weight: 600;
          color: var(--success);
          display: flex;
          align-items: center;
          gap: 6px;
          margin-bottom: 3px;
        }

        .schedule-status-title.has-clash-title {
          color: #92400e;
        }

        .schedule-status-meta {
          color: var(--text-secondary);
          font-family: var(--font-mono);
          font-size: 11.5px;
          line-height: 1.45;
          font-variant-numeric: tabular-nums;
        }

        /* Solution Carousel Navigator */
        .solution-navigator {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 9px;
          padding: 6px 10px;
          margin-top: 10px;
          gap: 8px;
        }

        .solution-nav-info {
          font-size: 12px;
          font-family: var(--font-mono);
          font-weight: 600;
          color: var(--text-primary);
          text-align: center;
          font-variant-numeric: tabular-nums;
        }

        .enrolled-module-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .enrolled-module-card {
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 10px;
          padding: 10px 12px;
          transition: border-color 0.12s ease, background 0.12s ease;
        }

        .enrolled-module-card.focused {
          border-color: var(--accent-blue);
          background: #eff6ff;
        }

        .enrolled-module-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 6px;
        }

        .module-swatch {
          width: 10px;
          height: 10px;
          border-radius: 2px;
          border: 1px solid rgba(0, 0, 0, 0.15);
        }

        .mix-toggle-pill {
          font-family: var(--font-mono);
          font-size: 11px;
          font-weight: 500;
          padding: 3px 7px;
          border-radius: 6px;
          border: 1px solid var(--border-color);
          background: var(--bg-subtle);
          color: var(--text-muted);
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          transition: all 0.1s ease;
        }

        .mix-toggle-pill:hover {
          color: var(--text-primary);
          border-color: #94a3b8;
        }

        .mix-toggle-pill.active {
          background: #eff6ff;
          border-color: #bfdbfe;
          color: #0284c7;
          font-weight: 600;
        }

        .activity-selectors-grid {
          display: flex;
          flex-direction: column;
          gap: 7px;
          margin-top: 8px;
          border-top: 1px solid var(--border-subtle);
          padding-top: 8px;
        }

        .activity-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font-size: 12px;
        }

        .activity-label {
          font-family: var(--font-mono);
          font-size: 11.5px;
          font-weight: 600;
          color: var(--text-secondary);
        }

        .group-select {
          font-family: var(--font-mono);
          font-size: 12px;
          font-weight: 500;
          min-width: 84px;
          padding: 5px 10px;
          border-radius: 7px;
          border: 1px solid var(--border-color);
          background: var(--bg-surface);
          color: var(--text-primary);
          cursor: pointer;
          transition: border-color 0.12s ease, background 0.12s ease;
        }

        .group-select:hover {
          border-color: var(--border-strong);
          background: var(--bg-subtle);
        }

        .group-select:focus {
          outline: none;
          border-color: var(--action-primary);
          box-shadow: 0 0 0 2px rgba(29, 92, 209, 0.14);
        }

        .signup-cta-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px solid #bfdbfe;
          background: #eff6ff;
          color: #0d3460;
          cursor: pointer;
          text-align: left;
          transition: background 0.12s ease, border-color 0.12s ease;
        }
        .signup-cta-btn:hover {
          background: #dbeafe;
          border-color: #93c5fd;
        }
        .signup-cta-left {
          display: flex;
          align-items: flex-start;
          gap: 9px;
          min-width: 0;
        }
        .signup-cta-icon {
          margin-top: 2px;
          color: #1d5cd1;
          flex-shrink: 0;
        }
        .signup-cta-title {
          font-size: 13px;
          font-weight: 700;
          color: #0d3460;
          line-height: 1.25;
        }
        .signup-cta-sub {
          font-size: 11.5px;
          color: #43536b;
          margin-top: 2px;
          line-height: 1.3;
        }
        .lock-count-badge {
          font-family: var(--font-mono);
          font-size: 11px;
          font-weight: 700;
          padding: 2px 7px;
          border-radius: 999px;
          background: #fef3c7;
          border: 1px solid #f59e0b;
          color: #92400e;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .activity-lock-badge {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          margin-left: 5px;
          padding: 1px 5px;
          border-radius: 4px;
          background: #fef3c7;
          border: 1px solid #fcd34d;
          color: #92400e;
          font-family: var(--font-mono);
          font-size: 10px;
          font-weight: 700;
          vertical-align: middle;
        }
        .setup-actions-row {
          margin-top: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-wrap: wrap;
          gap: 10px;
        }
        .setup-stuck-btn {
          border-color: #fcd34d;
          background: #fffbeb;
          color: #92400e;
        }
        .setup-stuck-btn:hover:not(:disabled) {
          background: #fef3c7;
          border-color: #f59e0b;
        }
        .setup-actions-hint {
          margin-top: 10px;
          text-align: center;
          font-size: 12px;
          color: var(--text-muted);
        }

        /* Setup Workflow Screen (Module Selection + Mixing + Preference) */
        .setup-workflow-card {
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 16px;
          padding: 36px 32px;
          max-width: 980px;
          margin: 28px auto;
        }

        .setup-workflow-header {
          text-align: center;
          margin-bottom: 26px;
        }

        .setup-workflow-title {
          font-family: var(--font-display);
          font-size: clamp(22px, 2.5vw, 28px);
          font-weight: 700;
          letter-spacing: -0.025em;
          color: var(--text-primary);
          margin-top: 8px;
          margin-bottom: 8px;
          text-wrap: balance;
        }

        .setup-workflow-desc {
          font-size: 14.5px;
          color: var(--text-secondary);
          line-height: 1.55;
          max-width: 58ch;
          margin: 0 auto;
        }

        .setup-steps-grid-3 {
          display: grid;
          grid-template-columns: 1.1fr 1fr 1.1fr;
          gap: 16px;
        }

        .setup-step-card {
          background: var(--bg-canvas);
          border: 1px solid var(--border-color);
          border-radius: 12px;
          padding: 18px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .setup-step-number {
          font-family: var(--font-mono);
          font-size: 11px;
          font-weight: 700;
          color: var(--accent-blue);
          text-transform: uppercase;
          letter-spacing: 0.06em;
        }

        .setup-step-label {
          font-family: var(--font-display);
          font-size: 15.5px;
          font-weight: 700;
          color: var(--text-primary);
        }

        .setup-step-subdesc {
          font-size: 12.5px;
          color: var(--text-muted);
          line-height: 1.45;
        }

        .module-checkbox-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
          gap: 6px;
          max-height: 200px;
          overflow-y: auto;
          padding: 8px;
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 10px;
        }

        .module-checkbox-label {
          font-family: var(--font-mono);
          font-size: 12px;
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 8px;
          border-radius: 6px;
          cursor: pointer;
          border: 1px solid transparent;
        }

        .module-checkbox-label:hover {
          background: var(--bg-subtle);
        }

        .module-checkbox-label.selected {
          background: #eff6ff;
          border-color: #bfdbfe;
          color: var(--action-primary);
          font-weight: 600;
        }

        .setup-options-group {
          display: flex;
          gap: 8px;
        }

        .setup-options-grid-2 {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }

        .setup-option-btn {
          border: 1px solid var(--border-color);
          background: var(--bg-surface);
          padding: 11px 13px;
          border-radius: 10px;
          cursor: pointer;
          text-align: left;
          transition: border-color 0.12s ease, background 0.12s ease;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .setup-option-btn:hover {
          border-color: var(--border-strong);
        }

        .setup-option-btn.active {
          border-color: var(--action-primary);
          background: #eff6ff;
          box-shadow: 0 0 0 1px var(--action-primary);
        }

        /* Main Workspace Canvas */
        .main-canvas {
          background: var(--bg-canvas);
          display: flex;
          flex-direction: column;
          overflow-x: auto;
        }

        .canvas-toolbar {
          padding: 10px 20px;
          background: var(--bg-surface);
          border-bottom: 1px solid var(--border-color);
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
        }

        .canvas-meta {
          font-size: 13px;
          color: var(--text-secondary);
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }

        .status-chip {
          font-family: var(--font-mono);
          font-size: 11.5px;
          font-weight: 600;
          background: var(--bg-subtle);
          color: var(--action-primary);
          padding: 3px 9px;
          border-radius: 6px;
          border: 1px solid var(--border-color);
          font-variant-numeric: tabular-nums;
        }

        .clash-warning-box {
          margin: 14px 20px 0;
          padding: 10px 14px;
          background: #fffbeb;
          border: 1px solid #fde68a;
          border-radius: 10px;
          font-size: 13px;
          color: #78350f;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .clash-bar-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px 12px;
        }

        .clash-bar-summary {
          display: flex;
          align-items: center;
          gap: 7px;
          color: #92400e;
          font-size: 13px;
          line-height: 1.35;
        }

        .clash-bar-actions {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
        }

        .clash-override-btn {
          padding: 4px 10px;
          border-radius: 7px;
          border: 1px solid #fcd34d;
          background: #ffffff;
          color: #78350f;
          font-family: var(--font-sans);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
          transition: background 0.12s ease, border-color 0.12s ease;
        }

        .clash-override-btn:hover {
          background: #fef3c7;
          border-color: #f59e0b;
        }

        .clash-override-btn.primary {
          background: #b45309;
          border-color: #b45309;
          color: #ffffff;
        }

        .clash-override-btn.primary:hover {
          background: #92400e;
          border-color: #92400e;
        }

        .clash-details-list {
          border-top: 1px solid #fde68a;
          padding-top: 8px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .clash-item-bullet {
          font-family: var(--font-mono);
          font-size: 11.5px;
          color: #92400e;
          line-height: 1.45;
        }

        /* Timetable Schedule Grid */
        .timetable-container {
          padding: 20px;
          flex: 1;
        }

        .timetable-board {
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 14px;
          overflow-x: auto;
          overflow-y: hidden;
          -webkit-overflow-scrolling: touch;
        }

        .timetable-grid {
          display: grid;
          grid-template-columns: 74px repeat(5, minmax(150px, 1fr));
          border-collapse: collapse;
          width: 100%;
        }

        .grid-header-cell {
          background: var(--bg-subtle);
          color: var(--text-secondary);
          font-size: 11.5px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          padding: 11px 12px;
          border-bottom: 1px solid var(--border-color);
          border-right: 1px solid var(--border-color);
          text-align: center;
        }

        /* Keep the time column and header in view while the days scroll sideways. */
        .time-col-cell, .timetable-grid > .grid-header-cell:first-child {
          position: sticky;
          left: 0;
          z-index: 3;
          box-shadow: 2px 0 6px -2px rgba(13, 27, 46, 0.06);
        }
        .time-col-cell {
          font-family: var(--font-mono);
          font-size: 11.5px;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          color: var(--text-muted);
          background: var(--bg-subtle);
          padding: 10px 8px;
          border-bottom: 1px solid var(--border-color);
          border-right: 1px solid var(--border-color);
          text-align: center;
          display: flex;
          align-items: flex-start;
          justify-content: center;
        }

        .slot-cell {
          border-bottom: 1px solid var(--border-subtle);
          border-right: 1px solid var(--border-subtle);
          padding: 6px;
          min-height: 94px;
          display: flex;
          flex-direction: column;
          gap: 5px;
          background: var(--bg-surface);
          position: relative;
        }

        .slot-cell.has-clash {
          background: #fff1f2 !important;
          outline: 2px solid #ef4444;
          outline-offset: -2px;
          z-index: 2;
        }

        .clash-indicator-badge {
          font-family: var(--font-mono);
          font-size: 11px;
          font-weight: 600;
          color: #dc2626;
          background: #fef2f2;
          border: 1px solid #fecaca;
          padding: 2px 6px;
          border-radius: 3px;
          margin-bottom: 2px;
          align-self: flex-start;
          line-height: 1.2;
        }

        .clash-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #ef4444;
          display: inline-block;
          flex-shrink: 0;
        }

        .clash-summary-chip {
          font-family: var(--font-mono);
          font-size: 12px;
          font-weight: 600;
          background: #fef2f2;
          color: #dc2626;
          padding: 3px 8px;
          border-radius: 3px;
          border: 1px solid #fecaca;
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }

        /* Class Block Cards */
        .class-block {
          border-radius: 8px;
          padding: 8px 10px;
          border: 1px solid transparent;
          cursor: pointer;
          transition: transform 0.06s ease, border-color 0.12s ease;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          min-height: 74px;
        }

        .class-block.class-block-clashing {
          border: 1.5px solid #ef4444 !important;
          background: #fff1f2 !important;
        }

        .class-block:hover {
          border-color: var(--border-strong) !important;
        }

        .class-block-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 6px;
        }

        .class-module-title {
          font-family: var(--font-mono);
          font-size: 13px;
          font-weight: 700;
          letter-spacing: -0.01em;
          line-height: 1.25;
        }

        .class-act-badge {
          font-family: var(--font-mono);
          font-size: 10px;
          font-weight: 600;
          opacity: 0.85;
          border: 1px solid currentColor;
          border-radius: 2px;
          padding: 0 4px;
          line-height: 1.2;
        }

        .class-block-body {
          margin-top: 5px;
        }

        .class-venue {
          font-size: 12px;
          font-weight: 500;
          line-height: 1.3;
          color: var(--text-primary);
        }

        .class-group {
          font-size: 11px;
          font-family: var(--font-mono);
          opacity: 0.85;
          margin-top: 2px;
        }

        /* Inspector Drawer / Modal */
        .inspector-overlay {
          position: fixed;
          inset: 0;
          background: rgba(15, 23, 42, 0.4);
          backdrop-filter: blur(2px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 100;
          padding: 20px;
        }

        .inspector-panel {
          background: var(--bg-surface);
          border: 1px solid var(--border-color);
          border-radius: 6px;
          width: min(480px, 100%);
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.12);
          overflow: hidden;
        }

        .inspector-header {
          padding: 14px 18px;
          border-bottom: 1px solid var(--border-color);
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: var(--bg-subtle);
        }

        .inspector-title {
          font-family: var(--font-mono);
          font-size: 15px;
          font-weight: 700;
          color: var(--text-primary);
          margin: 0;
        }

        .inspector-close-btn {
          background: transparent;
          border: none;
          color: var(--text-muted);
          cursor: pointer;
          padding: 4px;
          border-radius: 4px;
          display: flex;
        }

        .inspector-close-btn:hover {
          color: var(--text-primary);
          background: var(--border-color);
        }

        .inspector-grid {
          padding: 18px;
          display: grid;
          grid-template-columns: 110px 1fr;
          row-gap: 12px;
          font-size: 13px;
        }

        .inspector-key {
          color: var(--text-muted);
          font-weight: 500;
        }

        .inspector-val {
          color: var(--text-primary);
          font-weight: 500;
        }

        .inspector-val.mono {
          font-family: var(--font-mono);
        }

        .inspector-footer {
          padding: 12px 18px;
          border-top: 1px solid var(--border-color);
          background: var(--bg-subtle);
          display: flex;
          align-items: center;
          justify-content: flex-end;
        }

        .font-mono {
          font-family: var(--font-mono);
        }

        @media (max-width: 860px) {
          .workspace-grid {
            grid-template-columns: 1fr;
            min-height: 0;
          }
          .sidebar-rail {
            position: static;
            top: auto;
            height: auto;
            max-height: none;
            overflow-y: visible;
            overscroll-behavior: auto;
            border-right: none;
            border-bottom: 1px solid var(--border-color);
            padding-bottom: env(safe-area-inset-bottom, 0px);
          }
          .main-canvas {
            padding-bottom: env(safe-area-inset-bottom, 0px);
          }
          /* Once a timetable exists, show it first and the module controls underneath. */
          .workspace-grid.has-timetable .main-canvas { order: -1; }
          .workspace-grid.has-timetable .sidebar-rail {
            border-bottom: none;
            border-top: 1px solid var(--border-color);
          }
          .setup-steps-grid,
          .setup-steps-grid-3 {
            grid-template-columns: 1fr;
          }

          /* Header stays a single ultra-calm row; everything else lives in the menu dropdown. */
          .header-bar {
            height: 54px;
            min-height: 54px;
            flex-wrap: nowrap;
            gap: 8px;
            padding: 0 12px;
            position: sticky;
            top: 0;
          }
          .header-center-tabs { display: none; }
          .menu-section-mobile-only { display: flex; }
          .menu-pref-mobile-only { display: flex; flex-direction: column; gap: 7px; }
          .sidebar-pref-section { display: none; }
          .user-menu-trigger {
            min-height: 40px;
            padding: 6px 11px;
          }
          .user-menu-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            background: rgba(13, 27, 46, 0.24);
            z-index: 55;
          }
          .user-menu-panel {
            position: fixed;
            top: 58px;
            right: 12px;
            left: 12px;
            width: auto;
            max-width: 380px;
            margin-left: auto;
            max-height: calc(100dvh - 76px);
          }
          .menu-item-btn { min-height: 44px; }
          .menu-seg-btn { min-height: 42px; }
          .focus-notice-bar { margin: 10px 12px 0; }

          .btn { min-height: 40px; }
          .btn-sm { min-height: 38px; }
          .module-checkbox-label { min-height: 40px; padding: 8px 10px; }
          .setup-option-btn { min-height: 48px; padding: 12px 14px; }
          .mix-toggle-pill { min-height: 34px; padding: 4px 8px; }

          .canvas-toolbar { padding: 10px 12px; }
          .timetable-container { padding: 12px; -webkit-overflow-scrolling: touch; }
          .setup-workflow-card { padding: 20px 16px; margin: 12px; }
          .setup-drop-hint { display: none; }
          .welcome-upload-card { padding: 40px 18px; }
          .welcome-dropzone {
            border: none;
            background: transparent;
            padding: 0;
          }
          .welcome-dropzone-icon,
          .welcome-dropzone-prompt,
          .welcome-dropzone-sub,
          .welcome-dropzone-or { display: none; }
          .clash-warning-box { margin: 12px 12px 0; }
          .mobile-doc-bar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 8px 10px;
            margin: 12px 12px 0;
            padding: 9px 12px;
            background: var(--bg-surface);
            border: 1px solid var(--border-color);
            border-radius: 10px;
          }
          .mobile-doc-info {
            display: flex;
            align-items: center;
            gap: 7px;
            flex: 1 1 140px;
            min-width: 0;
            color: var(--text-secondary);
            font-family: var(--font-mono);
            font-size: 12px;
            font-weight: 600;
          }
          .mobile-doc-info span {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .mobile-upload-alert {
            display: flex;
            margin: 10px 12px 0;
          }

          /* 16px stops iOS Safari zooming the page when a field gets focus. */
          .group-select { font-size: 16px; min-height: 40px; }
        }

        @media (max-width: 640px) {
          .header-home-link { display: none; }
          .account-chip { display: none; }
          .user-menu-label-desktop { display: none; }
          .user-menu-label-mobile { display: inline; }
          .timetable-grid { grid-template-columns: 52px repeat(5, minmax(132px, 1fr)); }
          .time-col-cell { padding: 10px 4px; font-size: 11px; }
          .setup-options-grid-2 { grid-template-columns: 1fr; }
          .canvas-toolbar {
            flex-direction: column;
            align-items: flex-start;
            gap: 8px;
          }
          .canvas-meta { font-size: 12.5px; }

          /* Class details open as a bottom sheet instead of a floating card. */
          .inspector-overlay { align-items: flex-end; padding: 0; }
          .inspector-panel {
            width: 100%;
            max-height: 85vh;
            max-height: 85dvh;
            overflow-y: auto;
            border-radius: 14px 14px 0 0;
            padding-bottom: env(safe-area-inset-bottom, 0px);
          }
          .inspector-close-btn {
            width: 44px;
            height: 44px;
            align-items: center;
            justify-content: center;
          }
          .inspector-grid { grid-template-columns: 96px 1fr; }
          .inspector-footer .btn { width: 100%; justify-content: center; min-height: 44px; }
        }

        .account-chip {
          font-family: var(--font-mono);
          font-size: 12px;
          color: var(--text-secondary);
          padding: 0 4px;
          white-space: nowrap;
        }
        .guide-link {
          background: none;
          border: none;
          padding: 0;
          margin-top: 8px;
          font: inherit;
          font-size: 12px;
          font-weight: 600;
          color: #2563eb;
          cursor: pointer;
        }
        .guide-link:hover { text-decoration: underline; }

        .guide-pill-btn {
          width: 100%;
          margin-top: 9px;
          padding: 8px 11px;
          border-radius: 9px;
          border: 1px solid #bfdbfe;
          background: #eff6ff;
          color: #0d3460;
          font-family: var(--font-sans);
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          transition: background 0.12s ease, border-color 0.12s ease;
        }
        .guide-pill-btn:hover {
          background: #dbeafe;
          border-color: #93c5fd;
        }
        .guide-pill-btn.inline {
          width: auto;
          margin-top: 0;
          padding: 10px 16px;
          font-size: 13.5px;
        }
        .guide-compact-btn {
          border-color: #bfdbfe;
          background: #eff6ff;
          color: #0d3460;
        }
        .guide-compact-btn:hover {
          background: #dbeafe;
          border-color: #93c5fd;
        }
        .mobile-doc-actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        .error-guide-btn {
          margin-top: 6px;
          background: #ffffff;
          border: 1px solid #fca5a5;
          color: #991b1b;
          border-radius: 7px;
          padding: 4px 10px;
          font-family: var(--font-sans);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .error-guide-btn:hover {
          background: #fef2f2;
        }
      `}</style>

      {/* Top Utility Header — calm single row, zero horizontal scrolling */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf"
        style={{ display: 'none' }}
        onChange={onFileInputChange}
      />
      <header className="header-bar">
        <div className="header-left">
          <div
            className="header-brand"
            onClick={() => navigateTo('landing')}
            style={{ cursor: 'pointer' }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') navigateTo('landing'); }}
            title="Back to StudyStack Landing Page"
          >
            <div className="brand-logo-mark" aria-hidden="true">
              <img src="/studystack-mark.png" alt="StudyStack" width="26" height="26" style={{ objectFit: 'contain', display: 'block' }} />
            </div>
            <div className="brand-text-block">
              <div className="brand-title-row">
                <span className="brand-title-main">StudyStack</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="header-home-link"
            onClick={() => navigateTo('landing')}
            title="Return to StudyStack Home"
          >
            ← Home
          </button>
        </div>

        {records.length > 0 && selectedSemester && (
          <div className="header-center-tabs" role="tablist" aria-label="Workspace view">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'list'}
              className={`view-tab-btn ${activeTab === 'list' ? 'active' : ''}`}
              onClick={() => setActiveTab('list')}
            >
              <Icons.List />
              <span>List</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'grid'}
              className={`view-tab-btn ${activeTab === 'grid' ? 'active' : ''}`}
              onClick={() => setActiveTab('grid')}
            >
              <Icons.Calendar />
              <span>Grid</span>
            </button>
          </div>
        )}

        <div className="header-actions">
          <button
            type="button"
            className="header-feedback-btn"
            aria-label="Suggest a feature or report a bug"
            title="Suggest a feature or report a bug"
            onClick={() => navigateTo('feedback')}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
            </svg>
            <span className="header-feedback-label">Feedback</span>
          </button>

          {!session && (
            <div className="header-signin-wrap">
              <button
                type="button"
                className="header-signin-btn"
                onClick={() => goToAuth('sync')}
                title="Sign in to save your timetable"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"></path>
                  <polyline points="10 17 15 12 10 7"></polyline>
                  <line x1="15" y1="12" x2="3" y2="12"></line>
                </svg>
                <span>Sign in</span>
              </button>

              {!signInHintDismissed && !menuOpen && (
                <div className="signin-callout" role="note" aria-label="Sign in to save your timetable">
                  <div
                    className="signin-callout-bubble"
                    onClick={() => goToAuth('sync')}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') goToAuth('sync'); }}
                  >
                    <span>Sign in to save your timetable</span>
                    <button
                      type="button"
                      className="signin-callout-close"
                      aria-label="Dismiss sign in tip"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSignInHintDismissed(true);
                        try {
                          window.sessionStorage.setItem('studystack_signin_hint_dismissed', '1');
                        } catch {
                          // ignore storage errors
                        }
                      }}
                    >
                      ×
                    </button>
                  </div>
                  <svg
                    className="signin-callout-arrow"
                    viewBox="0 0 50 42"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M2 31 C12 36, 26 35, 29 24 C31 17, 25 13, 21 18 C17 23, 24 28, 35 23 C43 19, 48 12, 49 3"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M42 10 L49 2 L54 11"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              )}
            </div>
          )}

          <div className="user-menu-wrap" ref={menuRef}>
            <button
              type="button"
              className="user-menu-trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Open menu"
              onClick={() => setMenuOpen((o) => !o)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
              <span className="user-menu-label-desktop">
                {session?.studentNumber ? `u${session.studentNumber}` : (session?.email || 'Menu')}
              </span>
              <span className="user-menu-label-mobile">Menu</span>
              <span className="user-menu-chevron" aria-hidden="true">
                <Icons.ChevronDown />
              </span>
            </button>

            {menuOpen && (
              <>
                <div
                  className="user-menu-backdrop"
                  onClick={() => setMenuOpen(false)}
                  aria-hidden="true"
                />
                <div className="user-menu-panel" role="menu" aria-label="Account and timetable options">
                  {session ? (
                    <div className="menu-section">
                      <span className="menu-account-email">{session.email}</span>
                      {records.length > 0 && selectedSemester && (
                        <span className="menu-account-sub">
                          {selectedSemester === 'S1' ? 'Semester 1' : 'Semester 2'} · {events.length} session{events.length === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="menu-section">
                      <span className="menu-label">Saved on this device</span>
                      <span className="menu-account-sub">
                        Sign in with your UP email to sync across devices or use Friends.
                      </span>
                    </div>
                  )}

                  {records.length > 0 && selectedSemester && (
                    <div className="menu-section menu-section-mobile-only">
                      <span className="menu-label">View</span>
                      <div className="menu-view-grid" role="group" aria-label="Workspace view">
                        <button
                          type="button"
                          className={`menu-seg-btn ${activeTab === 'list' ? 'active' : ''}`}
                          onClick={() => { setActiveTab('list'); setMenuOpen(false); }}
                        >
                          <Icons.List />
                          <span>List</span>
                        </button>
                        <button
                          type="button"
                          className={`menu-seg-btn ${activeTab === 'grid' ? 'active' : ''}`}
                          onClick={() => { setActiveTab('grid'); setMenuOpen(false); }}
                        >
                          <Icons.Calendar />
                          <span>Grid</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="menu-section">
                    <span className="menu-label">Actions</span>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item-btn menu-item-primary"
                      onClick={openFriendsOrAuth}
                    >
                      <span className="menu-item-left">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                          <circle cx="9" cy="7" r="4"></circle>
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                          <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                        </svg>
                        <span>Friends</span>
                      </span>
                      <span className="menu-item-meta">
                        {!session ? 'Sign in' : share.friends.length > 0 ? share.friends.length : 'Free time'}
                      </span>
                    </button>

                    {records.length > 0 && selectedSemester && (
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item-btn"
                        onClick={() => { setMenuOpen(false); setGroupsModalOpen(true); }}
                      >
                        <span className="menu-item-left">
                          <Icons.Lock />
                          <span>My groups &amp; sign-up list</span>
                        </span>
                        <span className="menu-item-meta">
                          {activeLockCount > 0 ? `${activeLockCount} stuck` : 'Open'}
                        </span>
                      </button>
                    )}

                    {records.length > 0 && selectedSemester && (
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item-btn"
                        disabled={isExporting}
                        onClick={() => { setMenuOpen(false); downloadPdf(); }}
                      >
                        <span className="menu-item-left">
                          <Icons.Download />
                          <span>{isExporting ? 'Exporting PDF…' : 'Export PDF'}</span>
                        </span>
                        <span className="menu-item-meta">A4</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item-btn"
                      onClick={() => {
                        setUploadError('');
                        setMenuOpen(false);
                        fileInputRef.current?.click();
                      }}
                    >
                      <span className="menu-item-left">
                        <Icons.Upload />
                        <span>{selectedFileName ? 'Replace PDF' : 'Upload PDF'}</span>
                      </span>
                      <span className="menu-item-meta">
                        {selectedFileName ? 'PDF' : 'UP_MOD_XLS'}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item-btn"
                      onClick={() => {
                        setMenuOpen(false);
                        setGuideOpen(true);
                      }}
                    >
                      <span className="menu-item-left">
                        <Icons.HelpCircle />
                        <span>How to get PDF</span>
                      </span>
                      <span className="menu-item-meta">Guide</span>
                    </button>
                  </div>

                  {records.length > 0 && selectedSemester && (
                    <div className="menu-section">
                      <span className="menu-label">Semester</span>
                      <div className="menu-sem-grid" role="group" aria-label="Semester">
                        <button
                          type="button"
                          className={`menu-seg-btn ${selectedSemester === 'S1' ? 'active' : ''}`}
                          onClick={() => handleSwitchSemester('S1')}
                        >
                          S1
                        </button>
                        <button
                          type="button"
                          className={`menu-seg-btn ${selectedSemester === 'S2' ? 'active' : ''}`}
                          onClick={() => handleSwitchSemester('S2')}
                        >
                          S2
                        </button>
                      </div>

                      <div className="menu-pref-mobile-only">
                        <span className="menu-label" style={{ marginTop: 4 }}>Schedule style</span>
                        <div className="menu-pref-grid" role="group" aria-label="Schedule style">
                          <button
                            type="button"
                            className={`menu-seg-btn ${activeStylePref === 'morning' ? 'active' : ''}`}
                            onClick={() => handleTogglePreference('morning')}
                          >
                            <Icons.Sun />
                            <span>Morning</span>
                          </button>
                          <button
                            type="button"
                            className={`menu-seg-btn ${activeStylePref === 'afternoon' ? 'active' : ''}`}
                            onClick={() => handleTogglePreference('afternoon')}
                          >
                            <Icons.Sunset />
                            <span>Afternoon</span>
                          </button>
                          <button
                            type="button"
                            className={`menu-seg-btn ${activeStylePref === 'free_day' ? 'active' : ''}`}
                            onClick={() => handleTogglePreference('free_day')}
                          >
                            <Icons.Coffee />
                            <span>Free day</span>
                          </button>
                          <button
                            type="button"
                            className={`menu-seg-btn ${activeStylePref === 'early_friday' ? 'active' : ''}`}
                            onClick={() => handleTogglePreference('early_friday')}
                          >
                            <Icons.Zap />
                            <span>Early Fri</span>
                          </button>
                          {(hasUnavoidableClashes || totalClashes > 0) && (
                            <button
                              type="button"
                              className={`menu-seg-btn is-clashless ${isClashlessActive ? 'active' : ''}`}
                              onClick={handleUseLeastClashes}
                            >
                              <Icons.Check />
                              <span>
                                {hasUnavoidableClashes
                                  ? `Clashless (min ${generatorResult?.minClashCount ?? 0})`
                                  : 'Clashless'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="menu-section">
                    {isOwner && (
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item-btn"
                        onClick={() => { setMenuOpen(false); navigateTo('admin'); }}
                      >
                        <span className="menu-item-left">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="18" y1="20" x2="18" y2="10"></line>
                            <line x1="12" y1="20" x2="12" y2="4"></line>
                            <line x1="6" y1="20" x2="6" y2="14"></line>
                          </svg>
                          <span>Analytics dashboard</span>
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item-btn"
                      onClick={() => { setMenuOpen(false); navigateTo('feedback'); }}
                    >
                      <span className="menu-item-left">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                        </svg>
                        <span>Feedback &amp; bugs</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item-btn"
                      onClick={() => { setMenuOpen(false); navigateTo('landing'); }}
                    >
                      <span className="menu-item-left">
                        <Icons.ChevronLeft />
                        <span>Back to home</span>
                      </span>
                    </button>
                    {session ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item-btn menu-item-danger"
                        onClick={() => { setMenuOpen(false); handleSignOut(); }}
                      >
                        <span className="menu-item-left">
                          <span>Sign out</span>
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item-btn menu-item-primary"
                        onClick={() => goToAuth('sync')}
                      >
                        <span className="menu-item-left">
                          <span>Sign in to sync</span>
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className={`workspace-grid${records.length > 0 && selectedSemester ? ' has-timetable' : ''}`}>
          {/* Left Control Rail */}
          <aside className="sidebar-rail">
            <div className="sidebar-section">
              <div className="sidebar-heading">
                <span>Source document</span>
                {selectedFileName && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setUploadError('');
                      fileInputRef.current?.click();
                    }}
                  >
                    Replace PDF
                  </button>
                )}
              </div>

              {selectedFileName ? (
                <>
                  <div className="sidebar-file-compact">
                    <div className="sidebar-file-info">
                      <div className="file-status-name">{selectedFileName}</div>
                      <div className="file-status-count">
                        <Icons.FileText />
                        <span>{records.length} schedule entries</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="guide-pill-btn"
                    onClick={() => setGuideOpen(true)}
                  >
                    <Icons.HelpCircle />
                    <span>How to get your UP_MOD_XLS PDF</span>
                  </button>
                </>
              ) : (
                <>
                  <div
                    className={`dropzone${dragZone === 'sidebar' ? ' is-drag-active' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-label="Upload UP module PDF — click or drop file here"
                    {...sidebarDropHandlers}
                    onClick={() => {
                      setUploadError('');
                      fileInputRef.current?.click();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setUploadError('');
                        fileInputRef.current?.click();
                      }
                    }}
                  >
                    <Icons.Upload />
                    <div className="dropzone-label">
                      {uploadState === 'processing'
                        ? 'Extracting schedule entries…'
                        : dragZone === 'sidebar'
                          ? 'Drop PDF to upload'
                          : 'Upload UP module PDF'}
                    </div>
                    <div className="dropzone-hint">UP_MOD_XLS*.pdf</div>
                  </div>
                  <button type="button" className="guide-pill-btn" onClick={() => setGuideOpen(true)}>
                    <Icons.HelpCircle />
                    <span>How to get your UP_MOD_XLS PDF</span>
                  </button>
                </>
              )}

              {uploadError && (
                <div className="alert-error">
                  <Icons.AlertCircle />
                  <div>
                    <div>{uploadError}</div>
                    <button type="button" className="error-guide-btn" onClick={() => setGuideOpen(true)}>
                      <Icons.HelpCircle />
                      <span>Open PDF download guide</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {records.length > 0 && selectedSemester && (
              <>
                <div className="sidebar-section sidebar-pref-section">
                  <div className="sidebar-heading">
                    <span>Schedule style</span>
                  </div>
                  <div className="sidebar-pref-grid" role="group" aria-label="Schedule style">
                    <button
                      type="button"
                      className={`sidebar-pref-btn ${activeStylePref === 'morning' ? 'active' : ''}`}
                      aria-pressed={activeStylePref === 'morning'}
                      onClick={() => handleTogglePreference('morning')}
                    >
                      <Icons.Sun />
                      <span>Morning</span>
                    </button>
                    <button
                      type="button"
                      className={`sidebar-pref-btn ${activeStylePref === 'afternoon' ? 'active' : ''}`}
                      aria-pressed={activeStylePref === 'afternoon'}
                      onClick={() => handleTogglePreference('afternoon')}
                    >
                      <Icons.Sunset />
                      <span>Afternoon</span>
                    </button>
                    <button
                      type="button"
                      className={`sidebar-pref-btn ${activeStylePref === 'free_day' ? 'active' : ''}`}
                      aria-pressed={activeStylePref === 'free_day'}
                      onClick={() => handleTogglePreference('free_day')}
                    >
                      <Icons.Coffee />
                      <span>Free day</span>
                    </button>
                    <button
                      type="button"
                      className={`sidebar-pref-btn ${activeStylePref === 'early_friday' ? 'active' : ''}`}
                      aria-pressed={activeStylePref === 'early_friday'}
                      onClick={() => handleTogglePreference('early_friday')}
                    >
                      <Icons.Zap />
                      <span>Early Fri</span>
                    </button>
                    {(hasUnavoidableClashes || totalClashes > 0) && (
                      <button
                        type="button"
                        className={`sidebar-pref-btn is-clashless ${isClashlessActive ? 'active' : ''}`}
                        aria-pressed={isClashlessActive}
                        onClick={handleUseLeastClashes}
                      >
                        <span className="clashless-btn-left">
                          <Icons.Check />
                          <span>Clashless</span>
                        </span>
                        <span className="clashless-btn-meta">
                          {hasUnavoidableClashes
                            ? `min ${generatorResult?.minClashCount ?? 0} ${(generatorResult?.minClashCount ?? 0) === 1 ? 'clash' : 'clashes'}`
                            : 'fewest clashes'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="sidebar-section">
                  <div className={`schedule-status-banner ${totalClashes > 0 ? 'has-clash-banner' : ''}`}>
                    <div className={`schedule-status-title ${totalClashes > 0 ? 'has-clash-title' : ''}`}>
                      {totalClashes > 0 ? <Icons.AlertCircle /> : <Icons.Check />}
                      <span>
                        {totalClashes > 0
                          ? generatorResult?.hasClashes
                            ? isClashlessActive
                              ? `Clashless active · ${totalClashes} clash${totalClashes === 1 ? '' : 'es'}`
                              : `${PREF_LABELS[generatorResult.requestedPreference] || schedulePreference} override · ${totalClashes} clash${totalClashes === 1 ? '' : 'es'}`
                            : `${totalClashes} Clashing Slot${totalClashes === 1 ? '' : 's'}`
                          : schedulePreference === 'free_day'
                            ? 'Free Day Optimization'
                            : schedulePreference === 'early_friday'
                              ? 'Early Friday Optimization'
                              : schedulePreference === 'afternoon'
                                ? 'Afternoon Schedule'
                                : 'Morning Schedule'}
                      </span>
                    </div>
                    <div className="schedule-status-meta">
                      {totalClashes > 0 ? (
                        <span>
                          {generatorResult?.hasClashes
                            ? isClashlessActive
                              ? `Fewest clashes possible (${events.length} sessions)`
                              : `Clashless has ${generatorResult.minClashCount} min (${events.length} sessions)`
                            : `Click Clashless or pick a style (${events.length} sessions)`}
                        </span>
                      ) : !curSolution ? (
                        <strong>{events.length} session{events.length === 1 ? '' : 's'} scheduled · {selectedSemester === 'S1' ? 'Semester 1' : 'Semester 2'}</strong>
                      ) : schedulePreference === 'free_day' ? (
                        <strong>{curSolution.freeDayPrompt || curSolution.summaryPrompt} ({events.length} sessions)</strong>
                      ) : schedulePreference === 'morning' ? (
                        <strong>{curSolution.morningPrompt || (curSolution.latestEndTimeFormatted ? `Latest class ends at ${curSolution.latestEndTimeFormatted}` : curSolution.summaryPrompt)} ({events.length} sessions)</strong>
                      ) : schedulePreference === 'afternoon' ? (
                        <strong>{curSolution.afternoonPrompt || (curSolution.earliestStartTimeFormatted ? `Earliest class starts at ${curSolution.earliestStartTimeFormatted}` : curSolution.summaryPrompt)} ({events.length} sessions)</strong>
                      ) : schedulePreference === 'early_friday' ? (
                        <strong>{curSolution.earlyFridayPrompt || (curSolution.fridayEndFormatted ? `Done by ${curSolution.fridayEndFormatted} on Friday` : curSolution.summaryPrompt)} ({events.length} sessions)</strong>
                      ) : (
                        <span>{events.length} sessions · Avg start {curSolution.avgStartTimeFormatted || '08:30'}</span>
                      )}
                    </div>
                  </div>

                  {/* Solution Carousel Selector */}
                  {generatorResult?.allSolutions && generatorResult.allSolutions.length > 1 && (
                    <div className="solution-navigator">
                      <button
                        className="btn btn-sm"
                        disabled={solutionIndex === 0}
                        onClick={() => handleSelectSolution(solutionIndex - 1)}
                        title="Previous clash-free option"
                      >
                        <Icons.ChevronLeft />
                      </button>
                      <span className="solution-nav-info">
                        Option {solutionIndex + 1} of {generatorResult.allSolutions.length}
                      </span>
                      <button
                        className="btn btn-sm"
                        disabled={solutionIndex >= generatorResult.allSolutions.length - 1}
                        onClick={() => handleSelectSolution(solutionIndex + 1)}
                        title="Next clash-free option"
                      >
                        <Icons.ChevronRight />
                      </button>
                    </div>
                  )}
                </div>

                <div className="sidebar-section">
                  <div className="sidebar-heading">
                    <span>Groups &amp; sign-up</span>
                    {activeLockCount > 0 && (
                      <span className="lock-count-badge">{activeLockCount} stuck</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="signup-cta-btn"
                    onClick={() => setGroupsModalOpen(true)}
                  >
                    <span className="signup-cta-left">
                      <span className="signup-cta-icon">
                        <Icons.Lock />
                      </span>
                      <span>
                        <span className="signup-cta-title" style={{ display: 'block' }}>
                          My groups &amp; sign-up list
                        </span>
                        <span className="signup-cta-sub" style={{ display: 'block' }}>
                          See what to pick, or tell us if you can&apos;t change a group
                        </span>
                      </span>
                    </span>
                    <Icons.ChevronRight />
                  </button>
                </div>

                <div className="sidebar-section sidebar-section-modules">
                  <div className="sidebar-heading">
                    <span>Enrolled modules ({enrolledModules.length})</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setSetupSemester(selectedSemester || setupSemester);
                        setSetupEnrolledModules([...enrolledModules]);
                        setSetupMixableModules([...mixableModules]);
                        setSetupPreference(schedulePreference);
                        setSelectedSemester(null); // Re-open configuration
                      }}
                      title="Add or remove enrolled modules"
                    >
                      Edit modules
                    </button>
                  </div>

                  <div className="enrolled-module-list">
                    {moduleActivityGroups.map((item) => (
                      <div
                        key={item.module}
                        className={`enrolled-module-card ${selectedModuleFilter === item.module ? 'focused' : ''}`}
                      >
                        <div className="enrolled-module-row">
                          <div
                            style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', flex: 1 }}
                            onClick={() => setSelectedModuleFilter(selectedModuleFilter === item.module ? 'ALL' : item.module)}
                            title="Click to focus on this module in the grid"
                          >
                            <span
                              className="module-swatch"
                              style={{ background: item.theme.border }}
                            />
                            <strong className="font-mono" style={{ fontSize: 12 }}>
                              {item.module}
                            </strong>
                          </div>

                          {item.hasMultipleLecturePeriods && (
                            <button
                              type="button"
                              className={`mix-toggle-pill ${item.isMixed ? 'active' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleMixableModule(item.module);
                              }}
                              title={item.isMixed ? 'Lecture groups are mixed across periods. Click to lock to single group.' : 'Click to allow mixing lecture groups across periods'}
                            >
                              <Icons.Shuffle />
                              <span>{item.isMixed ? 'Mixed' : 'Mix'}</span>
                            </button>
                          )}

                          <button
                            className="btn btn-sm"
                            style={{ padding: '2px 5px', fontSize: 10, lineHeight: 1 }}
                            onClick={() => handleToggleModule(item.module)}
                            title="Remove this module from timetable"
                          >
                            <Icons.Close />
                          </button>
                        </div>

                        {/* Interactive Group Selectors per Activity / Period */}
                        <div className="activity-selectors-grid">
                          {Object.entries(item.activities).map(([key, actInfo]) => {
                            const chosen = selectedGroups[actInfo.unitKey] || actInfo.groups[0];
                            const baseKey = `${item.module}_${key.startsWith('L') ? 'L' : key}`;
                            const isUnitLocked = Boolean(lockedGroups[actInfo.unitKey] || lockedGroups[baseKey]);
                            return (
                              <div key={key} className="activity-row">
                                <span className="activity-label">
                                  {actInfo.label}:
                                  {isUnitLocked && (
                                    <span className="activity-lock-badge" title="Forced group locked">
                                      Locked
                                    </span>
                                  )}
                                </span>
                                <select
                                  className="group-select"
                                  value={chosen}
                                  onChange={(e) => handleManualGroupChange(actInfo.unitKey, e.target.value)}
                                >
                                  {actInfo.groups.map(g => (
                                    <option key={g} value={g}>{g}</option>
                                  ))}
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </aside>

          {/* Main Canvas — starts straight with your classes, no heavy toolbar */}
          <main className="main-canvas">
            {records.length > 0 && selectedSemester && (
              <div className="mobile-doc-bar">
                <div className="mobile-doc-info" title={selectedFileName || 'Uploaded PDF'}>
                  <Icons.FileText />
                  <span>{selectedFileName || 'UP timetable PDF'}</span>
                </div>
                <div className="mobile-doc-actions">
                  <button
                    type="button"
                    className="btn btn-sm guide-compact-btn"
                    title="How to get your UP_MOD_XLS PDF"
                    onClick={() => setGuideOpen(true)}
                  >
                    <Icons.HelpCircle />
                    <span>PDF guide</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setUploadError('');
                      fileInputRef.current?.click();
                    }}
                  >
                    <Icons.Upload />
                    <span>Replace PDF</span>
                  </button>
                </div>
              </div>
            )}

            {records.length > 0 && selectedSemester && uploadError && (
              <div className="alert-error mobile-upload-alert" role="alert">
                <Icons.AlertCircle />
                <div>
                  <div>{uploadError}</div>
                  <button type="button" className="error-guide-btn" onClick={() => setGuideOpen(true)}>
                    <Icons.HelpCircle />
                    <span>Open PDF download guide</span>
                  </button>
                </div>
              </div>
            )}

            {records.length > 0 && selectedSemester && selectedModuleFilter !== 'ALL' && activeTab === 'grid' && (
              <div className="focus-notice-bar">
                <span>Filtered to <strong>{selectedModuleFilter}</strong></span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setSelectedModuleFilter('ALL')}
                >
                  Show all modules
                </button>
              </div>
            )}

            {records.length > 0 && selectedSemester && generatorResult?.hasClashes && (
              <div className="clash-warning-box" role="status">
                <div className="clash-bar-row">
                  <div className="clash-bar-summary">
                    <Icons.AlertCircle />
                    <span>
                      {generatorResult.clashOverride ? (
                        <>
                          <strong>{PREF_LABELS[generatorResult.requestedPreference] || generatorResult.requestedPreference} override active</strong>
                          {' · '}
                          {generatorResult.clashCount} {generatorResult.clashCount === 1 ? 'clash' : 'clashes'}
                          {generatorResult.clashCount > generatorResult.minClashCount
                            ? ` (Clashless has ${generatorResult.minClashCount})`
                            : ' (lowest possible)'}
                        </>
                      ) : (
                        <>
                          <strong>Clashless active</strong>
                          {' · '}
                          {generatorResult.clashCount} {generatorResult.clashCount === 1 ? 'clash' : 'clashes'} (fewest possible)
                        </>
                      )}
                    </span>
                  </div>
                  <div className="clash-bar-actions">
                    {generatorResult.clashOverride && (
                      <button
                        type="button"
                        className="clash-override-btn primary"
                        onClick={handleUseLeastClashes}
                      >
                        Switch to Clashless
                      </button>
                    )}
                    {generatorResult.uniqueClashMessages?.length > 0 && (
                      <button
                        type="button"
                        className="clash-override-btn"
                        aria-expanded={clashDetailsOpen}
                        onClick={() => setClashDetailsOpen((open) => !open)}
                      >
                        {clashDetailsOpen ? 'Hide details' : 'Show details'}
                      </button>
                    )}
                  </div>
                </div>
                {clashDetailsOpen && generatorResult.uniqueClashMessages?.length > 0 && (
                  <div className="clash-details-list">
                    {generatorResult.uniqueClashMessages.map((msg, i) => (
                      <div key={i} className="clash-item-bullet">• {msg}</div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="timetable-container">
              {records.length > 0 ? (
                selectedSemester ? (
                  activeTab === 'list' ? (
                    <Suspense fallback={<PageFallback />}>
                      <ClassListView
                        allEvents={baseEvents}
                        events={events}
                        clashingEventIds={clashingEventIds}
                        selectedModuleFilter={selectedModuleFilter}
                        onSelectModuleFilter={setSelectedModuleFilter}
                        onInspectEvent={setSelectedEvent}
                        selectedSemester={selectedSemester}
                      />
                    </Suspense>
                  ) : (
                  <div className="timetable-board">
                    <div className="timetable-grid">
                      <div className="grid-header-cell" style={{ background: '#f8fafc' }}>
                        Time
                      </div>
                      {DAYS.map((day) => (
                        <div className="grid-header-cell" key={day}>
                          {day}
                        </div>
                      ))}

                      {PERIODS.map((period, rowIndex) => (
                        <React.Fragment key={period}>
                          <div className="time-col-cell">{period}</div>
                          {DAYS.map((day, colIndex) => {
                            const slotEvents = schedule[rowIndex][colIndex] || [];
                            const hasClash = slotEvents.some((e) => clashingEventIds.has(e.id));
                            return (
                              <div
                                className={`slot-cell ${hasClash ? 'has-clash' : ''}`}
                                key={`${period}-${day}`}
                              >
                                {hasClash && (
                                  <div className="clash-indicator-badge">
                                    <span className="clash-dot" />
                                    <span>Clash</span>
                                  </div>
                                )}
                                {slotEvents.map((event) => {
                                  const isClashing = clashingEventIds.has(event.id);
                                  return (
                                  <div
                                    key={event.id}
                                    role="button"
                                    tabIndex={0}
                                    className={`class-block ${isClashing ? 'class-block-clashing' : ''}`}
                                    style={{
                                      background: event.theme.bg,
                                      borderColor: event.theme.border,
                                    }}
                                    onClick={() => setSelectedEvent(event)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setSelectedEvent(event);
                                      }
                                    }}
                                  >
                                    <div className="class-block-header">
                                      <span
                                        className="class-module-title"
                                        style={{ color: event.theme.text }}
                                      >
                                        {event.title}
                                      </span>
                                      <span className="class-act-badge">
                                        {event.activityCode || 'L'}
                                      </span>
                                    </div>
                                    <div className="class-block-body">
                                      <div className="class-venue">{event.room}</div>
                                      <div className="class-group">
                                        {event.group} · {event.semester}
                                      </div>
                                    </div>
                                  </div>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                  )
                ) : (
                  /* Module Selection & Configuration Screen */
                  <div
                    className={`setup-workflow-card${dragZone === 'setup' ? ' is-drag-active' : ''}`}
                    {...setupDropHandlers}
                  >
                    {dragZone === 'setup' && (
                      <div className="setup-drop-overlay" aria-hidden="true">
                        <Icons.Upload />
                        <span>Drop your UP_MOD_XLS*.pdf to replace</span>
                      </div>
                    )}
                    <div className="setup-workflow-header">
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
                        <img src="/studystack-mark.png" alt="StudyStack" width="36" height="36" style={{ objectFit: 'contain' }} />
                      </div>
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--accent-blue)' }}>
                        Auto Timetable Generator
                      </div>
                      <h2 className="setup-workflow-title">Select Modules & Preferences</h2>
                      <p className="setup-workflow-desc">
                        {records.length} schedule entries extracted. Customize your enrolled modules, group mixing flexibility, and optimization goal.
                      </p>
                      <div className="setup-drop-hint">
                        Drag &amp; drop a new <code>UP_MOD_XLS*.pdf</code> anywhere on this card to replace it.
                      </div>
                    </div>

                    <div className="setup-steps-grid setup-steps-grid-3">
                      {/* Step 1: Semester & Module Checkboxes */}
                      <div className="setup-step-card">
                        <div className="setup-step-number">Step 1</div>
                        <div className="setup-step-label">Semester & Modules</div>

                        <div className="setup-options-group">
                          <button
                            type="button"
                            className={`setup-option-btn ${setupSemester === 'S1' ? 'active' : ''}`}
                            onClick={() => {
                              setSetupSemester('S1');
                              const m = records.filter(r => isMatchingSemester(r.semester, 'S1'));
                              const mods = Array.from(new Set(m.map(r => r.module))).sort();
                              setSetupEnrolledModules(mods);
                              setSetupMixableModules([]);
                              setLockedGroups({});
                            }}
                          >
                            <strong style={{ fontSize: 12 }}>Semester 1</strong>
                            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                              {semesterStats.s1} entries
                            </span>
                          </button>
                          <button
                            type="button"
                            className={`setup-option-btn ${setupSemester === 'S2' ? 'active' : ''}`}
                            onClick={() => {
                              setSetupSemester('S2');
                              const m = records.filter(r => isMatchingSemester(r.semester, 'S2'));
                              const mods = Array.from(new Set(m.map(r => r.module))).sort();
                              setSetupEnrolledModules(mods);
                              setSetupMixableModules([]);
                              setLockedGroups({});
                            }}
                          >
                            <strong style={{ fontSize: 12 }}>Semester 2</strong>
                            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                              {semesterStats.s2} entries
                            </span>
                          </button>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                            Enrolled ({setupEnrolledModules.length} of {availableModulesForSemester.length}):
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              if (setupEnrolledModules.length === availableModulesForSemester.length) {
                                setSetupEnrolledModules([]);
                              } else {
                                setSetupEnrolledModules(availableModulesForSemester);
                              }
                            }}
                          >
                            {setupEnrolledModules.length === availableModulesForSemester.length ? 'Clear' : 'Select All'}
                          </button>
                        </div>

                        <div className="module-checkbox-grid">
                          {availableModulesForSemester.map(mod => {
                            const isChecked = setupEnrolledModules.includes(mod);
                            return (
                              <label key={mod} className={`module-checkbox-label ${isChecked ? 'selected' : ''}`}>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSetupEnrolledModules(prev => [...prev, mod].sort());
                                    } else {
                                      setSetupEnrolledModules(prev => prev.filter(m => m !== mod));
                                      setSetupMixableModules(prev => prev.filter(m => m !== mod));
                                    }
                                  }}
                                />
                                <span>{mod}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      {/* Step 2: Mix Lecture Groups */}
                      <div className="setup-step-card">
                        <div className="setup-step-number">Step 2</div>
                        <div className="setup-step-label">Mix Lecture Groups</div>
                        <div className="setup-step-subdesc">
                          Allow selecting different groups per lecture period (e.g. L1 from G01, L2 from G03) to eliminate clashes & free up days.
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                            Mixable ({setupMixableModules.filter(m => setupEnrolledModules.includes(m)).length} of {setupEnrolledModules.length}):
                          </span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setSetupMixableModules(setupEnrolledModules)}
                            >
                              All
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setSetupMixableModules([])}
                            >
                              None
                            </button>
                          </div>
                        </div>

                        <div className="module-checkbox-grid">
                          {setupEnrolledModules.map(mod => {
                            const isChecked = setupMixableModules.includes(mod);
                            return (
                              <label key={mod} className={`module-checkbox-label ${isChecked ? 'selected' : ''}`}>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSetupMixableModules(prev => [...prev, mod].sort());
                                    } else {
                                      setSetupMixableModules(prev => prev.filter(m => m !== mod));
                                    }
                                  }}
                                />
                                <span>{mod}</span>
                              </label>
                            );
                          })}
                          {setupEnrolledModules.length === 0 && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '12px 0', textAlign: 'center' }}>
                              Select enrolled modules in Step 1 first
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Step 3: Preference */}
                      <div className="setup-step-card">
                        <div className="setup-step-number">Step 3</div>
                        <div className="setup-step-label">Optimization Goal</div>
                        <div className="setup-options-grid-2">
                          <button
                            type="button"
                            className={`setup-option-btn ${setupPreference === 'morning' ? 'active' : ''}`}
                            onClick={() => setSetupPreference('morning')}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <Icons.Sun />
                              <strong style={{ fontSize: 12 }}>Morning</strong>
                            </div>
                            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                              Earlier classes first
                            </span>
                          </button>

                          <button
                            type="button"
                            className={`setup-option-btn ${setupPreference === 'afternoon' ? 'active' : ''}`}
                            onClick={() => setSetupPreference('afternoon')}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <Icons.Sunset />
                              <strong style={{ fontSize: 12 }}>Afternoon</strong>
                            </div>
                            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                              Later classes first
                            </span>
                          </button>

                          <button
                            type="button"
                            className={`setup-option-btn ${setupPreference === 'free_day' ? 'active' : ''}`}
                            onClick={() => setSetupPreference('free_day')}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <Icons.Coffee />
                              <strong style={{ fontSize: 12 }}>Free day</strong>
                            </div>
                            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                              Maximize free days & light days
                            </span>
                          </button>

                          <button
                            type="button"
                            className={`setup-option-btn ${setupPreference === 'early_friday' ? 'active' : ''}`}
                            onClick={() => setSetupPreference('early_friday')}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <Icons.Zap />
                              <strong style={{ fontSize: 12 }}>Early Friday</strong>
                            </div>
                            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                              Finishes Friday early
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="setup-actions-row">
                      <button
                        type="button"
                        className="btn setup-stuck-btn"
                        style={{ padding: '10px 18px', fontSize: 13, fontWeight: 600 }}
                        disabled={setupEnrolledModules.length === 0}
                        onClick={() => setGroupsModalOpen(true)}
                      >
                        <Icons.Lock />
                        <span>I can&apos;t choose groups for all my modules</span>
                        {activeLockCount > 0 && (
                          <span className="lock-count-badge">{activeLockCount} set</span>
                        )}
                      </button>

                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '10px 24px', fontSize: 13, fontWeight: 600 }}
                        disabled={setupEnrolledModules.length === 0}
                        onClick={handleApplySetup}
                      >
                        <Icons.Sparkles />
                        <span>Generate conflict-free timetable ({setupEnrolledModules.length} modules)</span>
                      </button>
                    </div>
                    <div className="setup-actions-hint">
                      Already put into a group on the portal? Tap the yellow button to pick it so your timetable builds around it.
                    </div>
                  </div>
                )
              ) : (
                <div className="timetable-board welcome-upload-card">
                  <img
                    src="/studystack-logo-cropped.png"
                    alt="StudyStack Logo"
                    style={{ height: 72, width: 'auto', objectFit: 'contain', marginBottom: 16 }}
                  />
                  <div style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 700, color: 'var(--action-primary)', marginBottom: 8, letterSpacing: '-0.025em' }}>
                    Welcome to StudyStack
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', maxWidth: 440, margin: '0 auto 22px', lineHeight: 1.6 }}>
                    Upload your official University of Pretoria module timetable PDF (<code style={{ fontFamily: 'var(--font-mono)', background: 'var(--bg-subtle)', padding: '2px 6px', borderRadius: 5, fontSize: 12.5 }}>UP_MOD_XLS*.pdf</code>) to automatically resolve clashes and generate your schedule.
                  </div>

                  <div
                    className={`welcome-dropzone${dragZone === 'welcome' ? ' is-drag-active' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-label="Drag and drop UP module PDF here, or press to open file explorer"
                    {...welcomeDropHandlers}
                    onClick={() => { setUploadError(''); fileInputRef.current?.click(); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setUploadError('');
                        fileInputRef.current?.click();
                      }
                    }}
                  >
                    <div className="welcome-dropzone-icon" aria-hidden="true">
                      <Icons.Upload />
                    </div>
                    <div className="welcome-dropzone-prompt">
                      {uploadState === 'processing'
                        ? 'Extracting schedule entries…'
                        : dragZone === 'welcome'
                          ? 'Drop your PDF here'
                          : 'Drag & drop your UP_MOD_XLS*.pdf here'}
                    </div>
                    <div className="welcome-dropzone-sub">
                      Processed locally in your browser — never uploaded
                    </div>
                    <div className="welcome-dropzone-or" aria-hidden="true">or</div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '11px 24px', fontSize: 14, fontWeight: 600 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setUploadError('');
                        fileInputRef.current?.click();
                      }}
                    >
                      <Icons.Upload />
                      <span>Select UP module PDF</span>
                    </button>
                  </div>

                  <div className="welcome-actions-row">
                    <button
                      type="button"
                      className="guide-pill-btn inline"
                      onClick={() => setGuideOpen(true)}
                    >
                      <Icons.HelpCircle />
                      <span>How to get your PDF</span>
                    </button>
                  </div>
                  {uploadError && (
                    <div className="alert-error" style={{ marginTop: 16, maxWidth: 420, textAlign: 'left' }}>
                      <Icons.AlertCircle />
                      <div>
                        <div>{uploadError}</div>
                        <button type="button" className="error-guide-btn" onClick={() => setGuideOpen(true)}>
                          <Icons.HelpCircle />
                          <span>Open PDF download guide</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </main>
        </div>

      <EventInspector event={selectedEvent} onClose={() => setSelectedEvent(null)} />
      {share.open && (
        <Suspense fallback={null}>
          <FriendsModal share={share} />
        </Suspense>
      )}
      {guideOpen && (
        <Suspense fallback={null}>
          <PortalGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
        </Suspense>
      )}
      {groupsModalOpen && (
        <Suspense fallback={null}>
          <GroupsSignUpModal
            open={groupsModalOpen}
            onClose={() => setGroupsModalOpen(false)}
            mode={modalMode}
            semester={modalSemester}
            units={activeModalUnits}
            selectedGroups={selectedGroups}
            lockedGroups={lockedGroups}
            moduleThemesMap={moduleThemesMap}
            onApply={handleApplyGroupsModal}
          />
        </Suspense>
      )}
      <GeneratingOverlay
        show={Boolean(busyLabel)}
        label={busyLabel}
        notice={clashNotice ? { ...clashNotice, onDismiss: dismissClashNotice } : null}
      />
    </div>
  );
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    trackError('runtime', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f6f8fb', padding: 24, fontFamily: "var(--ss-font-body, 'Plus Jakarta Sans', sans-serif)" }}>
          <div style={{ maxWidth: 420, width: '100%', background: '#ffffff', border: '1px solid #e2e7ef', borderRadius: 14, padding: 28, textAlign: 'center' }}>
            <h1 style={{ fontSize: 20, margin: '0 0 8px', color: '#0d1b2e' }}>Something went wrong</h1>
            <p style={{ fontSize: 14, color: '#43536b', margin: '0 0 18px', lineHeight: 1.55 }}>
              The page ran into an unexpected error. Reloading usually clears it right up.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ background: '#0d3460', color: '#ffffff', border: 'none', borderRadius: 9, padding: '10px 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
      <Analytics
        beforeSend={(event) => {
          if (event?.url && event.url.includes('/admin')) return null;
          return event;
        }}
      />
    </AppErrorBoundary>
  </React.StrictMode>
);

