/**
 * Timetable Generation Algorithm for University Timetable Workstation
 * 
 * Implements backtracking search to find optimal conflict-free group assignments
 * with user-selectable preference modes:
 * - "morning": Minimizes average start time across all selected meetings
 * - "afternoon": Maximizes average start time across all selected meetings
 * - "free_day": Maximizes completely free weekdays and minimizes classes on the lightest day
 * - "early_friday": Minimizes Friday end time (finishes Friday as early as possible)
 * 
 * Supports module-level lecture group mixing (e.g. taking L1 from Group 1, L2 from Group 3).
 * Also provides a minimum-clash fallback when zero-clash solutions are impossible.
 */

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

/**
 * Converts "HH:MM" 24-hour string to minutes from midnight
 * @param {string} tStr - e.g. "09:30"
 * @returns {number} minutes from midnight (e.g. 570)
 */
export function timeToMinutes(tStr) {
  if (!tStr) return 0;
  const parts = tStr.trim().split(':').map(Number);
  const h = parts[0] || 0;
  const m = parts[1] || 0;
  return h * 60 + m;
}

/**
 * Formats minutes from midnight to "HH:MM"
 * @param {number} totalMinutes 
 * @returns {string} e.g. "09:30"
 */
export function minutesToTime(totalMinutes) {
  const rounded = Math.round(totalMinutes);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Parses "HH:MM - HH:MM" into start and end minutes
 * @param {string} timeRangeStr 
 * @returns {{ startStr: string, endStr: string, startMinutes: number, endMinutes: number, durationMinutes: number }}
 */
export function parseTimeRange(timeRangeStr) {
  if (!timeRangeStr) {
    return { startStr: '00:00', endStr: '00:00', startMinutes: 0, endMinutes: 0, durationMinutes: 0 };
  }
  const parts = timeRangeStr.split(/\s*[-–]\s*/).map(s => s.trim());
  const startStr = parts[0] || '00:00';
  const endStr = parts[1] || startStr;
  const startMinutes = timeToMinutes(startStr);
  const endMinutes = timeToMinutes(endStr);
  return {
    startStr,
    endStr,
    startMinutes,
    endMinutes,
    durationMinutes: Math.max(0, endMinutes - startMinutes)
  };
}

/**
 * Checks if a record's semester matches the target semester filter
 * @param {string} itemSemester 
 * @param {string} targetSemester - 'S1', 'S2', or 'ALL'
 * @returns {boolean}
 */
export function isMatchingSemester(itemSemester, targetSemester) {
  if (!targetSemester || targetSemester === 'ALL') return true;
  const s = (itemSemester || '').toUpperCase().trim();
  if (targetSemester === 'S1') {
    return s.startsWith('S1') || s.startsWith('Q1') || s.startsWith('Q2') || s.startsWith('Y') || s.startsWith('J') || s === '1';
  }
  if (targetSemester === 'S2') {
    return s.startsWith('S2') || s.startsWith('Q3') || s.startsWith('Q4') || s.startsWith('Y') || s.startsWith('J') || s === '2';
  }
  return s === targetSemester;
}

/**
 * Checks if two weekly meetings intersect in time on the same day
 * @param {{ day: string, startMinutes: number, endMinutes: number }} m1 
 * @param {{ day: string, startMinutes: number, endMinutes: number }} m2 
 * @returns {boolean}
 */
export function doMeetingsOverlap(m1, m2) {
  if (!m1 || !m2) return false;
  if (m1.day !== m2.day) return false;
  // Two intervals [s1, e1) and [s2, e2) overlap if s1 < e2 and s2 < e1
  return m1.startMinutes < m2.endMinutes && m2.startMinutes < m1.endMinutes;
}

/**
 * Calculates overlap duration in minutes between two meetings
 */
export function getOverlapMinutes(m1, m2) {
  if (!m1 || !m2 || m1.day !== m2.day) return 0;
  const start = Math.max(m1.startMinutes, m2.startMinutes);
  const end = Math.min(m1.endMinutes, m2.endMinutes);
  return Math.max(0, end - start);
}

/**
 * Checks if any meeting in candidateOption overlaps with any already-selected meeting
 * @param {{ module: string, activity: string, group: string, meetings: Array }} candidateOption 
 * @param {Array} chosenMeetings 
 * @returns {{ clashes: boolean, m1?: Object, m2?: Object }}
 */
export function checkOptionOverlap(candidateOption, chosenMeetings) {
  for (const m1 of candidateOption.meetings) {
    for (const m2 of chosenMeetings) {
      if (doMeetingsOverlap(m1, m2)) {
        return {
          clashes: true,
          m1: { ...m1, module: candidateOption.module, activity: candidateOption.activity, group: candidateOption.group, period: candidateOption.period },
          m2
        };
      }
    }
  }
  return { clashes: false };
}

/**
 * Builds decision units for backtracking search.
 * 
 * If a module is in mixableModules, its lecture activity ('L') is split per period (L1, L2, L3),
 * allowing the algorithm to independently select the best group for each lecture slot.
 * 
 * @param {Array} records 
 * @param {Array<string>} enrolledModules 
 * @param {string} semester 
 * @param {Array<string>} mixableModules 
 */
export function buildDecisionUnits(records, enrolledModules, semester = 'S2', mixableModules = []) {
  if (!records || records.length === 0 || !enrolledModules || enrolledModules.length === 0) {
    return [];
  }

  const mixSet = new Set(mixableModules || []);

  // Filter records for the target modules and matching semester
  const filtered = records.filter(r => 
    enrolledModules.includes(r.module) && 
    isMatchingSemester(r.semester, semester)
  );

  // Map: module -> activity -> rows
  const modActMap = {};
  for (const r of filtered) {
    const mod = r.module;
    const act = (r.activity || 'L').toUpperCase().trim();
    const grp = (r.group || 'G01').trim();
    const period = (r.period || '').trim() || (act + '1');
    const day = (r.day || '').trim();
    const time = (r.time || '').trim();

    if (!modActMap[mod]) modActMap[mod] = {};
    if (!modActMap[mod][act]) modActMap[mod][act] = [];

    modActMap[mod][act].push({
      ...r,
      period,
      day,
      time,
      group: grp,
      timeInfo: parseTimeRange(time)
    });
  }

  const activityOrder = ['L', 'P', 'T'];
  const decisionUnits = [];

  for (const mod of enrolledModules) {
    if (!modActMap[mod]) continue;

    const presentActs = Object.keys(modActMap[mod]).sort((a, b) => {
      const idxA = activityOrder.indexOf(a);
      const idxB = activityOrder.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

    const isMixable = mixSet.has(mod);

    for (const act of presentActs) {
      const rows = modActMap[mod][act];

      // If lecture mixing is enabled for this module, split by period label (L1, L2, L3)
      if (isMixable && act === 'L') {
        const periodMap = {};
        for (const r of rows) {
          const p = r.period || 'L1';
          if (!periodMap[p]) periodMap[p] = {};
          const grp = r.group;
          const key = `${r.day}|${r.time}`;
          if (!periodMap[p][grp]) periodMap[p][grp] = {};
          if (!periodMap[p][grp][key]) {
            periodMap[p][grp][key] = {
              day: r.day,
              time: r.time,
              startMinutes: r.timeInfo.startMinutes,
              endMinutes: r.timeInfo.endMinutes,
              durationMinutes: r.timeInfo.durationMinutes,
              venues: r.venue ? [r.venue.trim()] : [],
              campus: r.campus || '',
              language: r.language || '',
              semester: r.semester || '',
              period: p
            };
          } else if (r.venue && !periodMap[p][grp][key].venues.includes(r.venue.trim())) {
            periodMap[p][grp][key].venues.push(r.venue.trim());
          }
        }

        const sortedPeriods = Object.keys(periodMap).sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true })
        );
        if (sortedPeriods.length > 1) {
          for (const p of sortedPeriods) {
            const groupOptions = [];
            for (const grp of Object.keys(periodMap[p]).sort()) {
              const meetings = Object.values(periodMap[p][grp]);
              groupOptions.push({
                module: mod,
                activity: act,
                period: p,
                unitKey: `${mod}_${act}_${p}`,
                group: grp,
                meetings
              });
            }
            if (groupOptions.length > 0) {
              decisionUnits.push({
                module: mod,
                activity: act,
                period: p,
                unitKey: `${mod}_${act}_${p}`,
                isMixed: true,
                options: groupOptions
              });
            }
          }
        } else {
          // Single lecture period: treat as standard unit
          const groupMap = {};
          for (const r of rows) {
            const grp = r.group;
            const key = `${r.period}|${r.day}|${r.time}`;
            if (!groupMap[grp]) groupMap[grp] = {};
            if (!groupMap[grp][key]) {
              groupMap[grp][key] = {
                day: r.day,
                time: r.time,
                startMinutes: r.timeInfo.startMinutes,
                endMinutes: r.timeInfo.endMinutes,
                durationMinutes: r.timeInfo.durationMinutes,
                venues: r.venue ? [r.venue.trim()] : [],
                campus: r.campus || '',
                language: r.language || '',
                semester: r.semester || '',
                period: r.period
              };
            } else if (r.venue && !groupMap[grp][key].venues.includes(r.venue.trim())) {
              groupMap[grp][key].venues.push(r.venue.trim());
            }
          }

          const groupOptions = [];
          for (const grp of Object.keys(groupMap).sort()) {
            const meetings = Object.values(groupMap[grp]);
            groupOptions.push({
              module: mod,
              activity: act,
              period: act,
              unitKey: `${mod}_${act}`,
              group: grp,
              meetings
            });
          }

          if (groupOptions.length > 0) {
            decisionUnits.push({
              module: mod,
              activity: act,
              period: act,
              unitKey: `${mod}_${act}`,
              isMixed: false,
              options: groupOptions
            });
          }
        }
      } else {
        // Standard: all meetings for a group stay together
        const groupMap = {};
        for (const r of rows) {
          const grp = r.group;
          const key = `${r.period}|${r.day}|${r.time}`;
          if (!groupMap[grp]) groupMap[grp] = {};
          if (!groupMap[grp][key]) {
            groupMap[grp][key] = {
              day: r.day,
              time: r.time,
              startMinutes: r.timeInfo.startMinutes,
              endMinutes: r.timeInfo.endMinutes,
              durationMinutes: r.timeInfo.durationMinutes,
              venues: r.venue ? [r.venue.trim()] : [],
              campus: r.campus || '',
              language: r.language || '',
              semester: r.semester || '',
              period: r.period
            };
          } else if (r.venue && !groupMap[grp][key].venues.includes(r.venue.trim())) {
            groupMap[grp][key].venues.push(r.venue.trim());
          }
        }

        const groupOptions = [];
        for (const grp of Object.keys(groupMap).sort()) {
          const meetings = Object.values(groupMap[grp]);
          groupOptions.push({
            module: mod,
            activity: act,
            period: act,
            unitKey: `${mod}_${act}`,
            group: grp,
            meetings
          });
        }

        if (groupOptions.length > 0) {
          decisionUnits.push({
            module: mod,
            activity: act,
            period: act,
            unitKey: `${mod}_${act}`,
            isMixed: false,
            options: groupOptions
          });
        }
      }
    }
  }

  return decisionUnits;
}

