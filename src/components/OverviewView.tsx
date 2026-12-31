import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  ChevronDown,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CatchUpSnapshot, GoalHorizon } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { WORKSPACE_BLUEPRINTS } from '../data/blueprints';
import {
  getQuickProfileIds,
  isQuickStartDismissed,
  recordProfileUsage,
  setQuickStartDismissed,
} from '../utils/profilePrefs';
import { PlanMetaBudgetPanel } from './PlanMetaBudgetPanel';
import {
  computeDayTotals,
  computeStreak,
  daysBetween,
  formatMinutesAsClock,
  formatReadableDate,
  getBlockLog,
  getExecutionBlocks,
  getTodayKey,
  getWeekDateKeys,
  isDayStreakComplete,
  shiftDateKey,
} from '../utils/storage';

type Timeframe = 'today' | 'week' | 'roadmap';

interface BarDatum {
  key: string;
  label: string;
  done: number;
  remaining: number;
  unit: 'h' | 'items';
  hint?: string;
}

interface RemainingRow {
  id: string;
  title: string;
  category: string;
  progress: string;
  status: string;
  statusTone: 'boards' | 'neutral' | 'muted';
  actionLabel: string;
  onAction: () => void;
  secondaryAction?: () => void;
}

function fmtVal(val: number, unit: 'h' | 'items'): string {
  if (unit === 'items') return String(Math.round(val));
  const rounded = Math.round(val * 10) / 10;
  return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}h`;
}

function shortLabel(text: string, max = 10): string {
  const cleaned = text.split('·')[0]?.replace(/^Block\s*\d+\s*/i, '')?.trim() || text.trim();
  const base = cleaned || text.trim();
  return base.length > max ? `${base.slice(0, max - 1)}…` : base;
}

export function OverviewView() {
  const {
    state,
    selectedDate,
    activeLog,
    setActiveTab,
    setSelectedDate,
    setPlanImportOpen,
    startTimer,
    updateBlock,
    updateChapter,
    addGoal,
    toggleGoal,
    deleteGoal,
    setLastCatchUp,
    applyBlueprint,
    showToast,
  } = useStudy();

  const [timeframe, setTimeframe] = useState<Timeframe>('roadmap');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [goalHorizon, setGoalHorizon] = useState<GoalHorizon>('daily');
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [catchUpBusy, setCatchUpBusy] = useState(false);
  const [catchUpError, setCatchUpError] = useState<string | null>(null);
  const [editingPlanBudget, setEditingPlanBudget] = useState(false);
  const [quickStartHidden, setQuickStartHidden] = useState<boolean>(() => isQuickStartDismissed());
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [quickProfileIds, setQuickProfileIds] = useState<string[]>(() =>
    getQuickProfileIds(WORKSPACE_BLUEPRINTS.map((b) => b.id), 3)
  );
  const trackMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!trackMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (trackMenuRef.current && !trackMenuRef.current.contains(e.target as Node)) {
        setTrackMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrackMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [trackMenuOpen]);

  const handleQuickApplyProfile = (profileId: string) => {
    recordProfileUsage(profileId);
    setQuickProfileIds(getQuickProfileIds(WORKSPACE_BLUEPRINTS.map((b) => b.id), 3));
    setTrackMenuOpen(false);
    applyBlueprint(profileId);
  };

  const quickShortNames: Record<string, string> = {
    'school-junior': 'Class 1–5',
    'school-middle': 'School',
    'jee-prep': 'JEE',
    'neet-prep': 'NEET',
    'class-11-12': 'Class 11–12',
    'college-higher': 'College',
    'skilled-worker': 'Work & Craft',
    'coding-career': 'Coding',
    'personal-goals': 'Personal',
    'blank-custom': 'Blank',
  };

  const quickProfiles = useMemo(
    () =>
      quickProfileIds
        .map((id) => WORKSPACE_BLUEPRINTS.find((b) => b.id === id))
        .filter((b): b is NonNullable<typeof b> => Boolean(b)),
    [quickProfileIds]
  );

  const groupedBlueprints = useMemo(() => {
    const groups = new Map<string, typeof WORKSPACE_BLUEPRINTS>();
    for (const bp of WORKSPACE_BLUEPRINTS) {
      const list = groups.get(bp.category) ?? [];
      list.push(bp);
      groups.set(bp.category, list);
    }
    return Array.from(groups.entries());
  }, []);

  const ws = state.settings.workspace;
  const todayKey = getTodayKey();
  const goals = state.goals ?? [];
  const lastCatchUp = state.lastCatchUp;
  const planMeta = state.planMeta;
  const budgetPlan = state.budgetPlan;
  const rechargeDates = state.rechargeDates ?? [];
  const habits = state.habits ?? [];
  const habitLogs = state.habitLogs ?? {};
  const weeklyPlans = state.weeklyPlans ?? [];
  const scheduledTasks = state.scheduledTasks ?? [];
  const isRechargeToday = rechargeDates.includes(selectedDate);

  const orderedBlocks = useMemo(
    () => getExecutionBlocks(state.settings),
    [state.settings]
  );
  const focusBlocks = useMemo(
    () => orderedBlocks.filter((b) => !b.isRecovery),
    [orderedBlocks]
  );

  const mvdTaskIds = useMemo(
    () => state.settings.mvdTasks.map((t) => t.id),
    [state.settings.mvdTasks]
  );

  const streak = useMemo(
    () =>
      computeStreak(
        state.dailyLogs,
        todayKey,
        mvdTaskIds,
        state.settings.streakMinStudyMin,
        ws.blockTracks,
        orderedBlocks
      ),
    [
      state.dailyLogs,
      todayKey,
      mvdTaskIds,
      state.settings.streakMinStudyMin,
      ws.blockTracks,
      orderedBlocks,
    ]
  );

  const last14Hit = useMemo(() => {
    let hit = 0;
    for (let i = 0; i < 14; i++) {
      const k = shiftDateKey(todayKey, i - 13);
      if (
        isDayStreakComplete(
          state.dailyLogs[k],
          mvdTaskIds,
          state.settings.streakMinStudyMin,
          ws.blockTracks,
          orderedBlocks
        )
      ) {
        hit += 1;
      }
    }
    return hit;
  }, [
    todayKey,
    state.dailyLogs,
    mvdTaskIds,
    state.settings.streakMinStudyMin,
    ws.blockTracks,
    orderedBlocks,
  ]);

  // Day totals & planned hours
  const dayTotals = useMemo(
    () => computeDayTotals(activeLog, ws.blockTracks, orderedBlocks),
    [activeLog, ws.blockTracks, orderedBlocks]
  );
  const dailyTargetHrs = useMemo(
    () => focusBlocks.reduce((sum, b) => sum + b.targetHours, 0),
    [focusBlocks]
  );

  // Weekly totals
  const weekKeys = useMemo(() => getWeekDateKeys(selectedDate), [selectedDate]);
  const weeklyData = useMemo(() => {
    let totalDoneMin = 0;
    const days = weekKeys.map((key) => {
      const dt = new Date(`${key}T12:00:00`);
      const dayLabel = dt.toLocaleDateString(undefined, { weekday: 'short' });
      const log = state.dailyLogs[key];
      const mins = log ? computeDayTotals(log, ws.blockTracks, orderedBlocks).totalStudyMin : 0;
      totalDoneMin += mins;
      const targetHrs = dt.getDay() === 0 ? Math.max(2, dailyTargetHrs * 0.5) : dailyTargetHrs;
      const doneHrs = mins / 60;
      return {
        key,
        label: dayLabel,
        done: doneHrs,
        remaining: Math.max(0, targetHrs - doneHrs),
        unit: 'h' as const,
        hint: `${formatReadableDate(key)}`,
      };
    });
    const totalTargetHrs = days.reduce((s, d) => s + d.done + d.remaining, 0);
    return {
      days,
      doneHrs: totalDoneMin / 60,
      targetHrs: totalTargetHrs,
      remainingHrs: Math.max(0, totalTargetHrs - totalDoneMin / 60),
    };
  }, [weekKeys, state.dailyLogs, ws.blockTracks, orderedBlocks, dailyTargetHrs]);

  // Today bar series (per focus block)
  const todayBars: BarDatum[] = useMemo(() => {
    return focusBlocks.map((b, idx) => {
      const loggedHrs = getBlockLog(activeLog, b.id).minutesLogged / 60;
      return {
        key: b.id,
        label: shortLabel(b.title, 10) || `B${idx + 1}`,
        done: loggedHrs,
        remaining: Math.max(0, b.targetHours - loggedHrs),
        unit: 'h',
        hint: b.title,
      };
    });
  }, [focusBlocks, activeLog]);

  // Roadmap stats & per-subject stacked bar series
  const roadmapStats = useMemo(() => {
    const total = state.chapters.length;
    const done = state.chapters.filter((c) => c.status === 'Done').length;
    const needsPractice = state.chapters.filter((c) => c.status === 'Needs Practice').length;
    const priorityPending = state.chapters.filter((c) => c.status === 'Priority Pending').length;
    const backlog = state.chapters.filter((c) => c.status === 'Backlog').length;
    const remaining = Math.max(0, total - done);

    const subjectMap = new Map<string, { done: number; remaining: number }>();
    for (const s of ws.subjects) {
      subjectMap.set(s, { done: 0, remaining: 0 });
    }
    for (const ch of state.chapters) {
      const curr = subjectMap.get(ch.subject) ?? { done: 0, remaining: 0 };
      if (ch.status === 'Done') curr.done += 1;
      else curr.remaining += 1;
      subjectMap.set(ch.subject, curr);
    }

    const bars: BarDatum[] = Array.from(subjectMap.entries())
      .filter(([, v]) => v.done + v.remaining > 0)
      .map(([subj, v]) => ({
        key: subj,
        label: subj.length > 10 ? subj.slice(0, 9) + '…' : subj,
        done: v.done,
        remaining: v.remaining,
        unit: 'items',
        hint: subj,
      }));

    return {
      total,
      done,
      remaining,
      needsPractice,
      priorityPending,
      backlog,
      bars,
    };
  }, [state.chapters, ws.subjects]);

  const openErrorsCount = useMemo(
    () => state.errorLog.filter((e) => e.status === 'Revisit').length,
    [state.errorLog]
  );

  const nextTest = useMemo(() => {
    const upcoming = state.tests
      .filter((t) => t.status === 'Upcoming')
      .map((t) => ({ test: t, days: daysBetween(todayKey, t.scheduledDate) }))
      .filter((x) => x.days !== null && x.days >= 0)
      .sort((a, b) => (a.days ?? 999) - (b.days ?? 999));
    return upcoming[0] ?? null;
  }, [state.tests, todayKey]);

  const totalLoggedHours = useMemo(() => {
    const start = planMeta?.startDate;
    const end = planMeta?.endDate;
    let totalMin = 0;
    for (const [dateKey, log] of Object.entries(state.dailyLogs)) {
      if (start && end && (dateKey < start || dateKey > end)) continue;
      totalMin += computeDayTotals(log, ws.blockTracks, orderedBlocks).totalStudyMin;
    }
    return Math.round((totalMin / 60) * 10) / 10;
  }, [state.dailyLogs, planMeta?.startDate, planMeta?.endDate, ws.blockTracks, orderedBlocks]);

  const habitStats = useMemo(() => {
    if (habits.length === 0) return null;
    const todayMarks = habitLogs[selectedDate] ?? {};
    let doneToday = 0;
    for (const h of habits) {
      if (todayMarks[h.id] === 'done') doneToday += 1;
    }

    let totalDone = 0;
    let totalActiveLogged = 0;
    for (const dayMarks of Object.values(habitLogs)) {
      for (const h of habits) {
        const m = dayMarks?.[h.id];
        if (m === 'done') {
          totalDone += 1;
          totalActiveLogged += 1;
        } else if (m === 'miss') {
          totalActiveLogged += 1;
        }
      }
    }

    const activeBoxes =
      planMeta?.activeHabitBoxes && planMeta.activeHabitBoxes > 0
        ? planMeta.activeHabitBoxes
        : totalActiveLogged;
    const scorePct =
      activeBoxes > 0 ? Math.min(100, Math.round((totalDone / activeBoxes) * 100)) : 0;
    const greenZoneMin =
      planMeta?.greenZoneMin && planMeta.greenZoneMin > 0
        ? planMeta.greenZoneMin
        : Math.max(1, Math.ceil(habits.length * 0.75));

    const weekStrip = weekKeys.map((key) => {
      const dm = habitLogs[key] ?? {};
      const done = habits.filter((h) => dm[h.id] === 'done').length;
      const isRest = rechargeDates.includes(key);
      const dt = new Date(`${key}T12:00:00`);
      const label = dt.toLocaleDateString(undefined, { weekday: 'narrow' });
      return {
        key,
        label,
        done,
        isRest,
        inGreen: done >= greenZoneMin,
      };
    });

    return {
      totalHabits: habits.length,
      doneToday,
      totalDone,
      activeBoxes,
      scorePct,
      greenZoneMin,
      inGreenZone: doneToday >= greenZoneMin,
      weekStrip,
    };
  }, [habits, habitLogs, selectedDate, weekKeys, rechargeDates, planMeta?.activeHabitBoxes, planMeta?.greenZoneMin]);

  // Active timeframe derived values
  const activeSummary = useMemo(() => {
    if (timeframe === 'today') {
      const doneHrs = dayTotals.totalStudyMin / 60;
      const remHrs = Math.max(0, dailyTargetHrs - doneHrs);
      const pct = dailyTargetHrs > 0 ? Math.min(100, Math.round((doneHrs / dailyTargetHrs) * 100)) : 0;
      return {
        title: 'Today’s Progress',
        doneLabel: formatMinutesAsClock(dayTotals.totalStudyMin),
        doneSub: `${pct}% of ${fmtVal(dailyTargetHrs, 'h')} goal`,
        remLabel: fmtVal(remHrs, 'h'),
        remSub: `${focusBlocks.filter((b) => !getBlockLog(activeLog, b.id).completed).length} blocks left`,
        pct,
        ringDoneText: `${formatMinutesAsClock(dayTotals.totalStudyMin)} done`,
        ringRemText: `${fmtVal(remHrs, 'h')} left`,
        bars: todayBars,
        chartActionLabel: 'Open Today',
        chartAction: () => setActiveTab('today'),
      };
    }
    if (timeframe === 'week') {
      const pct =
        weeklyData.targetHrs > 0
          ? Math.min(100, Math.round((weeklyData.doneHrs / weeklyData.targetHrs) * 100))
          : 0;
      return {
        title: 'Weekly Progress',
        doneLabel: fmtVal(weeklyData.doneHrs, 'h'),
        doneSub: `${pct}% of ${fmtVal(weeklyData.targetHrs, 'h')} target`,
        remLabel: fmtVal(weeklyData.remainingHrs, 'h'),
        remSub: 'Left this week',
        pct,
        ringDoneText: `${fmtVal(weeklyData.doneHrs, 'h')} done`,
        ringRemText: `${fmtVal(weeklyData.remainingHrs, 'h')} left`,
        bars: weeklyData.days,
        chartActionLabel: 'Open Today',
        chartAction: () => setActiveTab('today'),
      };
    }
    const pct =
      roadmapStats.total > 0
        ? Math.min(100, Math.round((roadmapStats.done / roadmapStats.total) * 100))
        : 0;
    return {
      title: `${ws.navLabels.syllabus} Progress`,
      doneLabel: `${roadmapStats.done}`,
      doneSub: `${pct}% of ${roadmapStats.total} ${ws.itemPlural}`,
      remLabel: `${roadmapStats.remaining}`,
      remSub:
        roadmapStats.total === 0
          ? `Add your first ${ws.itemPlural.replace(/s$/i, '') || 'item'}`
          : roadmapStats.remaining === 0
            ? 'All caught up'
            : `${roadmapStats.priorityPending} priority · ${roadmapStats.backlog} backlog`,
      pct,
      ringDoneText: `${roadmapStats.done} done`,
      ringRemText: `${roadmapStats.remaining} left`,
      bars: roadmapStats.bars,
      chartActionLabel: 'Open Roadmap',
      chartAction: () => setActiveTab('syllabus'),
    };
  }, [
    timeframe,
    dayTotals.totalStudyMin,
    dailyTargetHrs,
    focusBlocks,
    activeLog,
    todayBars,
    weeklyData,
    roadmapStats,
    ws.itemPlural,
    ws.navLabels.syllabus,
    setActiveTab,
  ]);

  const maxTotal = useMemo(() => {
    const peak = activeSummary.bars.reduce(
      (max, b) => Math.max(max, b.done + b.remaining),
      0
    );
    return Math.max(1, Math.ceil(peak));
  }, [activeSummary.bars]);

  const hoveredDatum = useMemo(
    () => activeSummary.bars.find((b) => b.key === hoveredKey) ?? null,
    [activeSummary.bars, hoveredKey]
  );

  // Donut ring metrics
  const ringR = 62;
  const ringC = 2 * Math.PI * ringR;
  const ringOffset = ringC - (activeSummary.pct / 100) * ringC;

  // Remaining items table rows
  const remainingRows = useMemo<RemainingRow[]>(() => {
    if (timeframe === 'roadmap') {
      const rank: Record<string, number> = {
        'Priority Pending': 0,
        'Needs Practice': 1,
        Backlog: 2,
      };
      return state.chapters
        .filter((c) => c.status !== 'Done')
        .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9))
        .slice(0, 6)
        .map((ch) => {
          const unitProgress =
            typeof ch.totalUnits === 'number' && ch.totalUnits > 0
              ? `${ch.completedUnits ?? 0}/${ch.totalUnits}${ch.plannedHours ? ` · ${fmtVal(ch.plannedHours, 'h')}` : ''}`
              : ch.plannedHours
                ? fmtVal(ch.plannedHours, 'h')
                : ch.isBridge
                  ? ws.bridgeTagLabel
                  : ch.highRoi
                    ? ws.highRoiTagLabel
                    : ws.groupBLabel;
          return {
            id: ch.id,
            title: ch.title,
            category: ch.weekTag ? `${ch.subject} · ${ch.weekTag}` : ch.subject,
            progress: unitProgress,
            status: ws.statusLabels[ch.status],
            statusTone:
              ch.status === 'Priority Pending'
                ? 'boards'
                : ch.status === 'Needs Practice'
                  ? 'neutral'
                  : 'muted',
            actionLabel: 'Mark Done',
            onAction: () => updateChapter(ch.id, { status: 'Done' }),
          };
        });
    }

    return focusBlocks
      .filter((b) => !getBlockLog(activeLog, b.id).completed)
      .slice(0, 6)
      .map((b) => {
        const log = getBlockLog(activeLog, b.id);
        const remMin = Math.max(0, Math.round(b.targetHours * 60 - log.minutesLogged));
        return {
          id: b.id,
          title: b.title,
          category: log.subject || b.peosLabel,
          progress: `${formatMinutesAsClock(log.minutesLogged)} / ${fmtVal(b.targetHours, 'h')}`,
          status: remMin > 0 ? `${formatMinutesAsClock(remMin)} left` : 'Ready',
          statusTone: 'neutral' as const,
          actionLabel: 'Start',
          secondaryAction: () =>
            updateBlock(selectedDate, b.id, {
              completed: true,
              minutesLogged:
                log.minutesLogged === 0 ? Math.round(b.targetHours * 60) : log.minutesLogged,
            }),
          onAction: () => {
            startTimer(b.id);
            setActiveTab('today');
          },
        };
      });
  }, [
    timeframe,
    state.chapters,
    ws,
    updateChapter,
    focusBlocks,
    activeLog,
    selectedDate,
    startTimer,
    setActiveTab,
    updateBlock,
  ]);

  const breakdownItems = useMemo(() => {
    if (timeframe === 'roadmap') {
      const total = Math.max(1, roadmapStats.total);
      return [
        { label: ws.statusLabels.Done, count: roadmapStats.done, pct: (roadmapStats.done / total) * 100, color: 'var(--accent-primary)' },
        { label: ws.statusLabels['Needs Practice'], count: roadmapStats.needsPractice, pct: (roadmapStats.needsPractice / total) * 100, color: 'var(--accent-recovery)' },
        { label: ws.statusLabels['Priority Pending'], count: roadmapStats.priorityPending, pct: (roadmapStats.priorityPending / total) * 100, color: 'var(--accent-boards)' },
        { label: ws.statusLabels.Backlog, count: roadmapStats.backlog, pct: (roadmapStats.backlog / total) * 100, color: 'var(--text-muted)' },
      ];
    }

    return focusBlocks.slice(0, 4).map((b) => {
      const loggedMin = getBlockLog(activeLog, b.id).minutesLogged;
      const targetMin = b.targetHours * 60;
      const pct = targetMin > 0 ? Math.min(100, (loggedMin / targetMin) * 100) : 0;
      return {
        label: shortLabel(b.title, 22),
        count: Math.round(pct),
        pct,
        color: getBlockLog(activeLog, b.id).completed ? 'var(--accent-recovery)' : 'var(--accent-primary)',
        suffix: '%',
      };
    });
  }, [timeframe, roadmapStats, ws.statusLabels, focusBlocks, activeLog]);

  const goalCounts = useMemo(() => {
    const countFor = (h: GoalHorizon) => {
      const list = goals.filter((g) => g.horizon === h);
      const done = list.filter((g) => g.done).length;
      return { done, total: list.length, list };
    };
    return {
      daily: countFor('daily'),
      weekly: countFor('weekly'),
      monthly: countFor('monthly'),
    };
  }, [goals]);

  const activeGoalsBucket = goalCounts[goalHorizon];
  const activeGoalsPct =
    activeGoalsBucket.total > 0
      ? Math.round((activeGoalsBucket.done / activeGoalsBucket.total) * 100)
      : 0;

  const handleAddGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newGoalTitle.trim();
    if (!trimmed) return;
    addGoal({
      horizon: goalHorizon,
      title: trimmed,
      done: false,
    });
    setNewGoalTitle('');
  };

  const handleRunCatchUp = async () => {
    if (catchUpBusy) return;
    setCatchUpBusy(true);
    setCatchUpError(null);

    const todayHoursDone = Math.round((dayTotals.totalStudyMin / 60) * 10) / 10;
    const todayHoursTarget = Math.round(dailyTargetHrs * 10) / 10;
    const weekHoursDone = Math.round(weeklyData.doneHrs * 10) / 10;
    const weekHoursTarget = Math.round(weeklyData.targetHrs * 10) / 10;
    const roadmapPct =
      roadmapStats.total > 0
        ? Math.round((roadmapStats.done / roadmapStats.total) * 100)
        : 0;

    const metrics = {
      roadmapDone: roadmapStats.done,
      roadmapTotal: roadmapStats.total,
      roadmapPct,
      todayHoursDone,
      todayHoursTarget,
      weekHoursDone,
      weekHoursTarget,
      dailyGoalsDone: goalCounts.daily.done,
      dailyGoalsTotal: goalCounts.daily.total,
      weeklyGoalsDone: goalCounts.weekly.done,
      weeklyGoalsTotal: goalCounts.weekly.total,
      monthlyGoalsDone: goalCounts.monthly.done,
      monthlyGoalsTotal: goalCounts.monthly.total,
      openErrors: openErrorsCount,
      streak,
    };

    const snapshotPayload = {
      todayDate: todayKey,
      selectedDate,
      profile: ws.profileTag || ws.appName,
      metrics,
      recentConsistency: `${last14Hit}/14 days hit`,
      mvdActiveToday: activeLog.mvdActive,
      roadmapBreakdown: {
        done: roadmapStats.done,
        needsPractice: roadmapStats.needsPractice,
        priorityPending: roadmapStats.priorityPending,
        backlog: roadmapStats.backlog,
      },
      topPriorityRemaining: state.chapters
        .filter((c) => c.status !== 'Done')
        .sort((a, b) => (a.status === 'Priority Pending' ? -1 : b.status === 'Priority Pending' ? 1 : 0))
        .slice(0, 8)
        .map((c) => ({ title: c.title, subject: c.subject, status: c.status, highRoi: c.highRoi })),
      dailyBlocksToday: focusBlocks.map((b) => {
        const log = getBlockLog(activeLog, b.id);
        return {
          title: b.title,
          targetHours: b.targetHours,
          loggedMin: log.minutesLogged,
          completed: log.completed,
        };
      }),
      pendingGoals: {
        daily: goalCounts.daily.list.filter((g) => !g.done).slice(0, 6).map((g) => g.title),
        weekly: goalCounts.weekly.list.filter((g) => !g.done).slice(0, 6).map((g) => g.title),
        monthly: goalCounts.monthly.list.filter((g) => !g.done).slice(0, 6).map((g) => g.title),
      },
      upcomingMilestones: state.tests
        .filter((t) => t.status === 'Upcoming')
        .slice(0, 5)
        .map((t) => ({
          title: t.title,
          date: t.scheduledDate,
          daysAway: daysBetween(todayKey, t.scheduledDate),
          scope: t.scope,
        })),
      openErrorHighlights: state.errorLog
        .filter((e) => e.status === 'Revisit')
        .slice(0, 4)
        .map((e) => ({ subject: e.subject, chapter: e.chapter, summary: e.summary })),
      planMeta: planMeta || undefined,
      budgetPlan: budgetPlan
        ? {
            ...budgetPlan,
            totalLoggedHours,
            totalAvailableHours:
              budgetPlan.regularDays * budgetPlan.regularHours +
              budgetPlan.rechargeDays * budgetPlan.rechargeHours,
          }
        : undefined,
      isRechargeDayToday: isRechargeToday,
      rechargeDates: rechargeDates.slice(0, 16),
      habitSummary: habitStats
        ? {
            totalHabits: habitStats.totalHabits,
            doneToday: habitStats.doneToday,
            totalDone: habitStats.totalDone,
            activeBoxes: habitStats.activeBoxes,
            scorePct: habitStats.scorePct,
            greenZoneMin: habitStats.greenZoneMin,
          }
        : undefined,
      weeklyPlans: weeklyPlans.slice(0, 12).map((w) => ({
        label: w.label,
        targetHours: w.targetHours,
        habitTarget: w.habitTarget,
        done: w.done,
      })),
      scheduledTasksToday: scheduledTasks
        .filter((t) => t.date === selectedDate)
        .slice(0, 12)
        .map((t) => ({
          slot: t.slot,
          title: t.title,
          hours: t.hours,
          done: t.done,
          isRest: t.isRest,
        })),
      chaptersWithUnits: state.chapters
        .filter((c) => c.status !== 'Done' && (c.planGroup || c.totalUnits || c.plannedHours || c.weekTag))
        .slice(0, 12)
        .map((c) => ({
          title: c.title,
          subject: c.subject,
          planGroup: c.planGroup,
          completedUnits: c.completedUnits ?? 0,
          totalUnits: c.totalUnits,
          plannedHours: c.plannedHours,
          weekTag: c.weekTag,
        })),
    };

    try {
      const resp = await fetch('/api/ai/catchup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot: snapshotPayload }),
      });
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : null;
      if (!resp.ok || !data) {
        throw new Error(data?.error || 'Could not generate catch-up briefing right now.');
      }

      const nextSnapshot: CatchUpSnapshot = {
        generatedAt: new Date().toISOString(),
        paceStatus: data.paceStatus || 'on_track',
        paceLabel: data.paceLabel || 'On Track',
        paceScore: typeof data.paceScore === 'number' ? data.paceScore : 50,
        headline: data.headline || 'Catch-up check complete.',
        whereYouAreNow: data.whereYouAreNow || '',
        paceReason: data.paceReason || '',
        nextMoves: Array.isArray(data.nextMoves) ? data.nextMoves : [],
        riskAlerts: Array.isArray(data.riskAlerts) ? data.riskAlerts : [],
        metrics,
      };
      setLastCatchUp(nextSnapshot);
      showToast(`Pace check ready: ${nextSnapshot.paceLabel}`, 'success');
    } catch (err) {
      setCatchUpError(err instanceof Error ? err.message : 'Catch-up check failed.');
    } finally {
      setCatchUpBusy(false);
    }
  };

  return (
    <div className="space-y-5 animate-soft-in">
      {/* Top Heading + Timeframe Pills + One-Click AI Actions */}
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="pr-heading text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
            {ws.navLabels.overview || 'Overview'}
          </h1>
          <p className="mt-0.5 text-xs text-ink-muted">
            {formatReadableDate(selectedDate)}
            {ws.profileTag ? ` · ${ws.profileTag}` : ''}
            {isRechargeToday && (
              <span className="font-semibold text-boards"> · Recharge day ○</span>
            )}
          </p>
          {(planMeta?.monthLabel || planMeta?.goal || planMeta?.motto) && (
            <p className="mt-1 text-xs text-ink-secondary">
              {[planMeta.monthLabel, planMeta.goal].filter(Boolean).join(' · ')}
              {planMeta.motto ? (
                <span className="text-ink-muted">
                  {planMeta.monthLabel || planMeta.goal ? ' — ' : ''}
                  <em>“{planMeta.motto}”</em>
                </span>
              ) : null}
            </p>
          )}
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div
            className="grid grid-cols-3 gap-1 sm:flex sm:items-center"
            role="group"
            aria-label="Progress view"
          >
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'week', label: 'Week' },
                { id: 'roadmap', label: 'Roadmap' },
              ] as const
            ).map((opt) => {
              const active = timeframe === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setTimeframe(opt.id);
                    setHoveredKey(null);
                  }}
                  className={`pr-pill min-h-[38px] px-3 py-1.5 text-center text-xs font-medium transition-colors whitespace-nowrap cursor-pointer sm:min-h-0 sm:px-3.5 ${
                    active
                      ? 'bg-primary font-semibold text-primary-ink'
                      : 'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1.5 sm:pl-2 sm:border-l sm:border-line/80">
            <button
              type="button"
              onClick={() => setPlanImportOpen(true)}
              className="pr-pill inline-flex min-h-[38px] items-center justify-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-muted whitespace-nowrap cursor-pointer sm:min-h-0"
            >
              <Upload className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
              <span>Import Plan</span>
            </button>

            <button
              type="button"
              disabled={catchUpBusy}
              onClick={() => void handleRunCatchUp()}
              className="pr-pill inline-flex min-h-[38px] items-center justify-center gap-1.5 bg-primary px-4 py-1.5 text-xs font-semibold text-primary-ink transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap cursor-pointer sm:min-h-0"
            >
              {catchUpBusy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Checking…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Catch Up</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Adaptive Quick Start (shows user's most-used tracks or universal defaults, dismissible) */}
      {!quickStartHidden &&
        state.chapters.length === 0 &&
        goals.length === 0 &&
        !planMeta &&
        dayTotals.totalStudyMin === 0 && (
          <section
            aria-label="Quick start"
            className="pr-panel relative flex flex-col gap-3.5 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="space-y-1 pr-8 lg:pr-0">
              <h2 className="pr-heading-sm text-sm font-bold text-ink">
                Set up your workspace
              </h2>
              <p className="text-xs text-ink-secondary">
                Pick what you’re using this for, choose any track, or import your own plan. Everything stays blank and private.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {quickProfiles.map((bp) => (
                <button
                  key={bp.id}
                  type="button"
                  onClick={() => handleQuickApplyProfile(bp.id)}
                  title={bp.name}
                  className="pr-pill min-h-[38px] border border-line bg-canvas px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-muted cursor-pointer sm:min-h-[36px]"
                >
                  {quickShortNames[bp.id] || bp.name}
                </button>
              ))}

              <div ref={trackMenuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={trackMenuOpen}
                  onClick={() => setTrackMenuOpen((v) => !v)}
                  className="pr-pill inline-flex min-h-[38px] items-center gap-1 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-muted cursor-pointer sm:min-h-[36px]"
                >
                  <span>More tracks</span>
                  <ChevronDown className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
                </button>

                {trackMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Choose a starter track"
                    className="pr-panel absolute left-0 top-full z-30 mt-2 max-h-80 w-64 overflow-y-auto p-2 shadow-xl animate-soft-in sm:left-auto sm:right-0"
                  >
                    {groupedBlueprints.map(([category, items]) => (
                      <div key={category} className="py-1 first:pt-0 last:pb-0">
                        <p className="px-2.5 py-1 text-[11px] font-medium text-ink-muted">
                          {category}
                        </p>
                        {items.map((bp) => (
                          <button
                            key={bp.id}
                            type="button"
                            role="menuitem"
                            onClick={() => handleQuickApplyProfile(bp.id)}
                            className="flex w-full flex-col rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-surface-muted cursor-pointer"
                          >
                            <span className="text-xs font-semibold text-ink">{bp.name}</span>
                            <span className="text-[11px] text-ink-muted">{bp.tagline}</span>
                          </button>
                        ))}
                      </div>
                    ))}
                    <div className="mt-1 border-t border-line pt-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTrackMenuOpen(false);
                          setActiveTab('customize');
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                      >
                        <span>Open Customize</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setPlanImportOpen(true)}
                className="pr-pill inline-flex min-h-[38px] items-center gap-1.5 bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition-opacity hover:opacity-90 cursor-pointer sm:min-h-[36px]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Import Plan
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setQuickStartDismissed(true);
                setQuickStartHidden(true);
              }}
              aria-label="Dismiss quick start"
              title="Hide quick start"
              className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer lg:static lg:ml-1 lg:shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </section>
        )}

      {/* Row 1: 4 Minimalist KPI Cards (first card = matte charcoal hero card) */}
      <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 sm:gap-3.5 lg:grid-cols-4 lg:gap-4">
        <button
          type="button"
          onClick={activeSummary.chartAction}
          className="pr-panel hud-peos-card px-3.5 py-3.5 text-left cursor-pointer sm:px-5 sm:py-4"
        >
          <span className="pr-kpi-label block text-xs font-medium text-ink-muted">
            Completed
          </span>
          <span className="pr-kpi-value mt-1 block text-xl font-bold tracking-tight tabular-nums text-ink sm:mt-1.5 sm:text-[28px]">
            {activeSummary.doneLabel}
          </span>
          <p className="pr-kpi-detail mt-1 truncate text-[11px] font-medium text-recovery sm:mt-1.5 sm:text-xs">
            ↗ {activeSummary.doneSub}
          </p>
        </button>

        <button
          type="button"
          onClick={activeSummary.chartAction}
          className="pr-panel hud-peos-card px-3.5 py-3.5 text-left cursor-pointer sm:px-5 sm:py-4"
        >
          <span className="pr-kpi-label block text-xs font-medium text-ink-muted">
            Remaining
          </span>
          <span className="pr-kpi-value mt-1 block text-xl font-bold tracking-tight tabular-nums text-ink sm:mt-1.5 sm:text-[28px]">
            {activeSummary.remLabel}
          </span>
          <p className="pr-kpi-detail mt-1 truncate text-[11px] font-medium text-ink-secondary sm:mt-1.5 sm:text-xs">
            {activeSummary.remSub}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedDate(todayKey);
            setActiveTab('today');
          }}
          className="pr-panel hud-peos-card px-3.5 py-3.5 text-left cursor-pointer sm:px-5 sm:py-4"
        >
          <span className="pr-kpi-label block text-xs font-medium text-ink-muted">
            Focus Streak
          </span>
          <span className="pr-kpi-value mt-1 block text-xl font-bold tracking-tight tabular-nums text-ink sm:mt-1.5 sm:text-[28px]">
            {streak} {streak === 1 ? 'day' : 'days'}
          </span>
          <p className="pr-kpi-detail mt-1 truncate text-[11px] font-medium text-ink-secondary sm:mt-1.5 sm:text-xs">
            {last14Hit}/14 days hit recently
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('tests')}
          className="pr-panel hud-peos-card px-3.5 py-3.5 text-left cursor-pointer sm:px-5 sm:py-4"
        >
          <span className="pr-kpi-label block text-xs font-medium text-ink-muted">
            Open Reviews
          </span>
          <span className="pr-kpi-value mt-1 block text-xl font-bold tracking-tight tabular-nums text-ink sm:mt-1.5 sm:text-[28px]">
            {openErrorsCount}
          </span>
          <p className="pr-kpi-detail mt-1 truncate text-[11px] font-medium text-ink-secondary sm:mt-1.5 sm:text-xs">
            {nextTest
              ? `Next ${ws.milestoneLabel}: ${nextTest.days === 0 ? 'Today' : `${nextTest.days}d`}`
              : `${ws.errorLogTitle}`}
          </p>
        </button>
      </section>

      {/* One-Click AI Catch-Up Error Alert */}
      {catchUpError && (
        <div
          role="alert"
          className="pr-panel flex items-center justify-between gap-3 border border-alert/35 bg-alert-soft px-4 py-3 text-xs text-alert"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{catchUpError}</span>
          </div>
          <button
            type="button"
            onClick={() => setCatchUpError(null)}
            aria-label="Dismiss message"
            className="shrink-0 rounded-full p-1 hover:bg-alert/10 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* One-Click AI Catch-Up & Pace Verdict Card */}
      {lastCatchUp && (
        <section
          aria-label="AI Catch-Up and Pace Check"
          className="pr-panel p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3.5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`pr-pill inline-flex items-center gap-1.5 px-3 py-0.5 text-[11px] font-semibold ${
                    lastCatchUp.paceStatus === 'ahead' || lastCatchUp.paceStatus === 'on_track'
                      ? 'bg-primary text-primary-ink'
                      : lastCatchUp.paceStatus === 'slightly_behind'
                        ? 'bg-boards-soft text-boards'
                        : 'bg-alert-soft text-alert'
                  }`}
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>{lastCatchUp.paceLabel}</span>
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                  Pace {lastCatchUp.paceScore}/100
                </span>
                <span className="text-[11px] text-ink-muted">
                  Updated {new Date(lastCatchUp.generatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                </span>
              </div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                {lastCatchUp.headline}
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={catchUpBusy}
                onClick={() => void handleRunCatchUp()}
                className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${catchUpBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setLastCatchUp(undefined)}
                aria-label="Hide catch-up summary"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface-muted text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.25fr_1fr]">
            <div className="space-y-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Where you are now
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink">
                  {lastCatchUp.whereYouAreNow}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Am I on the right pace?
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  {lastCatchUp.paceReason}
                </p>
              </div>
              {lastCatchUp.riskAlerts.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {lastCatchUp.riskAlerts.map((alertText, i) => (
                    <span
                      key={i}
                      className="pr-pill inline-flex items-center gap-1.5 bg-boards-soft px-3 py-1 text-[11px] font-medium text-boards"
                    >
                      <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{alertText}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {lastCatchUp.nextMoves.length > 0 && (
              <div className="rounded-2xl bg-surface-muted/55 p-4 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Best next moves
                </p>
                <ol className="space-y-2">
                  {lastCatchUp.nextMoves.map((move, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-xs text-ink">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-ink tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="leading-snug pt-0.5">{move}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Row 2: Two Clean Graph Panels (Stacked Bar Chart + Donut Ring Breakdown) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-[1.55fr_1fr]">
        {/* Left Graph: Done vs Remaining Stacked Rounded Bar Chart */}
        <article className="pr-panel flex flex-col justify-between p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                {activeSummary.title}
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted min-h-[18px]">
                {hoveredDatum ? (
                  <span className="text-ink font-medium tabular-nums">
                    {hoveredDatum.hint || hoveredDatum.label}:{' '}
                    {fmtVal(hoveredDatum.done, hoveredDatum.unit)} done ·{' '}
                    {fmtVal(hoveredDatum.remaining, hoveredDatum.unit)} remaining
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-3.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: 'var(--accent-primary)' }}
                        aria-hidden="true"
                      />
                      Done
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: 'var(--border-subtle)' }}
                        aria-hidden="true"
                      />
                      Remaining
                    </span>
                  </span>
                )}
              </p>
            </div>

            <button
              type="button"
              onClick={activeSummary.chartAction}
              aria-label={activeSummary.chartActionLabel}
              title={activeSummary.chartActionLabel}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface-muted text-ink-secondary transition-colors hover:bg-primary hover:text-primary-ink cursor-pointer"
            >
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {activeSummary.bars.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-xs text-ink-muted">
              Add items to see your progress graph.
            </div>
          ) : (
            <div className="mt-6 flex items-end gap-2 sm:gap-3 h-56">
              {/* Minimal Y-axis ticks */}
              <div className="flex h-[188px] flex-col justify-between pb-6 text-right font-mono text-[10px] tabular-nums text-ink-muted shrink-0 w-7">
                <span>{fmtVal(maxTotal, activeSummary.bars[0].unit)}</span>
                <span>{fmtVal(maxTotal / 2, activeSummary.bars[0].unit)}</span>
                <span>0</span>
              </div>

              {/* Stacked Rounded Bars (horizontally scrollable on narrow screens when crowded) */}
              <div className="pr-scroll-x flex flex-1 items-end justify-around gap-2 sm:gap-4 h-full">
                {activeSummary.bars.map((bar) => {
                  const total = bar.done + bar.remaining;
                  const totalHeightPct = Math.max(8, (total / maxTotal) * 100);
                  const doneSharePct = total > 0 ? Math.min(100, (bar.done / total) * 100) : 0;
                  const remSharePct = Math.max(0, 100 - doneSharePct);
                  const isHovered = hoveredKey === bar.key;

                  return (
                    <button
                      key={bar.key}
                      type="button"
                      onMouseEnter={() => setHoveredKey(bar.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onFocus={() => setHoveredKey(bar.key)}
                      onBlur={() => setHoveredKey(null)}
                      onClick={() => {
                        if (timeframe === 'week') {
                          setSelectedDate(bar.key);
                          setActiveTab('today');
                        } else if (timeframe === 'today') {
                          setActiveTab('today');
                        } else {
                          setActiveTab('syllabus');
                        }
                      }}
                      className="group flex flex-1 min-w-[36px] max-w-[54px] flex-col items-center justify-end gap-2 h-full cursor-pointer"
                      aria-label={`${bar.hint || bar.label}: ${fmtVal(bar.done, bar.unit)} done, ${fmtVal(bar.remaining, bar.unit)} remaining`}
                    >
                      <div className="relative flex w-full flex-col justify-end h-[188px]">
                        <div
                          style={{ height: `${totalHeightPct}%` }}
                          className={`relative w-full overflow-hidden rounded-[12px] transition-transform duration-150 ${
                            isHovered ? 'scale-[1.04]' : ''
                          }`}
                        >
                          {/* Remaining background track */}
                          <div
                            className="absolute inset-0"
                            style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                          />
                          {/* Done fill anchored to bottom */}
                          {doneSharePct > 0 && (
                            <div
                              style={{
                                height: `${doneSharePct}%`,
                                backgroundColor: isHovered
                                  ? 'var(--accent-primary-hover)'
                                  : 'var(--accent-primary)',
                              }}
                              className={`absolute bottom-0 left-0 right-0 transition-all duration-300 ${
                                remSharePct > 6 ? 'rounded-t-[6px]' : ''
                              }`}
                            />
                          )}
                        </div>
                      </div>
                      <span
                        className={`text-[10.5px] sm:text-[11px] truncate max-w-full transition-colors ${
                          isHovered ? 'font-semibold text-ink' : 'font-medium text-ink-muted'
                        }`}
                      >
                        {bar.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </article>

        {/* Right Graph: Overall Completion Donut Ring + Clean Breakdown */}
        <article className="pr-panel flex flex-col justify-between p-5 sm:p-6 gap-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                Completion
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                {activeSummary.ringDoneText} · {activeSummary.ringRemText}
              </p>
            </div>
            <span className="text-xs font-medium text-recovery">
              {activeSummary.pct}%
            </span>
          </div>

          <div className="flex items-center justify-center py-1">
            <div
              className="relative inline-flex h-[156px] w-[156px] items-center justify-center"
              role="img"
              aria-label={`Overall completion: ${activeSummary.pct} percent`}
            >
              <svg className="h-[156px] w-[156px] -rotate-90" viewBox="0 0 156 156">
                <circle
                  cx="78"
                  cy="78"
                  r={ringR}
                  fill="none"
                  stroke="var(--bg-surface-muted)"
                  strokeWidth="14"
                />
                <circle
                  cx="78"
                  cy="78"
                  r={ringR}
                  fill="none"
                  stroke="var(--accent-primary)"
                  strokeWidth="14"
                  strokeLinecap="round"
                  strokeDasharray={ringC}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset] duration-300"
                />
              </svg>
              <div className="absolute flex flex-col items-center justify-center text-center">
                <span className="text-3xl font-bold tracking-tight tabular-nums text-ink">
                  {activeSummary.pct}%
                </span>
                <span className="mt-0.5 text-[11px] font-medium text-ink-muted">
                  Done
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-line pt-4">
            {breakdownItems.map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-ink-secondary truncate">
                    {item.label}
                  </span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-ink">
                    {item.count}
                    {'suffix' in item ? item.suffix : ''}
                  </span>
                </div>
                <div className="pr-progress-track h-1.5 w-full">
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, item.pct))}%`,
                      backgroundColor: item.color,
                    }}
                    className="h-full rounded-full transition-[width] duration-300"
                  />
                </div>
              </div>
            ))}
          </div>
        </article>
      </section>

      {/* Row 2.25: Plan Budget & Habit Score (shown only when user has configured either) */}
      {(budgetPlan || habitStats) && (
        <section
          aria-label="Plan budget and habit score"
          className={`grid grid-cols-1 gap-4 ${
            budgetPlan && habitStats ? 'lg:grid-cols-2' : ''
          }`}
        >
          {budgetPlan && (
            <article className="pr-panel p-5 sm:p-6 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="pr-heading-sm text-base font-bold text-ink">
                    Plan Hour Budget
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                    {fmtVal(totalLoggedHours, 'h')} logged of {fmtVal(budgetPlan.plannedHours, 'h')} planned
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditingPlanBudget((v) => !v)}
                    aria-label="Edit plan header and budget"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface-muted text-ink-muted hover:text-ink transition-colors cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <span className="font-mono text-sm font-bold tabular-nums text-ink">
                    {budgetPlan.plannedHours > 0
                      ? Math.min(100, Math.round((totalLoggedHours / budgetPlan.plannedHours) * 100))
                      : 0}
                    %
                  </span>
                </div>
              </div>

              <div className="pr-progress-track h-1.5 w-full">
                <div
                  style={{
                    width: `${
                      budgetPlan.plannedHours > 0
                        ? Math.min(100, Math.round((totalLoggedHours / budgetPlan.plannedHours) * 100))
                        : 0
                    }%`,
                    backgroundColor: 'var(--accent-primary)',
                  }}
                  className="h-full rounded-full transition-[width] duration-300"
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary tabular-nums">
                <span>
                  Regular: <strong className="font-semibold text-ink">{budgetPlan.regularDays} × {fmtVal(budgetPlan.regularHours, 'h')}</strong>
                </span>
                <span>
                  Recharge: <strong className="font-semibold text-ink">{budgetPlan.rechargeDays} × {fmtVal(budgetPlan.rechargeHours, 'h')}</strong>
                </span>
                <span>
                  Buffer: <strong className="font-semibold text-ink">{fmtVal(budgetPlan.bufferHours, 'h')}</strong>
                </span>
                {typeof budgetPlan.coreHours === 'number' && budgetPlan.coreHours > 0 && (
                  <span>
                    Core: <strong className="font-semibold text-ink">{fmtVal(budgetPlan.coreHours, 'h')}</strong>
                  </span>
                )}
                {typeof budgetPlan.bonusHours === 'number' && budgetPlan.bonusHours > 0 && (
                  <span>
                    Bonus: <strong className="font-semibold text-ink">{fmtVal(budgetPlan.bonusHours, 'h')}</strong>
                  </span>
                )}
              </div>
            </article>
          )}

          {habitStats && (
            <article className="pr-panel p-5 sm:p-6 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="pr-heading-sm text-base font-bold text-ink">
                    Habit Score
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                    {habitStats.totalDone} ✓ of {habitStats.activeBoxes || 0} active boxes
                  </p>
                </div>
                <span className="font-mono text-sm font-bold tabular-nums text-ink">
                  {habitStats.scorePct}%
                </span>
              </div>

              <div className="pr-progress-track h-1.5 w-full">
                <div
                  style={{
                    width: `${habitStats.scorePct}%`,
                    backgroundColor: 'var(--accent-primary)',
                  }}
                  className="h-full rounded-full transition-[width] duration-300"
                />
              </div>

              <div className="grid grid-cols-7 gap-1.5 pt-0.5" aria-label="This week habit activity">
                {habitStats.weekStrip.map((day) => {
                  const isSel = day.key === selectedDate;
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => {
                        setSelectedDate(day.key);
                        setActiveTab('today');
                      }}
                      title={`${formatReadableDate(day.key)}: ${day.done}/${habitStats.totalHabits}${day.isRest ? ' (Recharge day)' : ''}`}
                      className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border py-1.5 text-[10px] transition-colors cursor-pointer sm:min-h-0 ${
                        day.inGreen
                          ? 'border-primary bg-primary text-primary-ink'
                          : day.isRest
                            ? 'border-boards/40 bg-boards-soft text-boards'
                            : isSel
                              ? 'border-line-strong bg-surface-muted text-ink'
                              : 'border-line bg-canvas/50 text-ink-muted hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      <span className="font-medium leading-none">{day.label}</span>
                      <span className="font-mono font-semibold tabular-nums leading-none">
                        {day.isRest && day.done === 0 ? '○' : day.done}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="text-ink-secondary tabular-nums">
                  Today <strong className="font-semibold text-ink">{habitStats.doneToday}/{habitStats.totalHabits}</strong>
                  <span aria-hidden="true"> · </span>
                  <span className={habitStats.inGreenZone ? 'font-semibold text-ink' : 'text-ink-muted'}>
                    {habitStats.inGreenZone
                      ? 'Green zone met'
                      : `Target ${habitStats.greenZoneMin}+`}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('today')}
                  className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1 text-[11px] font-medium text-ink hover:bg-surface-muted cursor-pointer"
                >
                  <span>Log Habits</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </article>
          )}
        </section>
      )}

      {editingPlanBudget && (
        <section aria-label="Edit plan settings" className="pr-panel p-5 sm:p-6">
          <PlanMetaBudgetPanel compact onDone={() => setEditingPlanBudget(false)} />
        </section>
      )}

      {/* Row 2.5: Daily / Weekly / Monthly Goals Tracker */}
      <section aria-label="Goals tracker" className="pr-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="pr-heading-sm text-base font-bold text-ink">
              Goals Progress
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
              {activeGoalsBucket.done} of {activeGoalsBucket.total} completed ({activeGoalsPct}%)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'daily', label: 'Daily' },
                { id: 'weekly', label: 'Weekly' },
                { id: 'monthly', label: 'Monthly' },
              ] as const
            ).map((h) => {
              const active = goalHorizon === h.id;
              const counts = goalCounts[h.id];
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setGoalHorizon(h.id)}
                  className={`pr-pill inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-primary font-semibold text-primary-ink'
                      : 'border border-line bg-surface text-ink-secondary hover:text-ink'
                  }`}
                >
                  <span>{h.label}</span>
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      active ? 'opacity-85' : 'text-ink-muted'
                    }`}
                  >
                    {counts.done}/{counts.total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pr-progress-track h-1.5 w-full">
          <div
            style={{ width: `${activeGoalsPct}%`, backgroundColor: 'var(--accent-primary)' }}
            className="h-full rounded-full transition-[width] duration-300"
          />
        </div>

        <form onSubmit={handleAddGoal} className="flex items-center gap-2">
          <input
            type="text"
            value={newGoalTitle}
            onChange={(e) => setNewGoalTitle(e.target.value)}
            placeholder={`Add a ${goalHorizon} goal…`}
            className="pr-control flex-1 px-3.5 py-2 text-xs text-ink placeholder:text-ink-muted"
          />
          <button
            type="submit"
            disabled={!newGoalTitle.trim()}
            className="pr-pill inline-flex items-center gap-1 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:opacity-90 disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </form>

        {activeGoalsBucket.list.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-muted/45 px-4 py-3.5 text-xs text-ink-muted">
            <span>No {goalHorizon} goals yet. Add one above or paste a whole list with AI.</span>
            <button
              type="button"
              onClick={() => setPlanImportOpen(true)}
              className="pr-pill inline-flex items-center gap-1 bg-surface px-3 py-1 text-[11px] font-semibold text-ink border border-line hover:bg-surface-muted cursor-pointer"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              <span>Import with AI</span>
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-line/60">
            {activeGoalsBucket.list.slice(0, 8).map((goal) => (
              <li
                key={goal.id}
                className="group flex items-center justify-between gap-3 py-2.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => toggleGoal(goal.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                >
                  <span
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-colors ${
                      goal.done
                        ? 'border-primary bg-primary text-primary-ink'
                        : 'border-line-strong bg-surface group-hover:border-primary'
                    }`}
                  >
                    {goal.done && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                  <span
                    className={`truncate font-medium ${
                      goal.done ? 'line-through text-ink-muted' : 'text-ink'
                    }`}
                  >
                    {goal.title}
                  </span>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  {goal.subject && (
                    <span className="pr-pill hidden sm:inline-flex bg-surface-muted px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
                      {goal.subject}
                    </span>
                  )}
                  {goal.dueDate && (
                    <span className="font-mono text-[10px] text-ink-muted tabular-nums hidden md:inline">
                      {goal.dueDate}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteGoal(goal.id)}
                    aria-label={`Delete goal ${goal.title}`}
                    className="opacity-50 hover:opacity-100 hover:text-alert p-1 cursor-pointer transition-opacity"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Row 3: Clean Remaining Items List (mirrors bottom table in Skillset inspo) */}
      <section className="pr-panel p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
          <div>
            <h2 className="pr-heading-sm text-base font-bold text-ink">
              Remaining Up Next
            </h2>
          </div>
          <button
            type="button"
            onClick={activeSummary.chartAction}
            className="pr-pill inline-flex items-center gap-1 bg-surface-muted px-3 py-1.5 text-xs font-medium text-ink hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer"
          >
            <span>View all</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {remainingRows.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm font-semibold text-ink">All caught up</p>
            <p className="mt-1 text-xs text-ink-muted">
              Nothing remaining in this view right now.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile tap-list cards */}
            <ul className="divide-y divide-line/60 sm:hidden">
              {remainingRows.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{row.title}</p>
                    <p className="mt-0.5 truncate text-xs text-ink-muted tabular-nums">
                      <span>{row.category}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono">{row.progress}</span>
                      <span aria-hidden="true"> · </span>
                      <span className={row.statusTone === 'boards' ? 'font-medium text-boards' : ''}>
                        {row.status}
                      </span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {row.secondaryAction && (
                      <button
                        type="button"
                        onClick={row.secondaryAction}
                        aria-label={`Mark ${row.title} complete`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-muted text-ink-secondary active:scale-95 hover:bg-recovery hover:text-recovery-ink cursor-pointer"
                      >
                        <Check className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={row.onAction}
                      className="pr-pill inline-flex min-h-[36px] items-center gap-1 bg-primary px-3.5 text-xs font-semibold text-primary-ink active:scale-95 whitespace-nowrap cursor-pointer"
                    >
                      {row.actionLabel === 'Start' && (
                        <Play className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{row.actionLabel}</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            {/* Tablet & Desktop table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[11px] font-medium text-ink-muted border-b border-line/70">
                    <th className="py-2.5 pr-4 font-medium">Item</th>
                    <th className="py-2.5 pr-4 font-medium">Category</th>
                    <th className="py-2.5 pr-4 font-medium hidden md:table-cell">Progress</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {remainingRows.map((row) => (
                    <tr key={row.id} className="hover:bg-surface-muted/40 transition-colors">
                      <td className="py-3 pr-4 font-semibold text-ink max-w-[260px] truncate">
                        {row.title}
                      </td>
                      <td className="py-3 pr-4 text-ink-secondary whitespace-nowrap">
                        {row.category}
                      </td>
                      <td className="py-3 pr-4 font-mono tabular-nums text-ink-secondary hidden md:table-cell whitespace-nowrap">
                        {row.progress}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            row.statusTone === 'boards' ? 'text-boards' : 'text-ink-secondary'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {row.secondaryAction && (
                            <button
                              type="button"
                              onClick={row.secondaryAction}
                              aria-label={`Mark ${row.title} complete`}
                              title="Mark complete"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface-muted text-ink-secondary hover:bg-recovery hover:text-recovery-ink transition-colors cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={row.onAction}
                            className="pr-pill inline-flex items-center gap-1 bg-primary px-3 py-1 text-[11px] font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
                          >
                            {row.actionLabel === 'Start' && (
                              <Play className="h-2.5 w-2.5" aria-hidden="true" />
                            )}
                            <span>{row.actionLabel}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
