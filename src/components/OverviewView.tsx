import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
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
import { GoalHorizon } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { WORKSPACE_BLUEPRINTS } from '../data/blueprints';
import {
  getQuickProfileIds,
  isQuickStartDismissed,
  recordProfileUsage,
  setQuickStartDismissed,
} from '../utils/profilePrefs';
import { getActiveAiInfo, runUnifiedCatchUp } from '../utils/localCatchUp';
import { HeliumCommandHead } from './HeliumCommandHead';
import { EasyStartBar } from './EasyStartBar';
import { MomentumHub } from './MomentumHub';
import { ExamCountdownRevisionPanel } from './ExamCountdownRevisionPanel';
import { subscribeWebEdge } from '../utils/webEdgeAI';
import { PlanMetaBudgetPanel } from './PlanMetaBudgetPanel';
import { WeeklyReviewPanel } from './WeeklyReviewPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { loadAgentAccessStore } from '../utils/agentAccess';
import { getDailyPlanCounts } from '../utils/planCounts';
import { getHonestPaceDisplay } from '../utils/momentum';
import {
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
    updateSettings,
    addGoal,
    toggleGoal,
    deleteGoal,
    addScheduledTask,
    setLastCatchUp,
    applyBlueprint,
    showToast,
  } = useStudy();

  const [timeframe, setTimeframe] = useState<Timeframe>('today');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [goalHorizon, setGoalHorizon] = useState<GoalHorizon>('daily');
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [hideDoneGoals, setHideDoneGoals] = useState(false);
  const goalInputRef = useRef<HTMLInputElement | null>(null);
  const [catchUpBusy, setCatchUpBusy] = useState(false);
  const [catchUpError, setCatchUpError] = useState<string | null>(null);
  const [editingPlanBudget, setEditingPlanBudget] = useState(false);
  const [quickStartHidden, setQuickStartHidden] = useState<boolean>(() => isQuickStartDismissed());
  const [quickStartUndoVisible, setQuickStartUndoVisible] = useState(false);
  const quickStartUndoTimerRef = useRef<number | null>(null);
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [pendingProfileId, setPendingProfileId] = useState<string | null>(null);
  const [quickProfileIds, setQuickProfileIds] = useState<string[]>(() =>
    getQuickProfileIds(WORKSPACE_BLUEPRINTS.map((b) => b.id), 3)
  );
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());
  const [pendingLinkedAi, setPendingLinkedAi] = useState(
    () => loadAgentAccessStore().proposals.filter((p) => p.status === 'pending').length
  );
  const trackMenuRef = useRef<HTMLDivElement | null>(null);
  const templateChooserRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const syncLinked = () =>
      setPendingLinkedAi(loadAgentAccessStore().proposals.filter((p) => p.status === 'pending').length);
    window.addEventListener('pr-agent-access-updated', syncLinked);
    window.addEventListener('storage', syncLinked);
    return () => {
      window.removeEventListener('pr-agent-access-updated', syncLinked);
      window.removeEventListener('storage', syncLinked);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (quickStartUndoTimerRef.current !== null) {
        window.clearTimeout(quickStartUndoTimerRef.current);
      }
    };
  }, []);

  const handleDismissQuickStart = () => {
    setQuickStartDismissed(true);
    setQuickStartHidden(true);
    setQuickStartUndoVisible(true);
    setTrackMenuOpen(false);
    if (quickStartUndoTimerRef.current !== null) {
      window.clearTimeout(quickStartUndoTimerRef.current);
    }
    quickStartUndoTimerRef.current = window.setTimeout(() => {
      setQuickStartUndoVisible(false);
      quickStartUndoTimerRef.current = null;
    }, 10000);
  };

  const handleUndoQuickStart = () => {
    if (quickStartUndoTimerRef.current !== null) {
      window.clearTimeout(quickStartUndoTimerRef.current);
      quickStartUndoTimerRef.current = null;
    }
    setQuickStartDismissed(false);
    setQuickStartHidden(false);
    setQuickStartUndoVisible(false);
  };

  useEffect(() => {
    const syncAi = () => setActiveAi(getActiveAiInfo());
    const syncQuickStart = () => setQuickStartHidden(isQuickStartDismissed());
    const unsubEdge = subscribeWebEdge(syncAi);
    window.addEventListener('pr-openjarvis-config-updated', syncAi);
    window.addEventListener('pr-gemini-status-updated', syncAi);
    window.addEventListener('pr-gemini-config-updated', syncAi);
    window.addEventListener('pr-privacy-prefs-updated', syncAi);
    window.addEventListener('pr-quick-start-updated', syncQuickStart);
    window.addEventListener('storage', syncAi);
    window.addEventListener('storage', syncQuickStart);
    return () => {
      unsubEdge();
      window.removeEventListener('pr-openjarvis-config-updated', syncAi);
      window.removeEventListener('pr-gemini-status-updated', syncAi);
      window.removeEventListener('pr-gemini-config-updated', syncAi);
      window.removeEventListener('pr-privacy-prefs-updated', syncAi);
      window.removeEventListener('pr-quick-start-updated', syncQuickStart);
      window.removeEventListener('storage', syncAi);
      window.removeEventListener('storage', syncQuickStart);
    };
  }, []);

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

  // "Choose a template" (e.g. from Today's Next Best Action) lands here:
  // reveal the setup strip even if it was dismissed, open the full
  // template menu, and scroll the chooser into view instead of dropping
  // the user at the top of Overview.
  useEffect(() => {
    const openTemplateChooser = (fromEvent = false) => {
      let requested = fromEvent;
      try {
        requested =
          window.sessionStorage.getItem('pr-overview-section') ===
          'template-chooser';
        if (requested) window.sessionStorage.removeItem('pr-overview-section');
      } catch {
        // Ignore restricted storage; the event path below still works.
      }
      if (!requested) return;
      setQuickStartDismissed(false);
      setQuickStartHidden(false);
      setQuickStartUndoVisible(false);
      setTrackMenuOpen(true);
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          const el = templateChooserRef.current;
          if (!el) return;
          const reduceMotion = window.matchMedia(
            '(prefers-reduced-motion: reduce)'
          ).matches;
          el.scrollIntoView({
            behavior: reduceMotion ? 'auto' : 'smooth',
            block: 'start',
          });
          el.focus({ preventScroll: true });
        }, 60);
      });
    };
    openTemplateChooser();
    const onNavigate = () => openTemplateChooser(true);
    window.addEventListener('pr-overview-navigate', onNavigate);
    return () =>
      window.removeEventListener('pr-overview-navigate', onNavigate);
  }, []);

  const hasMeaningfulData =
    state.chapters.length > 0 ||
    state.errorLog.length > 0 ||
    (state.goals?.length ?? 0) > 0 ||
    (state.scheduledTasks?.length ?? 0) > 0 ||
    Object.keys(state.dailyLogs).length > 1;

  // True first run: guide one setup path instead of zero-value cards.
  const isFirstRun = !state.onboardingTemplateId && !hasMeaningfulData;

  const applyProfileNow = (profileId: string) => {
    recordProfileUsage(profileId);
    setQuickProfileIds(getQuickProfileIds(WORKSPACE_BLUEPRINTS.map((b) => b.id), 3));
    setTrackMenuOpen(false);
    setPendingProfileId(null);
    applyBlueprint(profileId);
  };

  const handleQuickApplyProfile = (profileId: string) => {
    // Templates replace the workspace, so confirm when there is data to lose.
    if (hasMeaningfulData) {
      setTrackMenuOpen(false);
      setPendingProfileId(profileId);
      return;
    }
    applyProfileNow(profileId);
  };

  const quickShortNames: Record<string, string> = {
    'school-junior': 'Class 1–5',
    'school-middle': 'School student',
    'jee-prep': 'JEE student',
    'neet-prep': 'NEET',
    'class-11-12': 'Class 11–12',
    'college-higher': 'College',
    'skilled-worker': 'Professional',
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
  // Same count source as Today/Easy Start/Momentum (focus blocks only,
  // canonical study minutes, rest tasks excluded).
  const planCounts = useMemo(
    () => getDailyPlanCounts(state, selectedDate, activeLog),
    [state, selectedDate, activeLog]
  );
  // Starter focus blocks are already a real plan, even before a template
  // is chosen: the strip is then an optional switch, not a first step,
  // and the numbered setup steps would contradict the visible plan.
  const hasExistingPlan = planCounts.focusTotal > 0;
  const showQuickStartSteps = isFirstRun && !hasExistingPlan;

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

  const dailyTargetHrs = planCounts.targetMin / 60;

  // Weekly totals
  const weekKeys = useMemo(() => getWeekDateKeys(selectedDate), [selectedDate]);
  const weeklyData = useMemo(() => {
    let totalDoneMin = 0;
    const days = weekKeys.map((key) => {
      const dt = new Date(`${key}T12:00:00`);
      const dayLabel = dt.toLocaleDateString(undefined, { weekday: 'short' });
      const mins = getDailyPlanCounts(state, key).doneMin;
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
  }, [weekKeys, state, dailyTargetHrs]);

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
    for (const dateKey of Object.keys(state.dailyLogs)) {
      if (start && end && (dateKey < start || dateKey > end)) continue;
      totalMin += getDailyPlanCounts(state, dateKey).doneMin;
    }
    return Math.round((totalMin / 60) * 10) / 10;
  }, [state, planMeta?.startDate, planMeta?.endDate]);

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
      const doneHrs = planCounts.doneMin / 60;
      const remHrs = Math.max(0, dailyTargetHrs - doneHrs);
      const pct = planCounts.pct;
      return {
        title: 'Today’s Progress',
        doneLabel: formatMinutesAsClock(planCounts.doneMin),
        doneSub: `${pct}% of ${fmtVal(dailyTargetHrs, 'h')} goal`,
        remLabel: fmtVal(remHrs, 'h'),
        remSub: `${planCounts.focusLeft} focus block${planCounts.focusLeft === 1 ? '' : 's'} left`,
        pct,
        ringDoneText: `${formatMinutesAsClock(planCounts.doneMin)} done`,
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
    planCounts,
    dailyTargetHrs,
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

  const phaseOverview = useMemo(() => {
    const bridge = state.chapters.filter((c) => c.classLevel === 11 && c.isBridge);
    const bridgeDone = bridge.filter((c) => c.status === 'Done').length;
    const main = state.chapters.filter((c) => c.classLevel === 12);
    const mainDone = main.filter((c) => c.status === 'Done').length;
    const ms = state.phase3Milestones;
    const msDone = ms.filter((m) => m.done).length;

    return state.settings.phaseCards.map((card) => {
      const done =
        card.phase === 1 ? bridgeDone : card.phase === 2 ? mainDone : msDone;
      const total =
        card.phase === 1 ? bridge.length : card.phase === 2 ? main.length : ms.length;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      const countText =
        card.phase === 1
          ? `${done}/${total} ${ws.bridgeTagLabel.toLowerCase()}`
          : card.phase === 2
            ? `${done}/${total} ${ws.groupBLabel.toLowerCase()}`
            : `${done}/${total} milestones`;
      return {
        ...card,
        done,
        total,
        pct,
        countText,
        isActive: state.settings.activePhase === card.phase,
      };
    });
  }, [
    state.settings.phaseCards,
    state.settings.activePhase,
    state.chapters,
    state.phase3Milestones,
    ws.bridgeTagLabel,
    ws.groupBLabel,
  ]);

  const activePhaseCard =
    phaseOverview.find((p) => p.isActive) || phaseOverview[0] || null;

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
          // Honest completion: marking done never invents minutes.
          // minutesLogged is left untouched; with 0 logged we prompt
          // for the actual minutes instead of crediting the target.
          secondaryAction: () => {
            updateBlock(selectedDate, b.id, { completed: true });
            if (log.minutesLogged === 0) {
              showToast(
                `Marked “${b.title}” complete with 0 minutes logged — add your actual minutes so progress stays honest.`,
                'info',
                { label: 'Add minutes', onClick: () => setActiveTab('today') }
              );
            }
          },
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
    showToast,
  ]);

  // True open count for the Up Next header; remainingRows is capped at 6
  // for display, so its length alone understated the plan.
  const remainingOpenCount =
    timeframe === 'roadmap' ? roadmapStats.remaining : planCounts.focusLeft;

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
  const visibleGoals = useMemo(
    () =>
      hideDoneGoals
        ? activeGoalsBucket.list.filter((g) => !g.done)
        : activeGoalsBucket.list,
    [activeGoalsBucket.list, hideDoneGoals]
  );
  const todayScheduledTitles = useMemo(() => {
    const set = new Set<string>();
    for (const task of scheduledTasks) {
      if (task.date === selectedDate) {
        set.add(task.title.trim().toLowerCase());
      }
    }
    return set;
  }, [scheduledTasks, selectedDate]);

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

  const handleSendGoalToToday = (title: string, subject?: string) => {
    const key = title.trim().toLowerCase();
    if (todayScheduledTitles.has(key)) {
      setActiveTab('today');
      return;
    }
    addScheduledTask({
      date: selectedDate,
      slot: subject?.trim() || 'Goal',
      title: title.trim(),
      done: false,
    });
    showToast('Added to Today.', 'success');
  };

  const handleClearDoneGoals = () => {
    const doneList = activeGoalsBucket.list.filter((g) => g.done);
    if (doneList.length === 0) return;
    doneList.forEach((g) => deleteGoal(g.id));
    showToast(
      `Cleared ${doneList.length} completed goal${doneList.length === 1 ? '' : 's'}.`,
      'info'
    );
  };

  const handleFocusAddGoal = () => {
    goalInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => goalInputRef.current?.focus(), 180);
  };

  const handleRunCatchUp = async () => {
    if (catchUpBusy) return;
    setCatchUpBusy(true);
    setCatchUpError(null);

    const todayHoursDone = Math.round((planCounts.doneMin / 60) * 10) / 10;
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
      const nextSnapshot = await runUnifiedCatchUp(snapshotPayload);
      setLastCatchUp(nextSnapshot);
      showToast(
        `Pace check ready (${nextSnapshot.engineLabel || activeAi.shortLabel}): ${getHonestPaceDisplay(nextSnapshot).label}`,
        'success'
      );
    } catch (err) {
      setCatchUpError(err instanceof Error ? err.message : 'Catch-up check failed.');
    } finally {
      setCatchUpBusy(false);
    }
  };

  return (
    <div className="space-y-5 animate-soft-in sm:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-0.5">
        <h1 className="pr-heading text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
          {ws.navLabels.overview || 'Overview'}
        </h1>
        <p className="pb-1 text-xs text-ink-muted">
          {formatReadableDate(selectedDate)}
          {ws.profileTag ? ` · ${ws.profileTag}` : ''}
          {isRechargeToday ? ' · Recharge day' : ''}
        </p>
      </header>

      {pendingLinkedAi > 0 && (
        <button
          type="button"
          onClick={() => {
            try {
              window.sessionStorage.setItem('pr-customize-section', 'privacy');
            } catch {
              // Ignore storage restrictions
            }
            setActiveTab('customize');
            window.dispatchEvent(new Event('pr-customize-navigate'));
          }}
          className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-muted/60 px-4 py-3 text-left cursor-pointer"
        >
          <span className="text-xs font-semibold text-ink">
            {`${pendingLinkedAi} linked-AI proposal${pendingLinkedAi === 1 ? '' : 's'} waiting for your approval`}
          </span>{' '}
          <span className="inline-flex items-center gap-1 text-xs font-bold text-primary">
            Review in Privacy <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      )}

      {/* One-tap entry first: a lazy or low-energy user can begin before
          reading anything else. Targets remain visible inside the bar. */}
      <EasyStartBar />

      {/* Personal Assistant command head: central, right after the
          one-tap start and before progress/metrics. */}
      <HeliumCommandHead
        onOpenAiEngines={() => {
          try {
            window.sessionStorage.setItem('pr-ai-section', 'openjarvis');
          } catch {
            // Ignore
          }
          setActiveTab('ai');
          window.dispatchEvent(new Event('pr-ai-navigate'));
        }}
      />

      {/* Top Heading + Segmented View Switcher + Primary Actions */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="pr-heading text-xl font-semibold tracking-[-0.025em] text-ink sm:text-2xl">
            Progress
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted">
            {quickStartHidden && !quickStartUndoVisible && (
              <button
                type="button"
                onClick={handleUndoQuickStart}
                className="font-medium text-ink-secondary underline-offset-4 hover:text-ink hover:underline cursor-pointer"
              >
                {'Show setup'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                try {
                  window.sessionStorage.setItem('pr-customize-section', 'files');
                } catch {
                  // Ignore storage restrictions
                }
                setActiveTab('customize');
              }}
              className="font-medium text-ink-secondary underline-offset-4 hover:text-ink hover:underline cursor-pointer"
            >
              {'Month files'}
            </button>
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

        <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div
            className="pr-segmented grid grid-cols-3 gap-0.5 rounded-full p-1 sm:flex sm:items-center"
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
                  className={`pr-pill min-h-[44px] px-3 py-1 text-center text-xs transition-all duration-150 whitespace-nowrap cursor-pointer sm:px-3.5 ${
                    active
                      ? 'bg-surface font-semibold text-ink shadow-xs'
                      : 'font-medium text-ink-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={catchUpBusy}
              onClick={() => void handleRunCatchUp()}
              title={`Check your pace using ${activeAi.label}`}
              className="pr-pill inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-1.5 bg-primary px-4.5 py-1.5 text-xs font-semibold text-primary-ink shadow-xs transition-all hover:bg-primary-hover active:scale-[0.985] disabled:opacity-60 whitespace-nowrap cursor-pointer"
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
                  {activeAi.provider === 'gemini' && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        activeAi.ready ? 'bg-recovery' : 'bg-boards'
                      }`}
                    />
                  )}
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Inline Undo Bar immediately after removing Quick Start */}
      {quickStartUndoVisible && quickStartHidden && (
        <div
          role="status"
          aria-live="polite"
          className="pr-card flex flex-wrap items-center justify-between gap-2 bg-surface px-4 py-2.5 text-xs animate-soft-in"
        >
          <span className="text-ink-secondary">Setup card removed.</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndoQuickStart}
              className="pr-btn-radius inline-flex min-h-[44px] items-center gap-1 border border-line bg-canvas px-3 py-1 text-xs font-semibold text-ink transition-colors hover:border-line-strong hover:bg-surface-muted cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={() => setQuickStartUndoVisible(false)}
              aria-label="Close undo bar"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Calm Compact Setup Strip (removable & undoable, zero duplicate primary buttons) */}
      {!quickStartHidden && (
        <section
          ref={templateChooserRef}
          id="template-chooser"
          tabIndex={-1}
          aria-label={
            hasExistingPlan
              ? 'Optional: switch template'
              : 'Quick start: choose a template'
          }
          className="pr-panel scroll-mt-24 px-4 py-3.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:px-5 sm:py-4"
        >
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-ink">
                  {hasExistingPlan
                    ? 'Optional: switch template'
                    : 'Start with a template'}
                </span>{' '}
                <span className="block text-[11px] text-ink-muted">
                  {hasExistingPlan
                    ? 'Your current plan stays until you choose one. Switching replaces subjects, focus blocks and labels.'
                    : 'Sets up subjects, focus blocks and labels. Change anything later.'}
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {quickProfiles.map((bp) => (
                  <button
                    key={bp.id}
                    type="button"
                    onClick={() => handleQuickApplyProfile(bp.id)}
                    title={bp.name}
                    className="pr-pill min-h-[44px] bg-surface-muted/75 px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer whitespace-nowrap"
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
                    className="pr-pill inline-flex min-h-[44px] items-center gap-1 px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted/70 hover:text-ink cursor-pointer"
                  >
                    <span>More templates</span>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  {trackMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Choose a starter track"
                      className="pr-panel absolute right-0 top-full z-30 mt-2 max-h-[min(18rem,60dvh)] w-[min(16rem,calc(100vw-2rem))] overflow-y-auto p-2 shadow-xl animate-soft-in sm:left-0 sm:right-auto"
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
                              className="flex min-h-[44px] w-full flex-col justify-center rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-surface-muted cursor-pointer"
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
                          className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                        >
                          <span>Manage in Customize</span>
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line/60 pt-2.5 md:border-t-0 md:pt-0 shrink-0">
              <button
                type="button"
                onClick={() => setPlanImportOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-ink-secondary transition-colors hover:text-ink cursor-pointer whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Import plan</span>
              </button>
              <button
                type="button"
                onClick={handleDismissQuickStart}
                aria-label="Hide setup bar"
                title="Hide setup bar (you can show it again anytime)"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          {showQuickStartSteps && (
            <ol className="mt-3 grid gap-2 border-t border-line/60 pt-3 text-xs text-ink-secondary sm:grid-cols-3">
              <li>
                <span className="font-semibold text-ink">1. Pick a template</span>{' '}
                <span className="block text-ink-muted">Subjects, focus blocks and labels are set up for you.</span>
              </li>
              <li>
                <span className="font-semibold text-ink">2. Check today&apos;s capacity</span>{' '}
                <span className="block text-ink-muted">
                  Then adjust sleep and planned hours so the day stays realistic.{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('today')}
                    className="inline-flex min-h-[44px] items-center font-medium text-ink underline-offset-4 hover:underline cursor-pointer"
                  >
                    Open Today
                  </button>
                </span>
              </li>
              <li>
                <span className="font-semibold text-ink">3. Assistant is ready</span>{' '}
                <span className="block text-ink-muted">
                  {activeAi.statusHint || 'Chat, plan your day, analyze videos, or run private AI.'}
                </span>
              </li>
            </ol>
          )}
        </section>
      )}

      {/* Row 1: One Lacquered Focal Hero Card + One Unified 3-Column Hairline Metric Panel */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={activeSummary.chartAction}
          aria-label={`Completed ${activeSummary.doneLabel}, ${activeSummary.doneSub}. ${activeSummary.chartActionLabel}`}
          className="pr-panel hud-peos-card flex flex-col justify-between px-6 py-6 text-left cursor-pointer"
        >
          <span className="pr-kpi-label block text-xs font-medium tracking-[0.01em]">
            Completed{activePhaseCard ? ` · ${activePhaseCard.eyebrow || `Stage ${activePhaseCard.phase}`}` : ''}
          </span>{' '}
          <span className="pr-kpi-value mt-2.5 block text-[34px] font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-[38px]">
            {activeSummary.doneLabel}
          </span>{' '}
          <span className="pr-kpi-detail mt-3 block text-xs font-medium leading-relaxed">
            ↗ {activeSummary.doneSub}
          </span>
        </button>

        <div className="pr-panel grid grid-cols-3 divide-x divide-line/65 lg:col-span-3">
          <button
            type="button"
            onClick={activeSummary.chartAction}
            aria-label={`Remaining ${activeSummary.remLabel}, ${activeSummary.remSub}. ${activeSummary.chartActionLabel}`}
            className="flex flex-col justify-between px-3 py-4 text-left transition-colors hover:bg-surface-muted/40 first:rounded-l-[var(--radius-panel)] cursor-pointer sm:px-6 sm:py-5"
          >
            <span className="block text-xs font-medium text-ink-muted">
              Remaining
            </span>{' '}
            <span className="mt-2.5 block text-2xl font-semibold leading-none tracking-[-0.025em] tabular-nums text-ink sm:text-[32px]">
              {activeSummary.remLabel}
            </span>{' '}
            <span className="mt-3 block text-[11px] font-medium leading-snug text-ink-secondary sm:text-xs">
              {activeSummary.remSub}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedDate(todayKey);
              setActiveTab('today');
            }}
            aria-label={`Focus streak: ${streak} ${streak === 1 ? 'day' : 'days'}, ${last14Hit} of the last 14 days hit`}
            className="flex flex-col justify-between px-3 py-4 text-left transition-colors hover:bg-surface-muted/35 cursor-pointer sm:px-6 sm:py-6"
          >
            <span className="block text-xs font-medium text-ink-muted">
              Focus Streak
            </span>{' '}
            <span className="mt-2.5 block text-2xl font-semibold leading-none tracking-[-0.025em] tabular-nums text-ink sm:text-[32px]">
              {streak} <span className="text-base font-medium text-ink-muted">{streak === 1 ? 'day' : 'days'}</span>
            </span>
            <span className="mt-3 block text-[11px] font-medium leading-snug text-ink-secondary sm:text-xs">
              {last14Hit}/14 days hit recently
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('tests')}
            aria-label={`Open reviews: ${openErrorsCount}`}
            className="flex flex-col justify-between px-3 py-4 text-left transition-colors hover:bg-surface-muted/35 last:rounded-r-[var(--radius-panel)] cursor-pointer sm:px-6 sm:py-6"
          >
            <span className="block text-xs font-medium text-ink-muted">
              Open Reviews
            </span>{' '}
            <span className="mt-2.5 block text-2xl font-semibold leading-none tracking-[-0.025em] tabular-nums text-ink sm:text-[32px]">
              {openErrorsCount}
            </span>{' '}
            <span className="mt-3 block text-[11px] font-medium leading-snug text-ink-secondary sm:text-xs">
              {nextTest
                ? `Next ${ws.milestoneLabel}: ${nextTest.days === 0 ? 'Today' : `${nextTest.days}d`}`
                : `${ws.errorLogTitle}`}
            </span>
          </button>
        </div>
      </section>

      {/* Momentum after Progress/metrics: comeback, time-aware assistant
          brief, rewards, and trust status. */}
      <MomentumHub />

      <ExamCountdownRevisionPanel />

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
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-alert/10 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <WeeklyReviewPanel />

      {/* Phase Overview Strip */}
      {phaseOverview.length > 0 && (
        <section
          aria-label="Phase overview"
          className="pr-panel grid grid-cols-1 divide-y divide-line/65 sm:grid-cols-3 sm:divide-x sm:divide-y-0 overflow-hidden"
        >
          {phaseOverview.map((phase) => (
            <div
              key={phase.phase}
              className={`flex flex-col justify-between gap-3 px-5 py-4 transition-colors sm:px-6 ${
                phase.isActive ? 'bg-surface-muted/35' : 'hover:bg-surface-muted/20'
              }`}
            >
              <button
                type="button"
                aria-pressed={phase.isActive}
                aria-label={`${phase.eyebrow || `Stage ${phase.phase}`}${phase.isActive ? ', active' : ''}: ${phase.title}, ${phase.pct}% complete, ${phase.countText}`}
                onClick={() => updateSettings({ activePhase: phase.phase })}
                className="w-full text-left cursor-pointer space-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-lg"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium">
                  <span className={phase.isActive ? 'text-primary' : 'text-ink-muted'}>
                    {phase.eyebrow || `Stage ${phase.phase}`}
                    {phase.isActive ? ' · Active' : ''}
                  </span>
                  <span
                    className={`tabular-nums font-semibold ${
                      phase.isActive ? 'text-ink' : 'text-ink-secondary'
                    }`}
                  >
                    {phase.pct}%
                  </span>
                </div>
                <span
                  className={`block truncate text-sm tracking-[-0.015em] ${
                    phase.isActive ? 'font-semibold text-ink' : 'font-medium text-ink-secondary'
                  }`}
                >
                  {phase.title}
                </span>
              </button>

              <div className="space-y-2">
                <div className="pr-progress-track h-1.5 w-full" role="progressbar" aria-label={`${phase.title} completion`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, phase.pct))}>
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, phase.pct))}%`,
                      backgroundColor: phase.isActive
                        ? 'var(--accent-primary)'
                        : 'var(--border-strong)',
                    }}
                    className="h-full rounded-full transition-[width] duration-300"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                  <span className="truncate tabular-nums">{phase.countText}</span>
                  <button
                    type="button"
                    onClick={() => {
                      updateSettings({ activePhase: phase.phase });
                      setActiveTab('syllabus');
                    }}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-0.5 px-2 font-medium text-ink-secondary transition-colors hover:text-ink cursor-pointer" aria-label={`Open ${phase.title} in Roadmap`}
                  >
                    <span>Open</span>
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* One-Click AI Catch-Up & Pace Verdict Card */}
      {lastCatchUp && (
        <section
          aria-label="AI Catch-Up and Pace Check"
          className="pr-panel p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3.5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span
                  className={`font-semibold ${
                    lastCatchUp.paceStatus === 'ahead' || lastCatchUp.paceStatus === 'on_track'
                      ? 'text-primary'
                      : lastCatchUp.paceStatus === 'slightly_behind'
                        ? 'text-boards'
                        : 'text-alert'
                  }`}
                >
                  {getHonestPaceDisplay(lastCatchUp).label}
                </span>{' '}
                <span aria-hidden="true" className="text-ink-muted">·</span>{' '}
                <span className="font-medium tabular-nums text-ink-secondary">
                  {getHonestPaceDisplay(lastCatchUp).scoreLabel}
                </span>{' '}
                <span aria-hidden="true" className="text-ink-muted">·</span>{' '}
                <span className="text-ink-muted">
                  {new Date(lastCatchUp.generatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  {lastCatchUp.engineLabel ? ` · ${lastCatchUp.engineLabel}` : ''}
                </span>
              </div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                {lastCatchUp.headline}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {lastCatchUp.engineLabel?.includes('unavailable') && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      window.sessionStorage.setItem('pr-ai-section', 'openjarvis');
                    } catch {
                      // Ignore
                    }
                    setActiveTab('ai');
                    window.dispatchEvent(new Event('pr-ai-navigate'));
                  }}
                  className="pr-pill inline-flex min-h-[44px] items-center gap-1 border border-boards/40 bg-boards-soft/70 px-3.5 py-1.5 text-[11px] font-semibold text-boards hover:bg-boards-soft cursor-pointer"
                >
                  <span>Assistant Setup · API key (optional) →</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('ai')}
                className="pr-pill inline-flex min-h-[44px] items-center gap-1 border border-line bg-surface px-3.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <span>Open Assistant</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={catchUpBusy}
                onClick={() => void handleRunCatchUp()}
                className="pr-pill inline-flex min-h-[44px] items-center gap-1 border border-line bg-surface px-3.5 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${catchUpBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setLastCatchUp(undefined)}
                aria-label="Hide catch-up summary"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface-muted text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-ink">
                  Where you are now
                </p>
                <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                  {lastCatchUp.whereYouAreNow}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-ink">
                  Your pace
                </p>
                <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                  {lastCatchUp.paceReason}
                </p>
              </div>
              {lastCatchUp.riskAlerts.length > 0 && (
                <ul className="space-y-1.5 border-t border-line pt-3">
                  {lastCatchUp.riskAlerts.map((alertText, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 text-xs text-boards"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{alertText}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {lastCatchUp.nextMoves.length > 0 && (
              <div className="rounded-2xl bg-surface-muted/60 p-5 space-y-3">
                <p className="text-xs font-semibold text-ink">
                  Best next steps
                </p>
                <ol className="space-y-2.5">
                  {lastCatchUp.nextMoves.map((move, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-xs text-ink">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-ink tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed pt-0.5">{move}</span>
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
                    </span>{' '}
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
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface-muted text-ink-secondary transition-colors hover:bg-primary hover:text-primary-ink cursor-pointer"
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

              {/* Stacked Rounded Bars with hairline guide grid (horizontally scrollable on narrow screens) */}
              <div className="relative min-w-0 flex-1 h-full">
                {/* Quiet horizontal hairline reference grid */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[188px] flex flex-col justify-between pb-6"
                >
                  <div className="w-full border-t border-dashed border-line/60" />
                  <div className="w-full border-t border-dashed border-line/60" />
                  <div className="w-full border-t border-line/80" />
                </div>

                <div className="pr-scroll-x relative flex items-end justify-around gap-2 sm:gap-4 h-full">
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
                          if (
                            hoveredKey !== bar.key &&
                            window.matchMedia('(hover: none)').matches
                          ) {
                            setHoveredKey(bar.key);
                            return;
                          }
                          if (timeframe === 'week') {
                            setSelectedDate(bar.key);
                            setActiveTab('today');
                          } else if (timeframe === 'today') {
                            setActiveTab('today');
                          } else {
                            setActiveTab('syllabus');
                          }
                        }}
                        className="group flex flex-1 min-w-[44px] max-w-[54px] flex-col items-center justify-end gap-2 h-full cursor-pointer"
                        aria-label={`${bar.hint || bar.label}: ${fmtVal(bar.done, bar.unit)} done, ${fmtVal(bar.remaining, bar.unit)} remaining`}
                      >
                        <div className="relative flex w-full flex-col justify-end h-[188px]">
                          <div
                            style={{ height: `${totalHeightPct}%` }}
                            className={`relative w-full overflow-hidden rounded-[12px] transition-all duration-200 ${
                              isHovered ? 'scale-[1.045]' : ''
                            }`}
                          >
                            {/* Remaining background track */}
                            <div
                              className="absolute inset-0"
                              style={{
                                backgroundColor: 'var(--bg-surface-muted)',
                                opacity: isHovered ? 0.95 : 0.78,
                              }}
                            />
                            {/* Done satin gradient fill anchored to bottom */}
                            {doneSharePct > 0 && (
                              <div
                                style={{
                                  height: `${doneSharePct}%`,
                                  backgroundImage: isHovered
                                    ? 'linear-gradient(180deg, var(--accent-primary-hover) 0%, color-mix(in srgb, var(--accent-primary) 88%, var(--accent-boards)) 100%)'
                                    : 'linear-gradient(180deg, var(--accent-primary) 0%, color-mix(in srgb, var(--accent-primary) 78%, var(--bg-canvas)) 100%)',
                                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22)',
                                }}
                                className={`absolute bottom-0 left-0 right-0 transition-all duration-300 ${
                                  remSharePct > 6 ? 'rounded-t-[6px]' : ''
                                }`}
                              />
                            )}
                          </div>
                          {/* Crisp floating numeric readout on hover */}
                          {isHovered && (
                            <span
                              style={{ bottom: `calc(${totalHeightPct}% + 6px)` }}
                              className="pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-surface shadow-sm animate-soft-in"
                            >
                              {fmtVal(bar.done, bar.unit)}
                            </span>
                          )}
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
            <span className="text-xs font-semibold tabular-nums text-recovery">
              {activeSummary.pct}%
            </span>
          </div>

          <div className="flex items-center justify-center py-1">
            <div
              className="relative inline-flex h-[164px] w-[164px] items-center justify-center"
              role="img"
              aria-label={`Overall completion: ${activeSummary.pct} percent`}
            >
              <svg className="h-[164px] w-[164px] -rotate-90" viewBox="0 0 156 156">
                <defs>
                  <linearGradient id="prDonutGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--accent-primary)" />
                    <stop offset="100%" stopColor="var(--accent-boards)" />
                  </linearGradient>
                </defs>
                {/* Whisper-thin concentric decorative watch-dial inner track */}
                <circle
                  cx="78"
                  cy="78"
                  r={ringR - 14}
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="1"
                  strokeDasharray="2 5"
                  opacity="0.7"
                />
                <circle
                  cx="78"
                  cy="78"
                  r={ringR}
                  fill="none"
                  stroke="var(--bg-surface-muted)"
                  strokeWidth="11"
                />
                <circle
                  cx="78"
                  cy="78"
                  r={ringR}
                  fill="none"
                  stroke="url(#prDonutGrad)"
                  strokeWidth="11"
                  strokeLinecap="round"
                  strokeDasharray={ringC}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset] duration-500 ease-out"
                />
              </svg>
              <div className="absolute flex flex-col items-center justify-center text-center">
                <span className="text-[32px] font-bold leading-none tracking-[-0.04em] tabular-nums text-ink">
                  {activeSummary.pct}<span className="text-lg font-medium text-ink-muted">%</span>
                </span>{' '}
                <span className="mt-1 text-[11px] font-medium text-ink-muted">
                  Complete
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-line pt-4">
            {breakdownItems.map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="min-w-0 font-medium text-ink-secondary truncate">
                    {item.label}
                  </span>{' '}
                  <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-ink">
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
            <article className="pr-panel p-4 sm:p-6 space-y-3.5">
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
            <article className="pr-panel p-4 sm:p-6 space-y-3.5">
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
                      aria-label={`${formatReadableDate(day.key)}: ${day.done} of ${habitStats.totalHabits} habits done${day.isRest ? ', recharge day' : ''}`}
                      className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] transition-all cursor-pointer sm:min-h-0 ${
                        day.inGreen
                          ? 'bg-primary text-primary-ink shadow-xs'
                          : day.isRest
                            ? 'bg-boards-soft text-boards'
                            : isSel
                              ? 'bg-surface-muted text-ink ring-1 ring-line-strong'
                              : 'bg-surface-muted/45 text-ink-muted hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
                      <span className="font-medium leading-none">{day.label}</span>{' '}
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
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        window.sessionStorage.setItem('pr-habit-view', 'month');
                      } catch {
                        // Ignore storage restrictions
                      }
                      setActiveTab('today');
                      window.setTimeout(() => {
                        document
                          .getElementById('daily-habits')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 120);
                    }}
                    className="pr-pill px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                  >
                    Month sheet
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('today')}
                    className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1 text-[11px] font-medium text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <span>Log Habits</span>
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          )}
        </section>
      )}

      {editingPlanBudget && (
        <section aria-label="Edit plan settings" className="pr-panel p-4 sm:p-6">
          <PlanMetaBudgetPanel compact onDone={() => setEditingPlanBudget(false)} />
        </section>
      )}

      {/* Row 2.5: Daily / Weekly / Monthly Goals Tracker */}
      <section aria-label="Goals tracker" className="pr-panel p-4 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="pr-heading-sm text-base font-bold text-ink">
              Goals Progress
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted tabular-nums">
              <span>
                {activeGoalsBucket.done} of {activeGoalsBucket.total} completed ({activeGoalsPct}%)
              </span>
              {activeGoalsBucket.done > 0 && (
                <>
                  <span aria-hidden="true" className="text-line-strong">·</span>
                  <button
                    type="button"
                    onClick={() => setHideDoneGoals((v) => !v)}
                    className="font-medium text-ink-secondary hover:text-ink underline-offset-2 hover:underline cursor-pointer"
                  >
                    {hideDoneGoals ? 'Show done' : 'Hide done'}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearDoneGoals}
                    className="font-medium text-ink-muted hover:text-alert underline-offset-2 hover:underline cursor-pointer"
                  >
                    Clear done
                  </button>
                </>
              )}
            </div>
          </div>

          <div
            className="inline-flex flex-wrap items-center gap-0.5 rounded-full bg-surface-muted/85 p-0.5"
            role="group"
            aria-label="Goal horizon"
          >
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
                  aria-pressed={active}
                  onClick={() => setGoalHorizon(h.id)}
                  className={`pr-pill inline-flex items-center gap-1.5 px-3 py-1 text-xs transition-all cursor-pointer ${
                    active
                      ? 'bg-surface font-semibold text-ink shadow-xs'
                      : 'font-medium text-ink-muted hover:text-ink'
                  }`}
                >
                  <span>{h.label}</span>{' '}
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      active ? 'text-ink-secondary' : 'text-ink-muted/80'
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
            ref={goalInputRef}
            type="text"
            value={newGoalTitle}
            onChange={(e) => setNewGoalTitle(e.target.value)}
            placeholder={`Add a ${goalHorizon} goal…`}
            className="pr-control min-w-0 flex-1 px-3.5 py-2 text-xs text-ink placeholder:text-ink-muted"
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
        ) : visibleGoals.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-muted/45 px-4 py-3.5 text-xs text-ink-muted">
            <span>All {goalHorizon} goals are completed.</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setHideDoneGoals(false)}
                className="font-medium text-ink-secondary hover:text-ink underline-offset-2 hover:underline cursor-pointer"
              >
                Show done
              </button>
              <button
                type="button"
                onClick={handleClearDoneGoals}
                className="font-medium text-ink-muted hover:text-alert underline-offset-2 hover:underline cursor-pointer"
              >
                Clear done
              </button>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-line/60">
            {visibleGoals.map((goal) => {
              const inToday = todayScheduledTitles.has(goal.title.trim().toLowerCase());
              return (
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
                      className={`min-w-0 break-words font-medium leading-snug sm:truncate ${
                        goal.done ? 'line-through text-ink-muted' : 'text-ink'
                      }`}
                    >
                      {goal.title}
                    </span>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    {goal.subject && (
                      <span className="hidden sm:inline text-[11px] font-medium text-ink-muted">
                        {goal.subject}
                      </span>
                    )}
                    {goal.dueDate && (
                      <span className="font-mono text-[10px] text-ink-muted tabular-nums hidden md:inline">
                        {goal.dueDate}
                      </span>
                    )}
                    {!goal.done && (
                      <button
                        type="button"
                        onClick={() => handleSendGoalToToday(goal.title, goal.subject)}
                        title={
                          inToday
                            ? 'Already scheduled in Today — open Today'
                            : 'Send this goal to Today’s task list'
                        }
                        className={`pr-pill inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          inToday
                            ? 'text-ink-muted hover:text-ink bg-surface-muted/70'
                            : 'text-ink-secondary hover:text-primary-ink hover:bg-primary bg-surface-muted'
                        }`}
                      >
                        {inToday ? (
                          <span>In Today</span>
                        ) : (
                          <>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            <span>Today</span>
                          </>
                        )}
                      </button>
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
              );
            })}
          </ul>
        )}
      </section>

      {/* Row 3: Clean Remaining Items List */}
      <section className="pr-panel p-4 sm:p-6">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="pr-heading-sm text-base font-bold text-ink">
              Up Next
            </h2>{' '}
            {remainingOpenCount > 0 && (
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {`· ${remainingOpenCount} open${
                  remainingOpenCount > remainingRows.length
                    ? ` · showing ${remainingRows.length}`
                    : ''
                }`}
              </span>
            )}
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
              Queue your next step or jump straight into Today.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleFocusAddGoal}
                className="pr-pill inline-flex items-center gap-1 bg-surface-muted px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-surface border border-line cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add a goal</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('today')}
                className="pr-pill inline-flex items-center gap-1 bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
              >
                <span>Open Today</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile tap-list cards */}
            <ul className="divide-y divide-line/60 sm:hidden">
              {remainingRows.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold leading-snug text-ink">{row.title}</p>{' '}
                    <p className="mt-0.5 flex flex-wrap gap-x-1 text-xs leading-relaxed text-ink-muted tabular-nums">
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
      <ConfirmDialog
        open={Boolean(pendingProfileId)}
        title={`Switch to “${WORKSPACE_BLUEPRINTS.find((b) => b.id === pendingProfileId)?.name || 'this template'}”?`}
        description="This replaces your current logs, roadmap, labels and settings with a clean starter template. Export a backup first from Customize if you want to keep your current workspace."
        confirmLabel="Switch template"
        destructive
        onCancel={() => setPendingProfileId(null)}
        onConfirm={() => {
          if (pendingProfileId) applyProfileNow(pendingProfileId);
        }}
      />
    </div>
  );
}