/**
 * Restricts decision units to user-locked/forced groups when specified.
 * Matches exact unitKey (e.g. "COS 132_L_L1") or activity-level key ("COS 132_L").
 *
 * @param {Array} decisionUnits
 * @param {Record<string, string>} lockedGroups
 */
export function applyLockedGroups(decisionUnits, lockedGroups) {
  if (!lockedGroups || typeof lockedGroups !== 'object' || Object.keys(lockedGroups).length === 0) {
    return decisionUnits;
  }

  return decisionUnits.map((unit) => {
    const forced =
      lockedGroups[unit.unitKey] ||
      lockedGroups[`${unit.module}_${unit.activity}`];
    if (!forced) return unit;

    const matched = unit.options.find((opt) => opt.group === forced);
    if (!matched) return unit;

    return {
      ...unit,
      isLocked: true,
      lockedGroup: forced,
      options: [matched]
    };
  });
}

/**
 * Normalizes user preference string
 * @param {string} pref 
 * @returns {'morning' | 'afternoon' | 'free_day' | 'early_friday'}
 */
export function normalizePreference(pref) {
  const p = (pref || '').toLowerCase().trim();
  // 'fri'/'early' must be checked before 'day': "friday" itself contains
  // the substring "day", so with the checks in the other order an
  // "early_friday" preference string was always misdetected as "free_day"
  // and that mode never actually ran.
  if (p.includes('fri') || p.includes('early')) return 'early_friday';
  if (p.includes('free') || p.includes('day')) return 'free_day';
  if (p.includes('afternoon') || p.includes('late')) return 'afternoon';
  return 'morning';
}

/**
 * Computes full statistical metrics and prompt text for an assignment solution
 */
