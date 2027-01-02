import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, CalendarClock, Check, Clock, ListChecks, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import {
  CardAccent,
  ChapterPlanGroup,
  ChapterStatus,
  ClassLevel,
  PhaseCardConfig,
  Subject,
} from '../types/study';
import { useStudy } from '../context/StudyContext';
import {
  computeDayTotals,
  daysBetween,
  formatMinutesAsClock,
  formatReadableDate,
  getExecutionBlocks,
  getTodayKey,
} from '../utils/storage';
import { buildExamReadiness } from '../utils/weeklyReview';
import { LocalAiStrip } from './LocalAiStrip';
import { AssistantActionBar } from './AssistantActionBar';
import { getAssistantPageContext } from '../utils/assistantContext';
import { RoadmapFocusSuggestion, suggestRoadmapNext } from '../utils/localAiAssist';

const STATUS_OPTIONS: ChapterStatus[] = [
  'Done',
  'Needs Practice',
  'Priority Pending',
  'Backlog',
];

function getStatusClasses(status: ChapterStatus): string {
  switch (status) {
    case 'Done':
      return 'bg-primary-soft text-primary border-primary/35';
    case 'Needs Practice':
      return 'bg-boards-soft text-boards border-boards/35';
    case 'Priority Pending':
      return 'bg-alert-soft text-alert border-alert/35';
    case 'Backlog':
      return 'bg-jee-soft text-jee border-jee/35';
  }
}

const ACCENT_OPTIONS: {
  id: CardAccent;
  label: string;
  text: string;
  bar: string;
  border: string;
}[] = [
  { id: 'primary', label: 'Primary', text: 'text-primary', bar: 'bg-primary', border: 'border-primary/45' },
  { id: 'boards', label: 'Amber', text: 'text-boards', bar: 'bg-boards', border: 'border-boards/45' },
  { id: 'jee', label: 'Accent', text: 'text-jee', bar: 'bg-jee', border: 'border-jee/45' },
  { id: 'alert', label: 'Alert', text: 'text-alert', bar: 'bg-alert', border: 'border-alert/45' },
];

function getAccentStyle(accent: CardAccent) {
  return ACCENT_OPTIONS.find((a) => a.id === accent) || ACCENT_OPTIONS[0];
}