export function computeSolutionStats(currentMeetings, currentAssignment, normPreference = 'morning') {
  const totalStartMin = currentMeetings.reduce((sum, m) => sum + m.startMinutes, 0);
  const avgStartMin = currentMeetings.length > 0 ? totalStartMin / currentMeetings.length : 0;
  const totalDurationMin = currentMeetings.reduce((sum, m) => sum + (m.durationMinutes || 50), 0);

  const dayStats = {};
  for (const d of WEEKDAYS) {
    dayStats[d] = { count: 0, lectures: 0, practicals: 0, tutorials: 0, durationMinutes: 0 };
  }

  for (const m of currentMeetings) {
    if (dayStats[m.day]) {
      dayStats[m.day].count++;
      if (m.activity === 'L') dayStats[m.day].lectures++;
      else if (m.activity === 'P') dayStats[m.day].practicals++;
      else if (m.activity === 'T') dayStats[m.day].tutorials++;
      dayStats[m.day].durationMinutes += (m.durationMinutes || 50);
    }
  }

  const freeDays = WEEKDAYS.filter(d => dayStats[d].count === 0);
  const freeDaysCount = freeDays.length;

  // Find lightest day
  let lightestDay = 'Friday';
  let minCount = Infinity;
  for (const d of WEEKDAYS) {
    if (dayStats[d].count < minCount) {
      minCount = dayStats[d].count;
      lightestDay = d;
    }
  }

  const lightestDayStat = dayStats[lightestDay];
  const fridayMeetings = currentMeetings.filter(m => m.day === 'Friday');
  const fridayEndMinutes = fridayMeetings.length > 0 
    ? Math.max(...fridayMeetings.map(m => m.endMinutes || (m.startMinutes + (m.durationMinutes || 50))))
    : 0;

  const allStartMinutes = currentMeetings.map(m => m.startMinutes).filter(m => typeof m === 'number' && !isNaN(m));
  const allEndMinutes = currentMeetings.map(m => m.endMinutes || (m.startMinutes + (m.durationMinutes || 50))).filter(m => typeof m === 'number' && !isNaN(m));

  const earliestStartMinutes = allStartMinutes.length > 0 ? Math.min(...allStartMinutes) : 0;
  const earliestStartTimeFormatted = minutesToTime(earliestStartMinutes);

  const latestEndMinutes = allEndMinutes.length > 0 ? Math.max(...allEndMinutes) : 0;
  const latestEndTimeFormatted = minutesToTime(latestEndMinutes);

  const latestStartMinutes = allStartMinutes.length > 0 ? Math.max(...allStartMinutes) : 0;
  const latestStartTimeFormatted = minutesToTime(latestStartMinutes);

  const fridayEndFormatted = fridayMeetings.length === 0 ? 'Free day' : minutesToTime(fridayEndMinutes);

  const selectedGroupsMap = {};
  currentAssignment.forEach(opt => {
    selectedGroupsMap[opt.unitKey] = opt.group;
    if (!opt.unitKey.includes('_L_')) {
      selectedGroupsMap[`${opt.module}_${opt.activity}`] = opt.group;
    }
    if (opt.period) {
      selectedGroupsMap[`${opt.module}_${opt.activity}_${opt.period}`] = opt.group;
    }
  });

  let freeDayPrompt = '';
  if (freeDaysCount > 0) {
    freeDayPrompt = `Free day: ${freeDays.join(', ')} (0 classes)`;
  } else {
    const actCount = lightestDayStat.count;
    const isOnlyLectures = lightestDayStat.lectures === actCount;
    const isOnlyPracticals = lightestDayStat.practicals === actCount;
    const isOnlyTutorials = lightestDayStat.tutorials === actCount;
    const noun = isOnlyLectures 
      ? (actCount === 1 ? 'lecture' : 'lectures')
      : isOnlyPracticals
      ? (actCount === 1 ? 'practical' : 'practicals')
      : isOnlyTutorials
      ? (actCount === 1 ? 'tutorial' : 'tutorials')
      : (actCount === 1 ? 'class' : 'classes');

    freeDayPrompt = `Freest day is ${lightestDay} with ${actCount} ${noun}`;
  }

  const morningPrompt = currentMeetings.length > 0
    ? `Latest class ends at ${latestEndTimeFormatted}`
    : `No classes scheduled`;

  const afternoonPrompt = currentMeetings.length > 0
    ? `Earliest class starts at ${earliestStartTimeFormatted}`
    : `No classes scheduled`;

  const earlyFridayPrompt = fridayMeetings.length === 0
    ? `Friday is free (0 classes)`
    : `Done by ${fridayEndFormatted} on Friday`;

  let summaryPrompt = freeDayPrompt;
  if (normPreference === 'morning') summaryPrompt = morningPrompt;
  else if (normPreference === 'afternoon') summaryPrompt = afternoonPrompt;
  else if (normPreference === 'early_friday') summaryPrompt = earlyFridayPrompt;

  return {
    assignment: currentAssignment.map(a => ({
      module: a.module,
      activity: a.activity,
      period: a.period,
      unitKey: a.unitKey,
      group: a.group,
      meetings: a.meetings
    })),
    meetings: [...currentMeetings],
    selectedGroupsMap,
    avgStartMinutes: avgStartMin,
    avgStartTimeFormatted: minutesToTime(avgStartMin),
    earliestStartMinutes,
    earliestStartTimeFormatted,
    latestEndMinutes,
    latestEndTimeFormatted,
    latestStartMinutes,
    latestStartTimeFormatted,
    totalWeeklyHours: (totalDurationMin / 60).toFixed(1),
    totalMeetingsCount: currentMeetings.length,
    dayStats,
    freeDaysCount,
    freeDays,
    lightestDay,
    lightestDaySessions: minCount,
    freeDayPrompt,
    morningPrompt,
    afternoonPrompt,
    earlyFridayPrompt,
    summaryPrompt,
    fridayEndMinutes,
    fridayEndFormatted,
    fridaySessionsCount: fridayMeetings.length
  };
}

/**
 * Lightweight version of computeSolutionStats(): computes only the fields
 * needed to RANK a solution for a given preference, skipping the expensive
 * prompt-string building and selectedGroupsMap construction that
 * computeSolutionStats does. This is what runs inside the hot backtracking
 * loop — every leaf node was previously paying for work (day-by-day prompt
 * text, group maps, etc.) that's only ever needed for the ~200 solutions we
 * actually keep, which made each leaf far more expensive than it needed to
 * be and meant the "10,000 valid solutions found" cap (see MAX_VALID_SOLUTIONS
 * below) was hit well before the node budget ever came into play.
 */
function computeCoreStats(currentMeetings) {
  const dayCounts = { Monday: 0, Tuesday: 0, Wednesday: 0, Thursday: 0, Friday: 0 };
  for (const m of currentMeetings) {
    if (dayCounts[m.day] !== undefined) dayCounts[m.day]++;
  }
  const freeDays = WEEKDAYS.filter(d => dayCounts[d] === 0);

  let lightestDay = 'Friday';
  let lightestDaySessions = Infinity;
  for (const d of WEEKDAYS) {
    if (dayCounts[d] < lightestDaySessions) {
      lightestDaySessions = dayCounts[d];
      lightestDay = d;
    }
  }

  const totalStart = currentMeetings.reduce((s, m) => s + m.startMinutes, 0);
  const avgStartMinutes = currentMeetings.length > 0 ? totalStart / currentMeetings.length : 0;

  const fridayMeetings = currentMeetings.filter(m => m.day === 'Friday');
  const fridayEndMinutes = fridayMeetings.length > 0
    ? Math.max(...fridayMeetings.map(m => m.endMinutes || (m.startMinutes + (m.durationMinutes || 50))))
    : 0;

  return {
    freeDays,
    freeDaysCount: freeDays.length,
    lightestDay,
    lightestDaySessions,
    avgStartMinutes,
    fridayEndMinutes,
    fridaySessionsCount: fridayMeetings.length
  };
}

/**
 * Single source of truth for "is solution A better than solution B", given
 * core stats (see computeCoreStats). This is the SAME ranking logic used
 * for the final `allValidSolutions` ordering — it used to be duplicated
 * (once as an inline sort comparator at the very end, once informally in
 * scoreOptionForOrdering for search-order heuristics), which is exactly how
 * the two could drift out of sync. It's also what powers the branch-and-
 * bound pruning below: once we know a partial schedule's best-possible
 * completion can't beat the worst of our currently-kept top solutions, we
 * skip the whole subtree instead of enumerating it leaf by leaf.
 * Returns <0 if `a` should rank before `b` (a is better).
 */
function getFreeDayScore(sol) {
  if (sol.freeDays.includes('Friday')) return 100;
  if (sol.freeDays.includes('Monday')) return 90;
  if (sol.freeDays.length > 0) return 80;
  if (sol.lightestDay === 'Friday') return 50;
  if (sol.lightestDay === 'Monday') return 40;
  if (sol.lightestDay === 'Wednesday') return 30;
  return 20;
}

function compareCoreStats(a, b, normPreference) {
  if (normPreference === 'free_day') {
    if (b.freeDaysCount !== a.freeDaysCount) return b.freeDaysCount - a.freeDaysCount;
    if (a.lightestDaySessions !== b.lightestDaySessions) return a.lightestDaySessions - b.lightestDaySessions;

    const scoreDiff = getFreeDayScore(b) - getFreeDayScore(a);
    if (scoreDiff !== 0) return scoreDiff;

    return a.avgStartMinutes - b.avgStartMinutes;
  }

  if (normPreference === 'early_friday') {
    if (a.fridayEndMinutes !== b.fridayEndMinutes) return a.fridayEndMinutes - b.fridayEndMinutes;
    if (a.fridaySessionsCount !== b.fridaySessionsCount) return a.fridaySessionsCount - b.fridaySessionsCount;
    return a.avgStartMinutes - b.avgStartMinutes;
  }

  if (normPreference === 'afternoon') return b.avgStartMinutes - a.avgStartMinutes;

  // morning (default)
  return a.avgStartMinutes - b.avgStartMinutes;
}

/**
 * Evaluates a complete assignment for clashes and returns stats + clash list.
 */
function buildClashReport(chosenOptions, normPreference) {
  const chosenMeetings = [];
  const clashTracker = [];
  let totalClashMinutes = 0;

  for (const opt of chosenOptions) {
    for (const m of opt.meetings) {
      const mWithMeta = {
        ...m,
        module: opt.module,
        activity: opt.activity,
        period: opt.period,
        group: opt.group
      };

      for (const existing of chosenMeetings) {
        if (doMeetingsOverlap(mWithMeta, existing)) {
          totalClashMinutes += getOverlapMinutes(mWithMeta, existing);
          clashTracker.push({
            moduleA: opt.module,
            activityA: opt.activity,
            periodA: opt.period,
            groupA: opt.group,
            meetingA: mWithMeta,
            moduleB: existing.module,
            activityB: existing.activity,
            periodB: existing.period,
            groupB: existing.group,
            meetingB: existing,
            conflictReason: `${opt.module} (${opt.period || opt.activity} · ${opt.group}) on ${mWithMeta.day} ${mWithMeta.time} overlaps with ${existing.module} (${existing.period || existing.activity} · ${existing.group}) on ${existing.day} ${existing.time}`
          });
        }
      }
      chosenMeetings.push(mWithMeta);
    }
  }

  const stats = computeSolutionStats(chosenMeetings, chosenOptions, normPreference);

  return {
    ...stats,
    selectedGroupsMap: stats.selectedGroupsMap,
    clashes: clashTracker,
    clashCount: clashTracker.length,
    totalClashMinutes,
    hasClashes: clashTracker.length > 0
  };
}

function greedyClashAssignment(orderedUnits, normPreference, targetFreeDay = null, overrideMode = false) {
  const chosenOptions = [];
  const chosenMeetings = [];
  let totalClashes = 0;
  let totalClashMinutes = 0;

  for (const unit of orderedUnits) {
    let bestOpt = unit.options[0];
    let bestScore = Infinity;
    let bestAddedClashes = 0;
    let bestAddedMinutes = 0;

    for (const opt of unit.options) {
      let clashCount = 0;
      let clashMinutes = 0;
      for (const m1 of opt.meetings) {
        for (const m2 of chosenMeetings) {
          if (doMeetingsOverlap(m1, m2)) {
            clashCount++;
            clashMinutes += getOverlapMinutes(m1, m2);
          }
        }
      }

      let prefPenalty = 0;
      const avgStart = opt.meetings.reduce((s, m) => s + m.startMinutes, 0) / (opt.meetings.length || 1);
      if (normPreference === 'free_day') {
        if (targetFreeDay && opt.meetings.some(m => m.day === targetFreeDay)) {
          prefPenalty += overrideMode ? 100000 : 120;
        }
        const fridayMeetings = opt.meetings.filter(m => m.day === 'Friday');
        prefPenalty += fridayMeetings.length * (overrideMode ? 40 : 100);
      } else if (normPreference === 'early_friday') {
        const fridayMeetings = opt.meetings.filter(m => m.day === 'Friday');
        if (fridayMeetings.length > 0) {
          const maxEnd = Math.max(...fridayMeetings.map(m => m.endMinutes || (m.startMinutes + (m.durationMinutes || 50))));
          prefPenalty += overrideMode ? (maxEnd * 20 + fridayMeetings.length * 1500) : maxEnd;
        }
      } else if (normPreference === 'afternoon') {
        prefPenalty += overrideMode ? (-avgStart * 12) : (-avgStart);
      } else {
        prefPenalty += overrideMode ? (avgStart * 12) : avgStart;
      }

      const score = overrideMode
        ? prefPenalty + clashCount * 600 + clashMinutes * 4
        : clashCount * 1000000 + clashMinutes * 1000 + prefPenalty;

      if (score < bestScore) {
        bestScore = score;
        bestOpt = opt;
        bestAddedClashes = clashCount;
        bestAddedMinutes = clashMinutes;
      }
    }

    if (bestOpt) {
      chosenOptions.push(bestOpt);
      totalClashes += bestAddedClashes;
      totalClashMinutes += bestAddedMinutes;
      for (const m of bestOpt.meetings) {
        chosenMeetings.push({
          ...m,
          module: unit.module,
          activity: unit.activity,
          period: bestOpt.period,
          group: bestOpt.group
        });
      }
    }
  }

  return { chosenOptions, chosenMeetings, totalClashes, totalClashMinutes };
}

/**
 * Finds best-effort assignment when 0 zero-clash solutions exist.
 * Warm-starts with greedy passes, then runs bounded branch-and-bound to genuinely
 * minimize total clash count and overlapping minutes (breaking ties by preference).
 */