export function SyllabusRoadmapView() {
  const {
    state,
    selectedDate,
    updateSettings,
    setPlanImportOpen,
    updatePhaseCard,
    resetPhaseCards,
    addChapter,
    setChapterStatus,
    stepChapterUnit,
    startChapterTimeBox,
    clearChapterTimeBox,
    togglePhase3Milestone,
    addWeeklyPlan,
    toggleWeeklyPlan,
    deleteWeeklyPlan,
    addScheduledTask,
    setActiveTab,
    showToast,
  } = useStudy();

  const [aiBusy, setAiBusy] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<RoadmapFocusSuggestion | null>(null);

  const todayScheduledTitles = useMemo(() => {
    const set = new Set<string>();
    for (const task of state.scheduledTasks ?? []) {
      if (task.date === selectedDate) {
        set.add(task.title.trim().toLowerCase());
      }
    }
    return set;
  }, [state.scheduledTasks, selectedDate]);

  const handleSendToToday = (title: string, subject?: string) => {
    const key = title.trim().toLowerCase();
    if (todayScheduledTitles.has(key)) {
      setActiveTab('today');
      return;
    }
    addScheduledTask({
      date: selectedDate,
      slot: subject?.trim() || 'Roadmap',
      title: title.trim(),
      done: false,
    });
    showToast('Added to Today.', 'success');
  };

  const ws = state.settings.workspace;
  const subjectFilters = useMemo(() => ['All', ...ws.subjects], [ws.subjects]);
  const todayKey = getTodayKey();
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [classFilter, setClassFilter] = useState<'all' | '11' | '12'>('all');
  const [statusFilter, setStatusFilter] = useState<'All' | ChapterStatus>('All');
  const [planGroupFilter, setPlanGroupFilter] = useState<'All' | ChapterPlanGroup>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const effectiveSubjectFilter: 'All' | Subject =
    subjectFilter === 'All' || ws.subjects.includes(subjectFilter) ? subjectFilter : 'All';
  const hasActiveLedgerFilters =
    effectiveSubjectFilter !== 'All' ||
    classFilter !== 'all' ||
    statusFilter !== 'All' ||
    planGroupFilter !== 'All' ||
    searchQuery.trim() !== '';
  const clearLedgerFilters = () => {
    setSubjectFilter('All');
    setClassFilter('all');
    setStatusFilter('All');
    setPlanGroupFilter('All');
    setSearchQuery('');
  };

  // Quick-add item inline
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState<Subject>(ws.subjects[0] || 'General');
  const effectiveNewSubject: Subject = ws.subjects.includes(newSubject)
    ? newSubject
    : ws.subjects[0] || 'General';
  const [newLevel, setNewLevel] = useState<ClassLevel>(12);
  const [newStatus, setNewStatus] = useState<ChapterStatus>('Priority Pending');
  const [newIsBridge, setNewIsBridge] = useState(false);
  const [newHighRoi, setNewHighRoi] = useState(false);
  const [newNotes, setNewNotes] = useState('');
  const [newPlanGroup, setNewPlanGroup] = useState<'' | ChapterPlanGroup>('');
  const [newTotalUnits, setNewTotalUnits] = useState('');
  const [newPlannedHours, setNewPlannedHours] = useState('');
  const [newWeekTag, setNewWeekTag] = useState('');

  // Inline add weekly plan
  const [showAddWeek, setShowAddWeek] = useState(false);
  const [newWeekLabel, setNewWeekLabel] = useState('');
  const [newWeekHours, setNewWeekHours] = useState('');
  const [newWeekHabitTarget, setNewWeekHabitTarget] = useState('');
  const [newWeekSummary, setNewWeekSummary] = useState('');

  // Inline phase card customization
  const [editingPhase, setEditingPhase] = useState<1 | 2 | 3 | null>(null);
  const [draftPhaseCard, setDraftPhaseCard] = useState<PhaseCardConfig | null>(null);

  const openEditPhase = (card: PhaseCardConfig) => {
    setEditingPhase(card.phase);
    setDraftPhaseCard({ ...card });
  };

  const saveEditPhase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftPhaseCard) return;
    updatePhaseCard(draftPhaseCard.phase, {
      eyebrow: draftPhaseCard.eyebrow.trim() || `Stage ${draftPhaseCard.phase}`,
      title: draftPhaseCard.title.trim() || `Stage ${draftPhaseCard.phase}`,
      description: draftPhaseCard.description.trim(),
      accent: draftPhaseCard.accent,
    });
    setEditingPhase(null);
    setDraftPhaseCard(null);
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const unitsNum = newTotalUnits.trim() ? Math.round(Number(newTotalUnits)) : undefined;
    const hrsNum = newPlannedHours.trim() ? Number(newPlannedHours) : undefined;
    addChapter({
      title: newTitle.trim(),
      subject: effectiveNewSubject,
      classLevel: newLevel,
      status: newStatus,
      isBridge: newLevel === 11 ? newIsBridge : false,
      highRoi: newHighRoi,
      notes: newNotes.trim() || undefined,
      planGroup: newPlanGroup || undefined,
      totalUnits: unitsNum && Number.isFinite(unitsNum) && unitsNum > 0 ? unitsNum : undefined,
      completedUnits:
        unitsNum && Number.isFinite(unitsNum) && unitsNum > 0
          ? newStatus === 'Done'
            ? unitsNum
            : 0
          : undefined,
      plannedHours: hrsNum && Number.isFinite(hrsNum) && hrsNum > 0 ? hrsNum : undefined,
      weekTag: newWeekTag.trim() || undefined,
    });
    setNewTitle('');
    setNewNotes('');
    setNewIsBridge(false);
    setNewHighRoi(false);
    setNewPlanGroup('');
    setNewTotalUnits('');
    setNewPlannedHours('');
    setNewWeekTag('');
    setShowAdd(false);
  };

  const handleAddWeek = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWeekLabel.trim()) return;
    const hrsNum = newWeekHours.trim() ? Number(newWeekHours) : undefined;
    const habNum = newWeekHabitTarget.trim() ? Math.round(Number(newWeekHabitTarget)) : undefined;
    addWeeklyPlan({
      label: newWeekLabel.trim(),
      targetHours: hrsNum && Number.isFinite(hrsNum) && hrsNum > 0 ? hrsNum : undefined,
      habitTarget: habNum && Number.isFinite(habNum) && habNum > 0 ? habNum : undefined,
      summary: newWeekSummary.trim(),
      done: false,
    });
    setNewWeekLabel('');
    setNewWeekHours('');
    setNewWeekHabitTarget('');
    setNewWeekSummary('');
    setShowAddWeek(false);
  };

  // Phase 1 (Bridge / Foundation) math — matches TodayView exactly
  const bridgeChapters = useMemo(
    () => state.chapters.filter((c) => c.classLevel === 11 && c.isBridge),
    [state.chapters]
  );
  const bridgeDoneCount = bridgeChapters.filter((c) => c.status === 'Done').length;
  const phase1Pct =
    bridgeChapters.length > 0
      ? Math.round((bridgeDoneCount / bridgeChapters.length) * 100)
      : 0;

  // Phase 2 (Main Build + split) math
  const class12Chapters = useMemo(
    () => state.chapters.filter((c) => c.classLevel === 12),
    [state.chapters]
  );
  const class12Done = class12Chapters.filter((c) => c.status === 'Done').length;
  const phase2Pct =
    class12Chapters.length > 0
      ? Math.round((class12Done / class12Chapters.length) * 100)
      : 0;

  const executionBlocks = useMemo(
    () => getExecutionBlocks(state.settings),
    [state.settings]
  );

  const actualSplit = useMemo(() => {
    let main12Min = 0;
    let secondaryMin = 0;
    Object.values(state.dailyLogs).forEach((log) => {
      const t = computeDayTotals(log, ws.blockTracks, executionBlocks);
      main12Min += t.main12Min;
      secondaryMin += t.bridgeMin + t.langPeMin;
    });
    const total = main12Min + secondaryMin;
    return {
      main12Min,
      secondaryMin,
      total,
      main12Pct: total > 0 ? Math.round((main12Min / total) * 100) : null,
      secondaryPct: total > 0 ? Math.round((secondaryMin / total) * 100) : null,
    };
  }, [state.dailyLogs, ws.blockTracks, executionBlocks]);

  // Phase 3 milestones math
  const phase3Done = state.phase3Milestones.filter((m) => m.done).length;
  const phase3Pct =
    state.phase3Milestones.length > 0
      ? Math.round((phase3Done / state.phase3Milestones.length) * 100)
      : 0;

  // Active Time-Boxer items
  const timeBoxedChapters = useMemo(
    () =>
      state.chapters
        .filter((c) => c.timeBox && c.status !== 'Done')
        .map((c) => {
          const elapsedRaw = daysBetween(c.timeBox!.startDate, todayKey);
          const elapsedDays = Math.max(0, elapsedRaw ?? 0);
          const daysLeft = c.timeBox!.daysBudget - elapsedDays;
          const progressPct = Math.min(
            100,
            Math.max(0, (elapsedDays / Math.max(1, c.timeBox!.daysBudget)) * 100)
          );
          return { chapter: c, elapsedDays, daysLeft, progressPct };
        }),
    [state.chapters, todayKey]
  );

  const hasPlanGroups = useMemo(
    () => state.chapters.some((c) => Boolean(c.planGroup) || typeof c.plannedHours === 'number'),
    [state.chapters]
  );

  const planGroupSummary = useMemo(() => {
    const groups: Array<{ id: ChapterPlanGroup; label: string }> = [
      { id: 'core', label: 'Core' },
      { id: 'recap', label: 'Recap' },
      { id: 'oneshot', label: 'One-Shot' },
      { id: 'deferred', label: 'Deferred' },
    ];
    return groups.map((g) => {
      const items = state.chapters.filter((c) => c.planGroup === g.id);
      const done = items.filter((c) => c.status === 'Done').length;
      const totalHours = Math.round(items.reduce((s, c) => s + (c.plannedHours || 0), 0) * 10) / 10;
      const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;
      return { ...g, count: items.length, done, totalHours, pct };
    });
  }, [state.chapters]);

  // Exam countdown + syllabus risk + revision priority, all derived from
  // recorded exam/test dates, chapter statuses, and due reviews/errors.
  const examReadiness = useMemo(
    () => buildExamReadiness(state, todayKey),
    [state, todayKey]
  );
  const nearestExam = examReadiness.nearest;
  const countdownHeadline = !nearestExam
    ? null
    : nearestExam.daysLeft === 0
      ? 'Today'
      : nearestExam.daysLeft === 1
        ? 'Tomorrow'
        : `${nearestExam.daysLeft} days`;
  const countdownTone = !nearestExam
    ? 'text-ink'
    : nearestExam.daysLeft <= 7
      ? 'text-alert'
      : nearestExam.daysLeft <= 21
        ? 'text-boards'
        : 'text-primary';

  const focusChapterInLedger = (title: string, subject: string) => {
    setSubjectFilter(ws.subjects.includes(subject) ? subject : 'All');
    setClassFilter('all');
    setStatusFilter('All');
    setPlanGroupFilter('All');
    setSearchQuery(title);
  };

  const weeklyPlanMetrics = useMemo(() => {
    return (state.weeklyPlans ?? []).map((wk) => {
      const token = wk.label.split(/[\s(]/)[0]?.trim().toLowerCase() || '';
      const matched = token
        ? state.chapters.filter((c) => {
            const tag = (c.weekTag || '').toLowerCase();
            return tag.includes(token);
          })
        : [];
      const doneCount = matched.filter((c) => c.status === 'Done').length;
      const pct =
        wk.done
          ? 100
          : matched.length > 0
            ? Math.round((doneCount / matched.length) * 100)
            : 0;
      return { wk, matchedCount: matched.length, doneCount, pct };
    });
  }, [state.weeklyPlans, state.chapters]);

  // Filtered ledger
  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.chapters.filter((ch) => {
      if (effectiveSubjectFilter !== 'All' && ch.subject !== effectiveSubjectFilter) return false;
      if (classFilter !== 'all' && String(ch.classLevel) !== classFilter) return false;
      if (statusFilter !== 'All' && ch.status !== statusFilter) return false;
      if (planGroupFilter !== 'All' && ch.planGroup !== planGroupFilter) return false;
      if (
        q &&
        !`${ch.title} ${ch.subject} ${ch.notes || ''} ${ch.weekTag || ''} ${ch.targetWindow || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [state.chapters, effectiveSubjectFilter, classFilter, statusFilter, planGroupFilter, searchQuery]);

  const targetMainPct = state.settings.main12SplitPct;
  const targetSecondaryPct = 100 - targetMainPct;

  return (
    <div className="space-y-5 animate-soft-in sm:space-y-7">
      <section className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="pr-heading text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
            {ws.navLabels.syllabus}
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            Plan your stages, balance your hours ({targetMainPct}/{targetSecondaryPct}), and track every topic clearly.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="pr-segmented inline-flex items-center gap-0.5 rounded-full p-1 text-xs">
            {([1, 2, 3] as const).map((phase) => (
              <button
                key={phase}
                type="button"
                onClick={() => updateSettings({ activePhase: phase })}
                aria-pressed={state.settings.activePhase === phase}
                className={`pr-pill min-h-[30px] px-3 py-1 text-xs whitespace-nowrap transition-all duration-150 cursor-pointer ${
                  state.settings.activePhase === phase
                    ? 'bg-surface font-semibold text-ink shadow-xs'
                    : 'font-medium text-ink-muted hover:text-ink'
                }`}
              >
                Stage {phase}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowAddWeek((v) => !v)}
            aria-expanded={showAddWeek}
            className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted/80 hover:text-ink transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Week</span>
          </button>
          <button
            type="button"
            onClick={() => setPlanImportOpen(true)}
            className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 bg-primary px-4 py-1.5 text-xs font-semibold text-primary-ink shadow-xs hover:bg-primary-hover transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>Import Plan</span>
          </button>
        </div>
      </section>

      <AssistantActionBar
        context={getAssistantPageContext('syllabus', {
          subject: effectiveSubjectFilter !== 'All' ? effectiveSubjectFilter : undefined,
          pendingRoadmap: state.chapters.filter((c) => c.status === 'Priority Pending').length,
          needsPractice: state.chapters.filter((c) => c.status === 'Needs Practice').length,
        })}
        busy={aiBusy}
        onPrimary={async () => {
          setAiBusy(true);
          try {
            setAiSuggestion(await suggestRoadmapNext(state));
          } finally {
            setAiBusy(false);
          }
        }}
      />

      {aiSuggestion && (
        <LocalAiStrip
          headline={aiSuggestion.headline}
          bullets={aiSuggestion.bullets}
          engineLabel={aiSuggestion.engineLabel}
          onDismiss={() => setAiSuggestion(null)}
          onOpenAiTab={() => setActiveTab('ai')}
          primaryAction={
            aiSuggestion.topSubject
              ? {
                  label: `Filter ${aiSuggestion.topSubject}`,
                  onClick: () => {
                    setSubjectFilter(aiSuggestion.topSubject!);
                    setStatusFilter('All');
                    setAiSuggestion(null);
                  },
                }
              : undefined
          }
        />
      )}

      {/* Exam countdown, chapters at risk, revision priority */}
      <section aria-label="Exam readiness" className="pr-panel p-4 space-y-4 sm:p-5">
        {nearestExam ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.07em] text-ink-muted">
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                Next {nearestExam.kind === 'exam' ? 'exam' : 'test'}
              </p>
              <p className={`mt-2 text-4xl font-bold tracking-tight tabular-nums ${countdownTone}`}>
                {countdownHeadline}
              </p>
              <p className="mt-1 truncate text-sm font-semibold text-ink">
                {nearestExam.label}
              </p>
              <p className="text-xs text-ink-secondary tabular-nums">
                {formatReadableDate(nearestExam.date)}
                {examReadiness.upcomingCount > 1
                  ? ` · ${examReadiness.upcomingCount - 1} more upcoming`
                  : ''}
              </p>
              {nearestExam.detail && (
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                  {nearestExam.detail}
                </p>
              )}
              <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-line/70 pt-3 text-center sm:text-left">
                <div className="min-w-0">
                  <dt className="text-[11px] text-ink-muted">Pending</dt>
                  <dd className="mt-0.5 text-base font-semibold tabular-nums text-ink">
                    {examReadiness.pendingChapters}
                    <span className="text-xs font-normal text-ink-muted">
                      /{examReadiness.totalChapters}
                    </span>
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] text-ink-muted">Reviews due</dt>
                  <dd className="mt-0.5 text-base font-semibold tabular-nums text-ink">
                    {examReadiness.dueReviews}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] text-ink-muted">Open errors</dt>
                  <dd className="mt-0.5 text-base font-semibold tabular-nums text-ink">
                    {examReadiness.openErrors}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="min-w-0">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <AlertTriangle className="h-4 w-4 text-boards" aria-hidden="true" />
                Chapters at risk
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Pending {ws.itemPlural} ranked by status, due reviews, and open errors.
              </p>
              {examReadiness.chaptersAtRisk.length === 0 ? (
                <p className="mt-3 rounded-2xl bg-surface-muted/60 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
                  {examReadiness.totalChapters === 0
                    ? `No ${ws.itemPlural} recorded yet. Add items in the ledger below and risk will be tracked here.`
                    : `Nothing pending — every recorded ${ws.itemPlural.replace(/s$/, '')} is marked done. Protect the lead with revision.`}
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-line/60">
                  {examReadiness.chaptersAtRisk.map((risk) => (
                    <li key={risk.chapterId} className="flex items-center gap-2 py-1">
                      <button
                        type="button"
                        onClick={() => focusChapterInLedger(risk.title, risk.subject)}
                        aria-label={`Show ${risk.title} in the ledger`}
                        className="min-h-[44px] min-w-0 flex-1 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                      >
                        <span className="block truncate text-sm font-medium text-ink">
                          {risk.title}
                        </span>
                        <span className="block truncate text-xs text-ink-muted tabular-nums">
                          {risk.subject} · {risk.reasons.join(' · ')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendToToday(risk.title, risk.subject)}
                        className="pr-btn-radius inline-flex min-h-[38px] shrink-0 items-center gap-1 border border-line bg-canvas px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-primary hover:bg-primary hover:text-primary-ink focus-visible:outline-2 focus-visible:outline-primary cursor-pointer whitespace-nowrap"
                      >
                        {todayScheduledTitles.has(risk.title.trim().toLowerCase()) ? (
                          <span>In Today</span>
                        ) : (
                          <>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            <span>Today</span>
                          </>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="min-w-0">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <ListChecks className="h-4 w-4 text-primary" aria-hidden="true" />
                Revision priority
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Due reviews, open errors, and “needs practice” first.
              </p>
              {examReadiness.revisionPriorities.length === 0 ? (
                <p className="mt-3 rounded-2xl bg-surface-muted/60 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
                  No due reviews, open errors, or practice flags right now. Keep
                  moving through the pending {ws.itemPlural} above.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-line/60">
                  {examReadiness.revisionPriorities.map((item) => {
                    const taskTitle = `Revise: ${item.title}`;
                    return (
                      <li
                        key={`${item.subject}-${item.title}`}
                        className="flex items-center gap-2 py-1"
                      >
                        <button
                          type="button"
                          onClick={() => focusChapterInLedger(item.title, item.subject)}
                          aria-label={`Show ${item.title} in the ledger`}
                          className="min-h-[44px] min-w-0 flex-1 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                        >
                          <span className="block truncate text-sm font-medium text-ink">
                            {item.title}
                          </span>
                          <span className="block truncate text-xs text-ink-muted tabular-nums">
                            {item.subject} · {item.reasons.join(' · ')}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSendToToday(taskTitle, item.subject)}
                          aria-label={`Add revision of ${item.title} to Today`}
                          className="pr-btn-radius inline-flex min-h-[38px] shrink-0 items-center gap-1 border border-line bg-canvas px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-primary hover:bg-primary hover:text-primary-ink focus-visible:outline-2 focus-visible:outline-primary cursor-pointer whitespace-nowrap"
                        >
                          {todayScheduledTitles.has(taskTitle.trim().toLowerCase()) ? (
                            <span>In Today</span>
                          ) : (
                            <>
                              <ArrowRight className="h-3 w-3" aria-hidden="true" />
                              <span>Today</span>
                            </>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <CalendarClock className="h-4 w-4 text-primary" aria-hidden="true" />
                Exam countdown
              </h2>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-ink-secondary">
                No upcoming exam or test date is recorded yet, so there is no
                honest countdown to show. Add an exam date in{' '}
                {ws.navLabels.customize} or schedule a test in{' '}
                {ws.navLabels.tests}, and the countdown, chapters at risk, and
                revision priorities will be worked out from your real syllabus
                and review data.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('customize')}
                className="pr-pill inline-flex min-h-[44px] items-center bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer whitespace-nowrap"
              >
                Add exam date
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('tests')}
                className="pr-pill inline-flex min-h-[44px] items-center border border-line bg-surface px-4 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer whitespace-nowrap"
              >
                Schedule a test
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 3-Stage Cards */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {state.settings.phaseCards.map((card) => {
          const isEditing = editingPhase === card.phase && draftPhaseCard;
          const accent = getAccentStyle(card.accent);
          const isActive = state.settings.activePhase === card.phase;

          const pct =
            card.phase === 1 ? phase1Pct : card.phase === 2 ? phase2Pct : phase3Pct;
          const countLine =
            card.phase === 1
              ? `${bridgeDoneCount} / ${bridgeChapters.length} ${ws.bridgeTagLabel.toLowerCase()} ${ws.itemPlural} done`
              : card.phase === 2
                ? `${class12Done} / ${class12Chapters.length} ${ws.groupBLabel} ${ws.itemPlural} done · ${targetMainPct}/${targetSecondaryPct}`
                : `${phase3Done} / ${state.phase3Milestones.length} sprint milestones done`;

          return (
            <article
              key={card.phase}
              className={`pr-panel p-4 space-y-3 transition-colors ${
                isActive ? accent.border : ''
              }`}
            >
              {isEditing ? (
                <form onSubmit={saveEditPhase} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">
                      Customize Stage {card.phase}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        resetPhaseCards();
                        setEditingPhase(null);
                        setDraftPhaseCard(null);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset all
                    </button>
                  </div>

                  <input
                    value={draftPhaseCard.eyebrow}
                    onChange={(e) =>
                      setDraftPhaseCard({ ...draftPhaseCard, eyebrow: e.target.value })
                    }
                    placeholder="Timeline label"
                    aria-label={`Stage ${card.phase} timeline label`}
                    className="pr-control w-full px-2.5 py-1.5 text-xs"
                  />

                  <input
                    value={draftPhaseCard.title}
                    onChange={(e) =>
                      setDraftPhaseCard({ ...draftPhaseCard, title: e.target.value })
                    }
                    placeholder="Card title"
                    aria-label={`Stage ${card.phase} card title`}
                    className="pr-control w-full px-2.5 py-1.5 text-sm font-medium"
                  />

                  <textarea
                    rows={3}
                    value={draftPhaseCard.description}
                    onChange={(e) =>
                      setDraftPhaseCard({
                        ...draftPhaseCard,
                        description: e.target.value,
                      })
                    }
                    placeholder="Stage focus description..."
                    aria-label={`Stage ${card.phase} focus description`}
                    className="pr-control w-full px-2.5 py-1.5 text-xs"
                  />

                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Stage ${card.phase} accent`}>
                    <span className="text-[11px] text-ink-muted mr-1" aria-hidden="true">Accent:</span>
                    {ACCENT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraftPhaseCard({ ...draftPhaseCard, accent: opt.id })
                        }
                        aria-pressed={draftPhaseCard.accent === opt.id}
                        aria-label={`${opt.label} accent`}
                        className={`pr-btn-radius border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                          draftPhaseCard.accent === opt.id
                            ? `${opt.border} bg-surface-muted text-ink`
                            : 'border-line text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPhase(null);
                        setDraftPhaseCard(null);
                      }}
                      className="pr-btn-radius border border-line px-2.5 py-1 text-xs text-ink-secondary hover:bg-surface-muted cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="pr-btn-radius bg-primary px-3 py-1 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-ink-muted">
                      {card.eyebrow}
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${accent.text}`}
                      >
                        {pct}%
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditPhase(card)}
                        aria-label={`Customize ${card.title}`}
                        className="pr-btn-radius p-1 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <h2 className="pr-heading text-base font-bold text-ink">
                    {card.title}
                  </h2>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    {card.description}
                  </p>
                  <div className="pr-progress-track h-1.5" role="progressbar" aria-label={`${card.title} completion`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full ${accent.bar} transition-[width] duration-200`}
                    />
                  </div>
                  <p className="font-mono text-[11px] tabular-nums text-ink-muted">
                    {countLine}
                  </p>
                </>
              )}
            </article>
          );
        })}
      </section>

      {/* Balance Tracker */}
      <section className="pr-panel p-4 space-y-3 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              {targetMainPct}/{targetSecondaryPct} Focus Balance
            </h2>
            <p className="text-xs text-ink-secondary">
              Target: {targetMainPct}% {ws.primaryTrackLabel} · {targetSecondaryPct}%{' '}
              {ws.secondaryTrackLabel} + {ws.bonusTrackLabel}
            </p>
          </div>
          <div className="font-mono text-xs tabular-nums text-ink-secondary">
            {actualSplit.total > 0 ? (
              <>
                Actual:{' '}
                <strong className="text-primary">{actualSplit.main12Pct}%</strong> /{' '}
                <strong className="text-jee">{actualSplit.secondaryPct}%</strong>{' '}
                <span className="text-ink-muted">
                  ({formatMinutesAsClock(actualSplit.total)} logged)
                </span>
              </>
            ) : (
              <span className="text-ink-muted">
                Log daily blocks or {ws.sessionPlural} to populate actual ratio
              </span>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="pr-progress-track flex h-2.5 w-full">
            <div
              style={{ width: `${actualSplit.main12Pct ?? targetMainPct}%` }}
              className={`${
                actualSplit.total > 0 ? 'bg-primary hud-glow-bar' : 'bg-primary/40'
              } transition-[width] duration-200`}
            />
            <div
              style={{ width: `${actualSplit.secondaryPct ?? targetSecondaryPct}%` }}
              className={`${
                actualSplit.total > 0 ? 'bg-jee' : 'bg-jee/40'
              } transition-[width] duration-200`}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
            <span>
              {ws.primaryTrackLabel}:{' '}
              <span className="font-mono tabular-nums text-ink">
                {formatMinutesAsClock(actualSplit.main12Min)}
              </span>
            </span>
            <span>
              {ws.secondaryTrackLabel} + {ws.bonusTrackLabel}:{' '}
              <span className="font-mono tabular-nums text-ink">
                {formatMinutesAsClock(actualSplit.secondaryMin)}
              </span>
            </span>
          </div>
        </div>
      </section>

      {/* Time-Boxer */}
      <section className="pr-panel p-4 space-y-3 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              Active Time-Boxes
            </h2>
            <p className="text-xs text-ink-secondary">
              Fixed day budgets (default {state.settings.defaultTimeBoxDays} days) so active {ws.itemPlural} stay crisp.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-primary">
            {timeBoxedChapters.length} active
          </span>
        </div>

        {timeBoxedChapters.length === 0 ? (
          <p className="pr-card border-dashed px-4 py-5 text-center text-xs text-ink-muted">
            No {ws.itemPlural} are currently time-boxed. Click “Time-Box” on any pending row below.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {timeBoxedChapters.map(({ chapter, daysLeft, progressPct }) => {
              const overdue = daysLeft < 0;
              return (
                <article
                  key={chapter.id}
                  className={`pr-card p-3.5 space-y-2.5 ${
                    overdue ? 'border-alert/45 bg-alert-soft/45' : 'bg-canvas/65'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{chapter.title}</p>
                      <p className="text-xs text-ink-muted">
                        {chapter.classLevel === 11 ? ws.groupALabel : ws.groupBLabel} · {chapter.subject}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => clearChapterTimeBox(chapter.id)}
                      aria-label={`Remove time-box for ${chapter.title}`}
                      className="pr-btn-radius p-1 text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                    <span className={overdue ? 'font-semibold text-alert' : 'text-primary'}>
                      {overdue
                        ? `Overdue by ${Math.abs(daysLeft)}d`
                        : `${daysLeft}d left of ${chapter.timeBox!.daysBudget}d`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setChapterStatus(chapter.id, 'Done')}
                      className="font-sans text-xs font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Mark {ws.statusLabels.Done}
                    </button>
                  </div>

                  <div className="pr-progress-track h-1.5">
                    <div
                      style={{ width: `${progressPct}%` }}
                      className={`h-full ${overdue ? 'bg-alert' : 'bg-primary hud-glow-bar'}`}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Plan Group Hour Strip (only shown when chapters carry planGroup / plannedHours) */}
      {hasPlanGroups && (
        <section aria-label="Plan group breakdown" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {planGroupSummary.map((g) => {
            const active = planGroupFilter === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setPlanGroupFilter(active ? 'All' : g.id)}
                aria-pressed={active}
                aria-label={`${g.label} plan group, ${g.done} of ${g.count} done${active ? ', filter active' : ''}`}
                className={`pr-panel p-4 text-left transition-colors cursor-pointer ${
                  active ? 'border-primary ring-1 ring-primary/30' : 'hover:border-line-strong'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">{g.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                    {g.totalHours > 0 ? `${g.totalHours}h` : `${g.count} items`}
                  </span>
                </div>
                <p className="mt-1.5 text-lg font-bold tracking-tight tabular-nums text-ink">
                  {g.done}/{g.count}
                </p>
                <div className="mt-2 pr-progress-track h-1 w-full" role="progressbar" aria-label={`${g.label} completion`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={g.pct}>
                  <div
                    style={{ width: `${g.pct}%`, backgroundColor: 'var(--accent-primary)' }}
                    className="h-full rounded-full transition-[width] duration-200"
                  />
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* Weekly Roadmap (shown once weeks exist or when adding a week) */}
      {((state.weeklyPlans ?? []).length > 0 || showAddWeek) && (
        <section className="pr-panel p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="pr-heading-sm text-sm font-bold text-ink">
                Weekly Roadmap
              </h2>
              <p className="text-xs text-ink-muted tabular-nums">
                {(state.weeklyPlans ?? []).filter((w) => w.done).length}/{(state.weeklyPlans ?? []).length} weeks complete
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddWeek((v) => !v)}
            aria-expanded={showAddWeek}
              className="pr-pill inline-flex items-center gap-1 bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showAddWeek ? 'Cancel' : 'Add Week'}</span>
            </button>
          </div>

          {showAddWeek && (
            <form onSubmit={handleAddWeek} className="grid grid-cols-1 gap-2 border-t border-line/70 pt-3 sm:grid-cols-2 lg:grid-cols-6">
              <input
                required
                value={newWeekLabel}
                onChange={(e) => setNewWeekLabel(e.target.value)}
                placeholder="Label (e.g., W1 · Week 1)"
                aria-label="Week label"
                className="pr-control px-3 py-1.5 text-xs lg:col-span-2"
              />
              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                min="0"
                value={newWeekHours}
                onChange={(e) => setNewWeekHours(e.target.value)}
                placeholder="Target hrs"
                aria-label="Week target hours"
                className="pr-control px-3 py-1.5 text-xs tabular-nums"
              />
              <input
                type="number"
                inputMode="decimal"
                min="0"
                value={newWeekHabitTarget}
                onChange={(e) => setNewWeekHabitTarget(e.target.value)}
                placeholder="Habit target"
                aria-label="Week habit target"
                className="pr-control px-3 py-1.5 text-xs tabular-nums"
              />
              <input
                value={newWeekSummary}
                onChange={(e) => setNewWeekSummary(e.target.value)}
                placeholder="Key milestones for this week…"
                aria-label="Week key milestones"
                className="pr-control px-3 py-1.5 text-xs sm:col-span-2 lg:col-span-5"
              />
              <button
                type="submit"
                className="pr-pill bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink cursor-pointer whitespace-nowrap"
              >
                Save Week
              </button>
            </form>
          )}

          {weeklyPlanMetrics.length > 0 && (
            <div className="divide-y divide-line/60 border-t border-line/70">
              {weeklyPlanMetrics.map(({ wk, matchedCount, doneCount, pct }) => (
                <div key={wk.id} className="group flex items-start justify-between gap-3 py-3 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleWeeklyPlan(wk.id)}
                    aria-pressed={wk.done}
                    aria-label={`${wk.done ? 'Reopen' : 'Mark complete'} ${wk.label}`}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left cursor-pointer"
                  >
                    <span
                      className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                        wk.done
                          ? 'border-primary bg-primary text-primary-ink'
                          : 'border-line-strong bg-surface group-hover:border-primary'
                      }`}
                    >
                      {wk.done && <Check className="h-3 w-3" strokeWidth={3} />}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className={`font-semibold ${wk.done ? 'line-through text-ink-muted' : 'text-ink'}`}>
                          {wk.label}
                        </span>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {[
                            typeof wk.targetHours === 'number' ? `${wk.targetHours}h` : null,
                            typeof wk.habitTarget === 'number' ? `${wk.habitTarget} habits` : null,
                            matchedCount > 0 ? `${doneCount}/${matchedCount} linked` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      {wk.summary && (
                        <p className="text-ink-secondary leading-relaxed">{wk.summary}</p>
                      )}
                      {(matchedCount > 0 || wk.done) && (
                        <div className="pr-progress-track h-1 w-full max-w-xs">
                          <div
                            style={{ width: `${pct}%`, backgroundColor: 'var(--accent-primary)' }}
                            className="h-full rounded-full transition-[width] duration-200"
                          />
                        </div>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteWeeklyPlan(wk.id)}
                    aria-label={`Remove ${wk.label}`}
                    className="pr-touch-visible opacity-40 hover:opacity-100 hover:text-alert p-1 cursor-pointer transition-opacity shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Filterable Ledger + Quick Add */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              {ws.groupALabel} & {ws.groupBLabel} Ledger
            </h2>
            <p className="text-xs text-ink-secondary">
              Update status in 1 click, track unit progress inline, or add new {ws.itemPlural}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${ws.itemPlural}...`}
                aria-label={`Search ${ws.itemPlural}`}
                className="pr-control w-full pl-8 pr-3 py-1.5 text-xs placeholder:text-ink-muted"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              aria-expanded={showAdd}
              className="pr-btn-radius inline-flex items-center gap-1.5 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Item
            </button>
          </div>
        </div>

        {showAdd && (
          <form
            onSubmit={handleQuickAdd}
            className="grid grid-cols-1 gap-2.5 rounded-2xl bg-surface-muted/55 p-4 sm:grid-cols-2 lg:grid-cols-6"
          >
            <input
              required
              placeholder={`Title of ${ws.itemPlural.replace(/s$/, '')}...`}
              aria-label={`${ws.itemPlural.replace(/s$/, '')} title`}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="pr-control px-3 py-1.5 text-xs lg:col-span-2"
            />
            <select
              value={effectiveNewSubject}
              onChange={(e) => setNewSubject(e.target.value as Subject)}
              aria-label="Category"
              className="pr-control px-2.5 py-1.5 text-xs"
            >
              {ws.subjects.map((s) => (
                <option key={s} value={s} className="bg-surface text-ink">
                  {s}
                </option>
              ))}
            </select>
            <select
              value={newLevel}
              onChange={(e) => setNewLevel(Number(e.target.value) as ClassLevel)}
              aria-label="Track"
              className="pr-control px-2.5 py-1.5 text-xs"
            >
              <option value={11} className="bg-surface text-ink">{ws.groupALabel}</option>
              <option value={12} className="bg-surface text-ink">{ws.groupBLabel}</option>
            </select>
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as ChapterStatus)}
              aria-label="Status"
              className="pr-control px-2.5 py-1.5 text-xs"
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s} className="bg-surface text-ink">
                  {ws.statusLabels[s]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="pr-btn-radius bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              Save
            </button>
            <select
              value={newPlanGroup}
              onChange={(e) => setNewPlanGroup(e.target.value as '' | ChapterPlanGroup)}
              aria-label="Plan group"
              className="pr-control px-2.5 py-1.5 text-xs"
            >
              <option value="" className="bg-surface text-ink">No plan group</option>
              <option value="core" className="bg-surface text-ink">Core</option>
              <option value="recap" className="bg-surface text-ink">Recap</option>
              <option value="oneshot" className="bg-surface text-ink">One-Shot</option>
              <option value="deferred" className="bg-surface text-ink">Deferred</option>
            </select>
            <input
              type="number"
              inputMode="decimal"
              min="1"
              placeholder="Total units"
              aria-label="Total units"
              value={newTotalUnits}
              onChange={(e) => setNewTotalUnits(e.target.value)}
              className="pr-control px-3 py-1.5 text-xs tabular-nums"
            />
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              placeholder="Planned hrs"
              aria-label="Planned hours"
              value={newPlannedHours}
              onChange={(e) => setNewPlannedHours(e.target.value)}
              className="pr-control px-3 py-1.5 text-xs tabular-nums"
            />
            <input
              placeholder="Week tag (e.g., W1)"
              aria-label="Week tag"
              value={newWeekTag}
              onChange={(e) => setNewWeekTag(e.target.value)}
              className="pr-control px-3 py-1.5 text-xs"
            />
            <input
              placeholder="Optional note..."
              aria-label="Optional note"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              className="pr-control px-3 py-1.5 text-xs sm:col-span-2 lg:col-span-2"
            />
            <div className="flex items-center gap-4 text-xs text-ink-secondary sm:col-span-2 lg:col-span-6">
              {newLevel === 11 && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsBridge}
                    onChange={(e) => setNewIsBridge(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  {ws.bridgeTagLabel}
                </label>
              )}
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newHighRoi}
                  onChange={(e) => setNewHighRoi(e.target.checked)}
                  className="h-3.5 w-3.5 accent-primary"
                />
                {ws.highRoiTagLabel}
              </label>
            </div>
          </form>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          <div className="pr-card flex flex-wrap items-center gap-1 bg-surface-muted/60 p-1">
            {subjectFilters.map((subj) => (
              <button
                key={subj}
                type="button"
                onClick={() => setSubjectFilter(subj)}
                aria-pressed={effectiveSubjectFilter === subj}
                className={`pr-btn-radius px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  effectiveSubjectFilter === subj
                    ? 'bg-primary font-semibold text-primary-ink'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {subj === 'Physical Education' ? 'PE' : subj}
              </button>
            ))}
          </div>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value as 'all' | '11' | '12')}
            aria-label="Filter by group"
            className="pr-control px-2.5 py-1.5 text-xs"
          >
            <option value="all" className="bg-surface text-ink">
              {ws.groupALabel} & {ws.groupBLabel}
            </option>
            <option value="11" className="bg-surface text-ink">
              {ws.groupALabel}
            </option>
            <option value="12" className="bg-surface text-ink">
              {ws.groupBLabel}
            </option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'All' | ChapterStatus)}
            aria-label="Filter by status"
            className="pr-control px-2.5 py-1.5 text-xs"
          >
            <option value="All" className="bg-surface text-ink">
              All statuses
            </option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s} className="bg-surface text-ink">
                {ws.statusLabels[s]}
              </option>
            ))}
          </select>

          {hasPlanGroups && (
            <select
              value={planGroupFilter}
              onChange={(e) => setPlanGroupFilter(e.target.value as 'All' | ChapterPlanGroup)}
              aria-label="Filter by plan group"
              className="pr-control px-2.5 py-1.5 text-xs"
            >
              <option value="All" className="bg-surface text-ink">
                All plan types
              </option>
              <option value="core" className="bg-surface text-ink">
                Core (Finish Completely)
              </option>
              <option value="recap" className="bg-surface text-ink">
                Recap / Selected Only
              </option>
              <option value="oneshot" className="bg-surface text-ink">
                One-Shot / Revision
              </option>
              <option value="deferred" className="bg-surface text-ink">
                Deferred / Later
              </option>
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-muted" role="status" aria-live="polite">
            Showing {filteredChapters.length} of {state.chapters.length} {ws.itemPlural}
          </p>
          {hasActiveLedgerFilters && (
            <button type="button" onClick={clearLedgerFilters} className="pr-pill px-3 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer">
              Clear filters
            </button>
          )}
        </div>

        {/* Rows */}
        {filteredChapters.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-xs text-ink-muted">No {ws.itemPlural} match these filters yet.</p>
            {hasActiveLedgerFilters && (
              <button type="button" onClick={clearLedgerFilters} className="pr-pill mt-3 px-3 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer">
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile card list (zero horizontal scrolling) */}
            <div className="divide-y divide-line md:hidden">
              {filteredChapters.map((ch) => {
                const hasUnits = typeof ch.totalUnits === 'number' && ch.totalUnits > 0;
                const doneUnits = hasUnits
                  ? ch.completedUnits ?? (ch.status === 'Done' ? ch.totalUnits! : 0)
                  : 0;
                const unitPct = hasUnits
                  ? Math.min(100, Math.round((doneUnits / ch.totalUnits!) * 100))
                  : 0;
                const groupLabel =
                  ch.planGroup === 'core'
                    ? 'Core'
                    : ch.planGroup === 'recap'
                      ? 'Recap'
                      : ch.planGroup === 'oneshot'
                        ? 'One-Shot'
                        : ch.planGroup === 'deferred'
                          ? 'Deferred'
                          : null;
                const metaParts = [
                  ch.subject,
                  ch.classLevel === 11 ? ws.groupALabel : ws.groupBLabel,
                  groupLabel,
                  ch.weekTag || ch.targetWindow || null,
                  typeof ch.plannedHours === 'number' && ch.plannedHours > 0
                    ? `${ch.plannedHours}h`
                    : null,
                ].filter(Boolean);

                return (
                  <article key={ch.id} className="space-y-2.5 py-3.5 first:pt-1 last:pb-1">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-ink leading-snug">{ch.title}</p>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {metaParts.join(' · ')}
                        {ch.isBridge ? ` · ${ws.bridgeTagLabel}` : ''}
                        {ch.highRoi ? ` · ${ws.highRoiTagLabel}` : ''}
                      </p>
                      {ch.notes && <p className="text-xs text-ink-secondary">{ch.notes}</p>}
                    </div>

                    {hasUnits && (
                      <div className="flex items-center gap-3">
                        <div className="inline-flex items-center rounded-xl border border-line bg-surface font-mono text-xs tabular-nums text-ink">
                          <button
                            type="button"
                            onClick={() => stepChapterUnit(ch.id, -1)}
                            aria-label={`Decrease completed units for ${ch.title}`}
                            disabled={doneUnits <= 0}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-l-xl text-base text-ink-secondary active:bg-surface-muted cursor-pointer"
                          >
                            −
                          </button>
                          <span className="min-w-[3rem] px-1 text-center font-semibold">
                            {doneUnits}/{ch.totalUnits}
                          </span>
                          <button
                            type="button"
                            onClick={() => stepChapterUnit(ch.id, 1)}
                            aria-label={`Increase completed units for ${ch.title}`}
                            disabled={doneUnits >= (ch.totalUnits ?? 0)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-r-xl text-base text-ink-secondary active:bg-surface-muted cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                        <div className="pr-progress-track h-1.5 flex-1" role="progressbar" aria-label={`${ch.title} unit progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={unitPct}>
                          <div
                            style={{ width: `${unitPct}%`, backgroundColor: 'var(--accent-primary)' }}
                            className="h-full rounded-full transition-[width] duration-200"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={ch.status}
                        onChange={(e) =>
                          setChapterStatus(ch.id, e.target.value as ChapterStatus)
                        }
                        aria-label={`Status for ${ch.title}`}
                        className={`pr-btn-radius min-h-[38px] flex-1 border px-2.5 py-1.5 text-xs font-medium ${getStatusClasses(
                          ch.status
                        )}`}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s} className="bg-surface text-ink">
                            {ws.statusLabels[s]}
                          </option>
                        ))}
                      </select>

                      {ch.status === 'Done' ? (
                        <span className="px-2 text-xs font-medium text-primary whitespace-nowrap">
                          {ws.statusLabels.Done}
                        </span>
                      ) : (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSendToToday(ch.title, ch.subject)}
                            className={`pr-btn-radius inline-flex min-h-[38px] items-center gap-1 border px-2.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                              todayScheduledTitles.has(ch.title.trim().toLowerCase())
                                ? 'border-line bg-surface-muted/70 text-ink-muted'
                                : 'border-line bg-canvas text-ink-secondary hover:bg-primary hover:text-primary-ink hover:border-primary'
                            }`}
                          >
                            {todayScheduledTitles.has(ch.title.trim().toLowerCase()) ? (
                              <span>In Today</span>
                            ) : (
                              <>
                                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                                <span>Today</span>
                              </>
                            )}
                          </button>
                          {ch.timeBox ? (
                            <span className="px-1.5 font-mono text-xs tabular-nums text-primary whitespace-nowrap">
                              {ch.timeBox.daysBudget}d
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startChapterTimeBox(ch.id)}
                              className="pr-btn-radius inline-flex min-h-[38px] items-center gap-1 border border-line bg-canvas px-2.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer whitespace-nowrap"
                            >
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Box</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Tablet & Desktop ledger table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-[11px] font-medium text-ink-muted">
                    <th className="py-2.5 pr-4 font-medium">Item</th>
                    <th className="py-2.5 px-3 font-medium">Category</th>
                    <th className="py-2.5 px-3 font-medium">Track</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Time-Box</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredChapters.map((ch) => {
                    const hasUnits = typeof ch.totalUnits === 'number' && ch.totalUnits > 0;
                    const doneUnits = hasUnits
                      ? ch.completedUnits ?? (ch.status === 'Done' ? ch.totalUnits! : 0)
                      : 0;
                    const unitPct = hasUnits
                      ? Math.min(100, Math.round((doneUnits / ch.totalUnits!) * 100))
                      : 0;
                    const groupLabel =
                      ch.planGroup === 'core'
                        ? 'Core'
                        : ch.planGroup === 'recap'
                          ? 'Recap'
                          : ch.planGroup === 'oneshot'
                            ? 'One-Shot'
                            : ch.planGroup === 'deferred'
                              ? 'Deferred'
                              : null;
                    const metaParts = [
                      groupLabel,
                      ch.weekTag || ch.targetWindow || null,
                      typeof ch.plannedHours === 'number' && ch.plannedHours > 0
                        ? `${ch.plannedHours}h`
                        : null,
                    ].filter(Boolean);

                    return (
                    <tr key={ch.id} className="transition-colors hover:bg-surface-muted/35">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-ink leading-snug">{ch.title}</p>
                        {(metaParts.length > 0 || hasUnits || ch.notes) && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                            {hasUnits && (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-surface font-mono text-[10px] tabular-nums text-ink">
                                  <button
                                    type="button"
                                    onClick={() => stepChapterUnit(ch.id, -1)}
                                    aria-label={`Decrease completed units for ${ch.title}`}
                            disabled={doneUnits <= 0}
                                    className="px-1.5 py-0.5 text-ink-muted hover:text-ink hover:bg-surface-muted rounded-l-lg cursor-pointer"
                                  >
                                    −
                                  </button>
                                  <span className="px-1 font-semibold">
                                    {doneUnits}/{ch.totalUnits}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => stepChapterUnit(ch.id, 1)}
                                    aria-label={`Increase completed units for ${ch.title}`}
                            disabled={doneUnits >= (ch.totalUnits ?? 0)}
                                    className="px-1.5 py-0.5 text-ink-muted hover:text-ink hover:bg-surface-muted rounded-r-lg cursor-pointer"
                                  >
                                    +
                                  </button>
                                </span>
                                <span className="inline-block h-1 w-12 overflow-hidden rounded-full bg-surface-muted">
                                  <span
                                    style={{ width: `${unitPct}%`, backgroundColor: 'var(--accent-primary)' }}
                                    className="block h-full rounded-full transition-[width] duration-200"
                                  />
                                </span>
                              </span>
                            )}
                            {metaParts.length > 0 && (
                              <span className="tabular-nums text-[11px]">
                                {metaParts.join(' · ')}
                              </span>
                            )}
                            {ch.notes && <span className="text-[11px]">{ch.notes}</span>}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-ink-secondary whitespace-nowrap">
                        {ch.subject}
                      </td>
                      <td className="py-3 px-3 text-xs text-ink-muted whitespace-nowrap">
                        {ch.classLevel === 11 ? ws.groupALabel : ws.groupBLabel}
                        {ch.isBridge ? ` · ${ws.bridgeTagLabel}` : ''}
                        {ch.highRoi ? ` · ${ws.highRoiTagLabel}` : ''}
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={ch.status}
                          onChange={(e) =>
                            setChapterStatus(ch.id, e.target.value as ChapterStatus)
                          }
                          aria-label={`Status for ${ch.title}`}
                          className={`pr-btn-radius border px-2 py-1 text-xs font-medium ${getStatusClasses(
                            ch.status
                          )}`}
                        >
                          {STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s} className="bg-surface text-ink">
                              {ws.statusLabels[s]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        {ch.status === 'Done' ? (
                          <span className="text-xs text-primary">{ws.statusLabels.Done}</span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSendToToday(ch.title, ch.subject)}
                              title={
                                todayScheduledTitles.has(ch.title.trim().toLowerCase())
                                  ? 'Already in Today — open Today'
                                  : 'Send this item to Today’s tasks'
                              }
                              className={`pr-btn-radius inline-flex items-center gap-1 border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                                todayScheduledTitles.has(ch.title.trim().toLowerCase())
                                  ? 'border-line bg-surface-muted/70 text-ink-muted hover:text-ink'
                                  : 'border-line bg-canvas text-ink-secondary hover:border-primary hover:bg-primary hover:text-primary-ink'
                              }`}
                            >
                              {todayScheduledTitles.has(ch.title.trim().toLowerCase()) ? (
                                <span>In Today</span>
                              ) : (
                                <>
                                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                                  <span>Today</span>
                                </>
                              )}
                            </button>
                            {ch.timeBox ? (
                              <span className="font-mono text-xs tabular-nums text-primary px-1">
                                {ch.timeBox.daysBudget}d active
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => startChapterTimeBox(ch.id)}
                                className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                              >
                                <Clock className="h-3 w-3" />
                                Time-Box
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Stage 3 Readiness Checklist */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div className="flex items-baseline justify-between">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              {state.settings.phaseCards[2]?.title || 'Stage 3 Milestones'}
            </h2>
            <p className="text-xs text-ink-secondary">
              Add or remove milestones inside {ws.navLabels.customize}.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-primary">
            {phase3Done}/{state.phase3Milestones.length}
          </span>
        </div>

        {state.phase3Milestones.length === 0 ? (
          <p className="pr-card border-dashed py-5 text-center text-xs text-ink-muted">
            No milestones added yet. Add them in {ws.navLabels.customize}.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {state.phase3Milestones.map((m) => (
              <label
                key={m.id}
                className="flex items-start gap-3 rounded-xl bg-surface-muted/40 px-3.5 py-3 text-xs transition-colors cursor-pointer hover:bg-surface-muted/75"
              >
                <input
                  type="checkbox"
                  checked={m.done}
                  onChange={() => togglePhase3Milestone(m.id)}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <div>
                  <p
                    className={
                      m.done ? 'line-through text-ink-muted' : 'font-medium text-ink'
                    }
                  >
                    {m.label}
                  </p>
                  <p className="mt-0.5 text-ink-muted">{m.group}</p>
                </div>
              </label>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