function findMinimumClashAssignment(decisionUnits, normPreference) {
  const MIN_CLASH_NODE_BUDGET = 150000;
  const MIN_CLASH_TIME_MS = 1200;
  const searchUnits = [...decisionUnits].sort((a, b) => a.options.length - b.options.length);

  // Warm-start with two greedy orderings so our upper bound is tight from the start.
  const greedyOriginal = greedyClashAssignment(decisionUnits, normPreference, null, false);
  const greedyConstrained = greedyClashAssignment(searchUnits, normPreference, null, false);
  let best =
    greedyConstrained.totalClashes < greedyOriginal.totalClashes ||
    (greedyConstrained.totalClashes === greedyOriginal.totalClashes &&
      greedyConstrained.totalClashMinutes < greedyOriginal.totalClashMinutes)
      ? {
          options: greedyConstrained.chosenOptions,
          clashCount: greedyConstrained.totalClashes,
          clashMinutes: greedyConstrained.totalClashMinutes,
          core: computeCoreStats(greedyConstrained.chosenMeetings)
        }
      : {
          options: greedyOriginal.chosenOptions,
          clashCount: greedyOriginal.totalClashes,
          clashMinutes: greedyOriginal.totalClashMinutes,
          core: computeCoreStats(greedyOriginal.chosenMeetings)
        };

  const startTime = performance.now();
  let nodes = 0;
  let stopped = false;
  const currentOptions = [];
  const currentMeetings = [];

  function dfs(unitIndex, curClashes, curMinutes) {
    if (stopped) return;
    nodes++;
    if (nodes > MIN_CLASH_NODE_BUDGET || (nodes % 2000 === 0 && performance.now() - startTime > MIN_CLASH_TIME_MS)) {
      stopped = true;
      return;
    }

    if (unitIndex === searchUnits.length) {
      const core = computeCoreStats(currentMeetings);
      const isBetter =
        curClashes < best.clashCount ||
        (curClashes === best.clashCount && curMinutes < best.clashMinutes) ||
        (curClashes === best.clashCount &&
          curMinutes === best.clashMinutes &&
          compareCoreStats(core, best.core, normPreference) < 0);

      if (isBetter) {
        best = {
          options: currentOptions.slice(),
          clashCount: curClashes,
          clashMinutes: curMinutes,
          core
        };
      }
      return;
    }

    const unit = searchUnits[unitIndex];
    const scoredOptions = unit.options.map((opt) => {
      let addedClashes = 0;
      let addedMinutes = 0;
      for (let i = 0; i < opt.meetings.length; i++) {
        const m1 = opt.meetings[i];
        for (let j = 0; j < currentMeetings.length; j++) {
          const m2 = currentMeetings[j];
          if (doMeetingsOverlap(m1, m2)) {
            addedClashes++;
            addedMinutes += getOverlapMinutes(m1, m2);
          }
        }
      }
      return { opt, addedClashes, addedMinutes };
    });

    scoredOptions.sort((a, b) => {
      if (a.addedClashes !== b.addedClashes) return a.addedClashes - b.addedClashes;
      if (a.addedMinutes !== b.addedMinutes) return a.addedMinutes - b.addedMinutes;
      return (a.opt._avgStart || 0) - (b.opt._avgStart || 0);
    });

    for (let i = 0; i < scoredOptions.length; i++) {
      if (stopped) return;
      const { opt, addedClashes, addedMinutes } = scoredOptions[i];
      const nextClashes = curClashes + addedClashes;
      const nextMinutes = curMinutes + addedMinutes;

      if (nextClashes > best.clashCount) continue;
      if (nextClashes === best.clashCount && nextMinutes > best.clashMinutes) continue;

      const startLen = currentMeetings.length;
      for (let k = 0; k < opt.meetings.length; k++) {
        currentMeetings.push(opt.meetings[k]);
      }
      currentOptions.push(opt);

      dfs(unitIndex + 1, nextClashes, nextMinutes);

      currentOptions.pop();
      currentMeetings.length = startLen;
    }
  }

  dfs(0, 0, 0);

  return buildClashReport(best.options, normPreference);
}

/**
 * Finds an assignment that still aims for the user's chosen schedule style
 * (e.g. Early Friday or a Free Day), even if it produces more clashes than the minimum.
 */
function findPreferenceOverrideAssignment(decisionUnits, normPreference) {
  const searchUnits = [...decisionUnits].sort((a, b) => a.options.length - b.options.length);

  if (normPreference === 'free_day') {
    let bestReport = null;
    // Try keeping each weekday free (preferring Friday/Monday on ties) and pick the best result.
    const dayPriority = ['Friday', 'Monday', 'Wednesday', 'Thursday', 'Tuesday'];
    for (const day of dayPriority) {
      const candidate = greedyClashAssignment(searchUnits, 'free_day', day, true);
      const report = buildClashReport(candidate.chosenOptions, 'free_day');
      if (!bestReport) {
        bestReport = report;
        continue;
      }
      const better =
        report.freeDaysCount > bestReport.freeDaysCount ||
        (report.freeDaysCount === bestReport.freeDaysCount && report.clashCount < bestReport.clashCount) ||
        (report.freeDaysCount === bestReport.freeDaysCount &&
          report.clashCount === bestReport.clashCount &&
          report.totalClashMinutes < bestReport.totalClashMinutes);
      if (better) bestReport = report;
    }
    return bestReport;
  }

  const g1 = greedyClashAssignment(decisionUnits, normPreference, null, true);
  const g2 = greedyClashAssignment(searchUnits, normPreference, null, true);
  const r1 = buildClashReport(g1.chosenOptions, normPreference);
  const r2 = buildClashReport(g2.chosenOptions, normPreference);

  const cmp = compareCoreStats(computeCoreStats(r1.meetings), computeCoreStats(r2.meetings), normPreference);
  if (cmp < 0) return r1;
  if (cmp > 0) return r2;
  return r1.clashCount <= r2.clashCount ? r1 : r2;
}

/**
 * Generates conflict-free timetables using backtracking search.
 * 
 * @param {Array} records - Raw timetable dataset
 * @param {Array<string>} enrolledModules - Array of module codes
 * @param {string} preferenceMode - "morning", "afternoon", "free_day", or "early_friday"
 * @param {string} semester - "S1", "S2", or "ALL"
 * @param {Array<string>} mixableModules - Array of module codes where lecture groups can be mixed
 * @param {number} maxSolutionsToKeep - Limit on solutions to keep (default 200)
 * @param {number} [timeBudgetMs] - Wall-clock timeout limit in ms (defaults to 12s for free_day, 8s for others)
 */
export function generateTimetable(records, enrolledModules, preferenceMode = 'morning', semester = 'S2', mixableModules = [], maxSolutionsToKeep = 200, timeBudgetMs = null, options = {}) {
  const normPreference = normalizePreference(preferenceMode);
  const overridePreference = Boolean(options?.overridePreference);
  const lockedGroups = options?.lockedGroups && typeof options.lockedGroups === 'object' ? options.lockedGroups : {};
  const rawDecisionUnits = buildDecisionUnits(records, enrolledModules, semester, mixableModules);
  const decisionUnits = applyLockedGroups(rawDecisionUnits, lockedGroups);

  if (decisionUnits.length === 0) {
    return {
      success: false,
      preference: normPreference,
      semester,
      enrolledModules,
      mixableModules,
      totalUnits: 0,
      totalValidSolutions: 0,
      selectedGroupsMap: {},
      bestSolution: null,
      allSolutions: [],
      clashes: [],
      summaryPrompt: '',
      message: 'No session records found for the requested modules in the chosen semester.'
    };
  }

  // Enumerating EVERY zero-clash combination is exponential in the number of
  // decision units. Mixing a lecture's periods (L1, L2, L3...) into separate
  // units instead of one multiplies that branching factor per mixed module,
  // so a handful of mixed modules can blow up to billions of leaf nodes.
  //
  // The search is bounded primarily by NODE_BUDGET, not wall-clock time.
  // A time budget makes LOADING TIME consistent across devices, but as a
  // side effect it makes RESULT QUALITY inconsistent — a slower laptop
  // visits fewer nodes in the same window and quietly comes back with a
  // worse timetable, with no indication anything was cut short. A node
  // budget flips that trade-off: every device explores the same amount of
  // the search tree and converges on essentially the same quality of
  // result, they just take different amounts of wall-clock time to get
  // there (slower devices load longer, not worse). TIME_BUDGET_MS below is
  // now only a backstop — generous enough that it should basically never
  // trigger except on truly pathological inputs (many mixed modules with
  // many groups each) — so the browser can't hang indefinitely; it no
  // longer defines result quality.
  //
  // Searching the most-constrained unit first (fewest group options) is the
  // standard CSP heuristic for pruning large trees quickly, so we reorder
  // before searching rather than relying on decisionUnits' natural order.
  //
  // Capping WHICH solutions get found matters as much as capping HOW MANY.
  // Group options were previously tried in plain alphabetical order, so the
  // first N solutions found were an arbitrary slice of the search space —
  // fine for "morning"/"afternoon" (good and bad start times are scattered
  // evenly), but "free_day" needs many units to simultaneously avoid one
  // specific day, which alphabetical-order exploration essentially never
  // stumbles into before the cap hits. scoreOptionForOrdering() ranks each
  // unit's options by how well they serve the chosen preference, so the
  // search dives toward promising schedules first — the node budget then
  // mostly just skips the long, uninteresting tail of the tree instead of
  // missing the good branches.
  //
  // For every preference except "free_day", that score only looks at an
  // option's OWN meetings — never at currentMeetings — so it's identical
  // every time a given unit is visited. Re-sorting it from scratch at every
  // single node (as before) was pure wasted CPU that ate straight into the
  // node budget for zero benefit: cheaper nodes mean more of them fit under
  // NODE_BUDGET in the same time, which is exactly what lets slower devices
  // still reach a well-optimised timetable instead of stalling partway
  // through. So those units' options are sorted once, below, and reused for
  // the whole search. "free_day" is the one preference where the best
  // option genuinely depends on which days are already in use elsewhere in
  // the current partial assignment, so it keeps sorting dynamically at
  // each node.
  // NOTE on a previous bug: there used to be a MAX_VALID_SOLUTIONS = 10000
  // cap that stopped the search the instant 10,000 valid (clash-free) leaf
  // combinations had been found, regardless of NODE_BUDGET. Because DFS
  // enumerates in an order where the LAST unit's options cycle fastest and
  // the first (most-constrained) units barely change, 10,000 valid leaves
  // could be reached while only ever trying the first unit's best/near-best
  // choice — so raising NODE_BUDGET had no effect (that cap was never the
  // thing actually stopping the search) and the true optimum, which often
  // needs an early unit to take a different option, was never explored.
  // computeSolutionStats() was also being run in full (day-by-day prompt
  // strings, group maps, everything) for every one of those 10,000 leaves,
  // even though only ~200 are ever kept — wasted work on every node.
  // Fix: leaves are now scored with the cheap computeCoreStats()/
  // compareCoreStats() and only promoted into a bounded top-K list (see
  // topSolutions below); the 10,000-solution cap is gone entirely, and for
  // free_day a real branch-and-bound cutoff (below) prunes subtrees that
  // provably can't beat the worst solution still in that top-K, so the
  // node budget is spent exploring genuinely different combinations
  // instead of re-deriving near-duplicates of the first one found.
  const NODE_BUDGET = 10000000; // primary control on result quality — the same for every device
  const TIME_CHECK_INTERVAL_NODES = 2000; // amortize performance.now() overhead across many nodes
  // Increased load time budget (especially for free_day from 5s to 12s) so that the
  // solver can explore deeper branch combinations to find the best possible optimization.
  const DEFAULT_TIME_BUDGET_MS = normPreference === 'free_day' ? 12000 : 8000;
  const TIME_BUDGET_MS = timeBudgetMs || DEFAULT_TIME_BUDGET_MS;

  const searchStartTime = performance.now();

  // Pre-calculate per-option metadata once to avoid heavy allocations during search
  const DAY_INDEX = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4 };
  for (const unit of decisionUnits) {
    for (const opt of unit.options) {
      const dayCounts = [0, 0, 0, 0, 0];
      for (let i = 0; i < opt.meetings.length; i++) {
        const idx = DAY_INDEX[opt.meetings[i].day];
        if (idx !== undefined) dayCounts[idx]++;
      }
      opt._dayCounts = dayCounts;
      const totalStart = opt.meetings.reduce((s, m) => s + m.startMinutes, 0);
      opt._avgStart = opt.meetings.length ? totalStart / opt.meetings.length : 0;
    }
  }

  const usesDynamicOrdering = normPreference === 'free_day';
  const searchUnits = [...decisionUnits]
    .sort((a, b) => a.options.length - b.options.length)
    .map(unit => {
      if (usesDynamicOrdering) return unit;
      const options = [...unit.options].sort(
        (a, b) => scoreOptionForOrdering(a, 0) - scoreOptionForOrdering(b, 0)
      );
      return { ...unit, options };
    });

  // Suffix minimums: remainingMinMeetings[i][d] is the smallest total number
  // of meetings that units i..n-1 MUST place on weekday d (0=Mon..4=Fri).
  // Used for exact, provably admissible free_day branch-and-bound pruning and
  // for day-load-aware option ordering even when all 5 weekdays are non-empty.
  const unitCount = searchUnits.length;
  const remainingMinMeetings = Array.from({ length: unitCount + 1 }, () => [0, 0, 0, 0, 0]);
  for (let i = unitCount - 1; i >= 0; i--) {
    const opts = searchUnits[i].options;
    for (let d = 0; d < 5; d++) {
      let minForUnit = Infinity;
      for (let j = 0; j < opts.length; j++) {
        const c = opts[j]._dayCounts[d];
        if (c < minForUnit) minForUnit = c;
      }
      remainingMinMeetings[i][d] = remainingMinMeetings[i + 1][d] + (minForUnit === Infinity ? 0 : minForUnit);
    }
  }

  function computeFreeDayBounds(curCounts, remMin) {
    const min0 = curCounts[0] + remMin[0];
    const min1 = curCounts[1] + remMin[1];
    const min2 = curCounts[2] + remMin[2];
    const min3 = curCounts[3] + remMin[3];
    const min4 = curCounts[4] + remMin[4];

    let maxFreeDays = 0;
    if (min0 === 0) maxFreeDays++;
    if (min1 === 0) maxFreeDays++;
    if (min2 === 0) maxFreeDays++;
    if (min3 === 0) maxFreeDays++;
    if (min4 === 0) maxFreeDays++;

    let minLightest = min0;
    if (min1 < minLightest) minLightest = min1;
    if (min2 < minLightest) minLightest = min2;
    if (min3 < minLightest) minLightest = min3;
    if (min4 < minLightest) minLightest = min4;

    let maxDayScore;
    if (maxFreeDays > 0) {
      if (min4 === 0) maxDayScore = 100;
      else if (min0 === 0) maxDayScore = 90;
      else maxDayScore = 80;
    } else {
      if (min4 <= minLightest) maxDayScore = 50;
      else if (min0 <= minLightest) maxDayScore = 40;
      else if (min2 <= minLightest) maxDayScore = 30;
      else maxDayScore = 20;
    }

    return { maxFreeDays, minLightest, maxDayScore };
  }

  function scoreOptionForOrdering(option, unitIndex) {
    const meetings = option.meetings;
    const avgStart = option._avgStart !== undefined
      ? option._avgStart
      : (meetings.reduce((s, m) => s + m.startMinutes, 0) / (meetings.length || 1));

    if (normPreference === 'afternoon') {
      return -avgStart;
    }

    if (normPreference === 'early_friday') {
      const fridayMeetings = meetings.filter(m => m.day === 'Friday');
      if (fridayMeetings.length === 0) return -1; // doesn't touch Friday at all — best case
      return Math.max(...fridayMeetings.map(m => m.endMinutes));
    }

    if (normPreference === 'free_day') {
      // Score each option by the best-possible outcome it leaves achievable
      // (max free days, then fewest meetings on the lightest day, then
      // preferred day tie-break). Unlike the old "newDays === 0" heuristic,
      // this keeps protecting the lightest weekday (e.g. Wednesday) even
      // when every weekday already has at least one forced lecture.
      const remAfter = remainingMinMeetings[unitIndex + 1];
      const optCounts = option._dayCounts;
      const a0 = dayMeetingCounts[0] + optCounts[0] + remAfter[0];
      const a1 = dayMeetingCounts[1] + optCounts[1] + remAfter[1];
      const a2 = dayMeetingCounts[2] + optCounts[2] + remAfter[2];
      const a3 = dayMeetingCounts[3] + optCounts[3] + remAfter[3];
      const a4 = dayMeetingCounts[4] + optCounts[4] + remAfter[4];

      let afterFreeDays = 0;
      if (a0 === 0) afterFreeDays++;
      if (a1 === 0) afterFreeDays++;
      if (a2 === 0) afterFreeDays++;
      if (a3 === 0) afterFreeDays++;
      if (a4 === 0) afterFreeDays++;

      let afterLightest = a0;
      if (a1 < afterLightest) afterLightest = a1;
      if (a2 < afterLightest) afterLightest = a2;
      if (a3 < afterLightest) afterLightest = a3;
      if (a4 < afterLightest) afterLightest = a4;

      let afterDayScore;
      if (afterFreeDays > 0) {
        if (a4 === 0) afterDayScore = 100;
        else if (a0 === 0) afterDayScore = 90;
        else afterDayScore = 80;
      } else {
        if (a4 <= afterLightest) afterDayScore = 50;
        else if (a0 <= afterLightest) afterDayScore = 40;
        else if (a2 <= afterLightest) afterDayScore = 30;
        else afterDayScore = 20;
      }

      // Secondary tie-break: avoid adding classes to the lightest/empty days
      // and prefer stacking onto days that are already busy.
      const afterArr = [a0, a1, a2, a3, a4];
      let spreadPenalty = 0;
      for (let d = 0; d < 5; d++) {
        const c = optCounts[d];
        if (c === 0) continue;
        if (afterArr[d] === afterLightest) spreadPenalty += c * 10;
        else spreadPenalty += c / (afterArr[d] + 1);
      }

      return (
        (5 - afterFreeDays) * 1000000 +
        afterLightest * 100000 +
        (100 - afterDayScore) * 500 +
        spreadPenalty +
        avgStart / 1440
      );
    }

    // morning (default)
    return avgStart;
  }

  // Bounded, always-sorted (best-first) list of the best `maxSolutionsToKeep`
  // solutions seen so far, by compareCoreStats(). Unlike the old unbounded
  // array, this costs the same small, fixed amount of memory regardless of
  // how many valid combinations exist in total, and never itself decides
  // when to stop searching — only NODE_BUDGET / TIME_BUDGET_MS do that now.
  const topSolutions = [];
  let validLeavesFound = 0;
  const clashTracker = [];
  let nodesVisited = 0;
  let searchLimited = false;

  function considerLeafSolution(meetings, assignment) {
    validLeavesFound++;
    const core = computeCoreStats(meetings);

    if (topSolutions.length < maxSolutionsToKeep) {
      let lo = 0, hi = topSolutions.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (compareCoreStats(core, topSolutions[mid].core, normPreference) < 0) hi = mid; else lo = mid + 1;
      }
      topSolutions.splice(lo, 0, { core, assignment: assignment.slice(), meetings: meetings.slice() });
      return;
    }

    if (compareCoreStats(core, topSolutions[topSolutions.length - 1].core, normPreference) < 0) {
      let lo = 0, hi = topSolutions.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (compareCoreStats(core, topSolutions[mid].core, normPreference) < 0) hi = mid; else lo = mid + 1;
      }
      topSolutions.splice(lo, 0, { core, assignment: assignment.slice(), meetings: meetings.slice() });
      topSolutions.pop();
    }
  }

  // Mutated in place (push/pop) instead of cloned at every recursive call.
  // The old version spread these into new arrays on every successful branch,
  // which costs O(depth) per node — with many decision units that dominates
  // total search time. considerLeafSolution() already copies whatever it
  // needs to keep before returning, so it's safe to keep mutating these
  // arrays immediately afterward.
  const currentAssignment = [];
  const currentMeetings = [];

  const dayMeetingCounts = [0, 0, 0, 0, 0];

  function backtrack(unitIndex) {
    if (searchLimited) return;

    nodesVisited++;
    if (
      nodesVisited > NODE_BUDGET ||
      (nodesVisited % TIME_CHECK_INTERVAL_NODES === 0 && performance.now() - searchStartTime > TIME_BUDGET_MS)
    ) {
      searchLimited = true;
      return;
    }

    // Exact admissible branch-and-bound for free_day:
    // Using current meeting counts + guaranteed minimum meetings from the
    // remaining units, compute hard bounds on (freeDaysCount,
    // lightestDaySessions, dayScore). Prune any branch that provably can't
    // match our best tier so far (or beat the worst kept solution once top-K
    // is full).
    if (normPreference === 'free_day' && topSolutions.length > 0) {
      const bounds = computeFreeDayBounds(dayMeetingCounts, remainingMinMeetings[unitIndex]);
      if (topSolutions.length >= maxSolutionsToKeep) {
        const worstKept = topSolutions[topSolutions.length - 1].core;
        if (bounds.maxFreeDays < worstKept.freeDaysCount) return;
        if (bounds.maxFreeDays === worstKept.freeDaysCount) {
          if (bounds.minLightest > worstKept.lightestDaySessions) return;
          if (
            bounds.minLightest === worstKept.lightestDaySessions &&
            bounds.maxDayScore < getFreeDayScore(worstKept)
          ) {
            return;
          }
        }
      } else {
        const bestKept = topSolutions[0].core;
        if (bounds.maxFreeDays < bestKept.freeDaysCount) return;
        if (
          bounds.maxFreeDays === bestKept.freeDaysCount &&
          bounds.minLightest > bestKept.lightestDaySessions
        ) {
          return;
        }
      }
    }

    if (unitIndex === searchUnits.length) {
      considerLeafSolution(currentMeetings, currentAssignment);
      return;
    }

    const unit = searchUnits[unitIndex];
    const orderedOptions = usesDynamicOrdering
      ? [...unit.options].sort(
          (a, b) => scoreOptionForOrdering(a, unitIndex) - scoreOptionForOrdering(b, unitIndex)
        )
      : unit.options; // pre-sorted once above — see comment on NODE_BUDGET

    for (const option of orderedOptions) {
      if (searchLimited) return;

      const overlapCheck = checkOptionOverlap(option, currentMeetings);

      if (!overlapCheck.clashes) {
        const addedMeetings = option.meetings.map(m => ({
          ...m,
          module: option.module,
          activity: option.activity,
          period: option.period,
          group: option.group
        }));

        currentMeetings.push(...addedMeetings);
        currentAssignment.push(option);

        const optCounts = option._dayCounts;
        dayMeetingCounts[0] += optCounts[0];
        dayMeetingCounts[1] += optCounts[1];
        dayMeetingCounts[2] += optCounts[2];
        dayMeetingCounts[3] += optCounts[3];
        dayMeetingCounts[4] += optCounts[4];

        backtrack(unitIndex + 1);

        dayMeetingCounts[0] -= optCounts[0];
        dayMeetingCounts[1] -= optCounts[1];
        dayMeetingCounts[2] -= optCounts[2];
        dayMeetingCounts[3] -= optCounts[3];
        dayMeetingCounts[4] -= optCounts[4];

        currentAssignment.pop();
        currentMeetings.length -= addedMeetings.length;
      } else {
        if (clashTracker.length < 50) {
          clashTracker.push({
            moduleA: option.module,
            activityA: option.activity,
            periodA: option.period,
            groupA: option.group,
            meetingA: overlapCheck.m1,
            moduleB: overlapCheck.m2.module,
            activityB: overlapCheck.m2.activity,
            periodB: overlapCheck.m2.period,
            groupB: overlapCheck.m2.group,
            meetingB: overlapCheck.m2,
            conflictReason: `${option.module} (${option.period || option.activity} · ${option.group}) on ${overlapCheck.m1.day} ${overlapCheck.m1.time} overlaps with ${overlapCheck.m2.module} (${overlapCheck.m2.period || overlapCheck.m2.activity} · ${overlapCheck.m2.group}) on ${overlapCheck.m2.day} ${overlapCheck.m2.time}`
          });
        }
      }
    }
  }

  backtrack(0);

  const searchTimeMs = Math.round(performance.now() - searchStartTime);
  // If we never hit NODE_BUDGET or TIME_BUDGET_MS, backtrack(0) only
  // returned because it had genuinely finished the whole tree — the top
  // solution is therefore PROVABLY optimal, not just "best of what we had
  // time to look at". This is the confidence signal: report it alongside
  // how many nodes that took, rather than leaving it implicit.
  const isGuaranteedOptimal = !searchLimited;

  if (topSolutions.length === 0) {
    const leastClash = findMinimumClashAssignment(decisionUnits, normPreference);
    const chosen = overridePreference
      ? findPreferenceOverrideAssignment(decisionUnits, normPreference)
      : leastClash;
    const uniqueClashMessages = Array.from(new Set(chosen.clashes.map(c => c.conflictReason)));

    return {
      success: false,
      hasClashes: true,
      usedLeastClashFallback: !overridePreference,
      clashOverride: overridePreference,
      requestedPreference: normPreference,
      appliedPreference: normPreference,
      clashCount: chosen.clashCount,
      totalClashMinutes: chosen.totalClashMinutes,
      minClashCount: leastClash.clashCount,
      minClashMinutes: leastClash.totalClashMinutes,
      preference: normPreference,
      semester,
      enrolledModules,
      mixableModules,
      totalUnits: decisionUnits.length,
      totalValidSolutions: 0,
      searchLimited,
      isGuaranteedOptimal,
      nodesVisited,
      searchTimeMs,
      selectedGroupsMap: chosen.selectedGroupsMap,
      bestSolution: chosen,
      allSolutions: [chosen],
      clashes: chosen.clashes,
      uniqueClashMessages: uniqueClashMessages.slice(0, 8),
      summaryPrompt: chosen.summaryPrompt,
      message: overridePreference
        ? `Showing your ${normPreference} preference override (${chosen.clashCount} ${chosen.clashCount === 1 ? 'clash' : 'clashes'}; minimum possible is ${leastClash.clashCount}).`
        : searchLimited
          ? `Search limit reached before finding a conflict-free combination across all ${enrolledModules.length} modules. Showing the timetable with the fewest clashes we found (${chosen.clashCount}).`
          : `No completely conflict-free combination exists across all ${enrolledModules.length} modules (${decisionUnits.length} activities). Automatically selected the timetable with the fewest clashes (${chosen.clashCount}).`
    };
  }

  // topSolutions is already kept sorted best-first (see considerLeafSolution),
  // so build the full stats (prompt strings, selectedGroupsMap, etc.) only
  // for the handful of solutions we're actually going to show.
  const allValidSolutions = topSolutions.map(entry =>
    computeSolutionStats(entry.meetings, entry.assignment, normPreference)
  );

  const best = allValidSolutions[0];

  return {
    success: true,
    hasClashes: false,
    preference: normPreference,
    semester,
    enrolledModules,
    mixableModules,
    totalUnits: decisionUnits.length,
    totalValidSolutions: validLeavesFound,
    searchLimited,
    isGuaranteedOptimal,
    nodesVisited,
    searchTimeMs,
    selectedGroupsMap: best.selectedGroupsMap,
    bestSolution: best,
    allSolutions: allValidSolutions,
    clashes: [],
    summaryPrompt: best.summaryPrompt,
    message: isGuaranteedOptimal
      ? `Explored the full search space (${nodesVisited.toLocaleString()} nodes, ~${searchTimeMs}ms, ${validLeavesFound.toLocaleString()} conflict-free combinations found) — this is provably the best possible ${normPreference} schedule across all ${enrolledModules.length} modules.`
      : `Search capped after ${nodesVisited.toLocaleString()} nodes (~${searchTimeMs}ms) — showing the best of ${validLeavesFound.toLocaleString()} conflict-free combinations found so far. A better ${normPreference} schedule may exist beyond this budget.`
  };
}

export default {
  generateTimetable,
  buildDecisionUnits,
  applyLockedGroups,
  computeSolutionStats,
  doMeetingsOverlap,
  parseTimeRange,
  timeToMinutes,
  minutesToTime,
  isMatchingSemester,
  normalizePreference,
  WEEKDAYS
};