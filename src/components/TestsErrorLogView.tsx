import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Calendar,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  CardAccent,
  ErrorLogEntry,
  ErrorStatus,
  ExamCardConfig,
  MistakeType,
  ScheduledTest,
  Subject,
  TestType,
} from '../types/study';
import { useStudy } from '../context/StudyContext';
import { daysBetween, getTodayKey, shiftDateKey } from '../utils/storage';
import { LocalAiStrip } from './LocalAiStrip';
import { analyzeErrorPatterns, ErrorPatternInsight } from '../utils/localAiAssist';
import { initialReviewSchedule, isReviewDue, reviewDueLabel } from '../utils/reviewSchedule';
import { AssistantActionBar } from './AssistantActionBar';
import { getAssistantPageContext } from '../utils/assistantContext';

const EXAM_ACCENTS: { id: CardAccent; label: string; text: string; border: string }[] = [
  { id: 'primary', label: 'Primary', text: 'text-primary', border: 'border-primary/45' },
  { id: 'boards', label: 'Amber', text: 'text-boards', border: 'border-boards/45' },
  { id: 'jee', label: 'Accent', text: 'text-jee', border: 'border-jee/45' },
  { id: 'alert', label: 'Alert', text: 'text-alert', border: 'border-alert/45' },
];

function getExamAccent(accent: CardAccent) {
  return EXAM_ACCENTS.find((a) => a.id === accent) || EXAM_ACCENTS[0];
}

export function TestsErrorLogView() {
  const {
    state,
    selectedDate,
    addTest,
    updateTest,
    rescheduleTest,
    deleteTest,
    addErrorLog,
    updateErrorLog,
    reviewErrorLog,
    deleteErrorLog,
    updateExamCard,
    resetExamCards,
    addGrillCard,
    addScheduledTask,
    setActiveTab,
    showToast,
  } = useStudy();

  const [aiBusy, setAiBusy] = useState(false);
  const [aiInsight, setAiInsight] = useState<ErrorPatternInsight | null>(null);

  const todayScheduledTitles = useMemo(() => {
    const set = new Set<string>();
    for (const task of state.scheduledTasks ?? []) {
      if (task.date === selectedDate) {
        set.add(task.title.trim().toLowerCase());
      }
    }
    return set;
  }, [state.scheduledTasks, selectedDate]);

  const handleSendErrorToToday = (entry: ErrorLogEntry) => {
    const taskTitle = `Fix: ${entry.chapter || entry.summary}`.slice(0, 80);
    if (todayScheduledTitles.has(taskTitle.trim().toLowerCase())) {
      setActiveTab('today');
      return;
    }
    addScheduledTask({
      date: selectedDate,
      slot: entry.subject || 'Review',
      title: taskTitle,
      done: false,
    });
    showToast('Added review to Today.', 'success');
  };

  const ws = state.settings.workspace;
  const subjects = ws.subjects;
  const testTypes = ws.testTypes;
  const mistakeTypes = ws.mistakeTypes;
  const todayKey = getTodayKey();

  // Inline countdown card editor
  const [editingExamId, setEditingExamId] = useState<ExamCardConfig['id'] | null>(null);
  const [draftExamCard, setDraftExamCard] = useState<
    (ExamCardConfig & { date: string }) | null
  >(null);

  // New test form
  const [showAddTest, setShowAddTest] = useState(false);
  const [testTitle, setTestTitle] = useState('');
  const [testType, setTestType] = useState<TestType>(testTypes[0] || 'Milestone');
  const [testScope, setTestScope] = useState('');
  const [testMaxScore, setTestMaxScore] = useState('');
  const [testDate, setTestDate] = useState(
    shiftDateKey(todayKey, state.settings.testLockIntervalDays)
  );

  // Inline edit test
  const [editingTestId, setEditingTestId] = useState<string | null>(null);
  const [draftTest, setDraftTest] = useState<Partial<ScheduledTest>>({});

  // New error form
  const [errSubject, setErrSubject] = useState<Subject>(subjects[0] || 'General');
  const [errChapter, setErrChapter] = useState('');
  const [errType, setErrType] = useState<MistakeType>(mistakeTypes[0] || 'Lesson');
  const [errSummary, setErrSummary] = useState('');
  const [errTakeaway, setErrTakeaway] = useState('');

  // Inline edit error
  const [editingErrId, setEditingErrId] = useState<string | null>(null);
  const [draftErr, setDraftErr] = useState<Partial<ErrorLogEntry>>({});

  // Error filters
  const [errFilterSubject, setErrFilterSubject] = useState<'All' | Subject>('All');
  const [errFilterType, setErrFilterType] = useState<'All' | MistakeType>('All');
  const [errFilterStatus, setErrFilterStatus] = useState<'All' | ErrorStatus>('All');
  const [errSearch, setErrSearch] = useState('');

  useEffect(() => {
    if (!testTypes.includes(testType) && testTypes[0]) setTestType(testTypes[0]);
    if (!subjects.includes(errSubject) && subjects[0]) setErrSubject(subjects[0]);
    if (!mistakeTypes.includes(errType) && mistakeTypes[0]) setErrType(mistakeTypes[0]);
  }, [testTypes, subjects, mistakeTypes, testType, errSubject, errType]);

  const fixedCountdowns = useMemo(
    () =>
      state.settings.examCards.map((card) => {
        const date = state.settings.examDates[card.id] || '';
        return {
          ...card,
          date,
          daysLeft: daysBetween(todayKey, date),
        };
      }),
    [state.settings.examCards, state.settings.examDates, todayKey]
  );

  const sortedTests = useMemo(
    () =>
      [...state.tests].sort((a, b) =>
        a.scheduledDate.localeCompare(b.scheduledDate)
      ),
    [state.tests]
  );

  const scoredTests = useMemo(
    () =>
      sortedTests.filter(
        (t) =>
          t.status === 'Completed' &&
          typeof t.score === 'number' &&
          typeof t.maxScore === 'number' &&
          t.maxScore > 0
      ),
    [sortedTests]
  );

  const nextMilestone = sortedTests.find((t) => t.status === 'Upcoming');
  const nextDaysLeft = nextMilestone
    ? daysBetween(todayKey, nextMilestone.scheduledDate)
    : null;

  const filteredErrors = useMemo(() => {
    const q = errSearch.trim().toLowerCase();
    return [...state.errorLog]
      .sort((a, b) => {
        const aDue = a.status === 'Revisit' ? a.reviewDueDate ?? '9999-12-31' : '9999-12-31';
        const bDue = b.status === 'Revisit' ? b.reviewDueDate ?? '9999-12-31' : '9999-12-31';
        return aDue.localeCompare(bDue);
      })
      .filter((entry) => {
      if (errFilterSubject !== 'All' && entry.subject !== errFilterSubject) return false;
      if (errFilterType !== 'All' && entry.mistakeType !== errFilterType) return false;
      if (errFilterStatus !== 'All' && entry.status !== errFilterStatus) return false;
      if (q) {
        const hay = `${entry.chapter} ${entry.summary} ${entry.takeaway} ${entry.subject} ${entry.mistakeType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
        return true;
      });
  }, [state.errorLog, errFilterSubject, errFilterType, errFilterStatus, errSearch]);

  const openEditExam = (card: ExamCardConfig, date: string) => {
    setEditingExamId(card.id);
    setDraftExamCard({ ...card, date });
  };

  const saveEditExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftExamCard) return;
    updateExamCard(draftExamCard.id, {
      label: draftExamCard.label.trim() || 'Milestone',
      note: draftExamCard.note.trim(),
      accent: draftExamCard.accent,
      date: draftExamCard.date,
    });
    setEditingExamId(null);
    setDraftExamCard(null);
  };

  const handleAddTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testTitle.trim() || !testDate) return;
    addTest({
      title: testTitle.trim(),
      type: testType,
      scope: testScope.trim() || 'General scope',
      scheduledDate: testDate,
      status: 'Upcoming',
      maxScore: testMaxScore !== '' ? Number(testMaxScore) : undefined,
    });
    setTestTitle('');
    setTestScope('');
    setTestMaxScore('');
    setTestDate(shiftDateKey(todayKey, state.settings.testLockIntervalDays));
    setShowAddTest(false);
  };

  const saveEditTest = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    updateTest(id, {
      title: draftTest.title?.trim() || 'Milestone',
      scope: draftTest.scope?.trim() || 'General scope',
      maxScore: draftTest.maxScore,
    });
    setEditingTestId(null);
    setDraftTest({});
  };

  const handleAddError = (e: React.FormEvent) => {
    e.preventDefault();
    if (!errSummary.trim()) return;
    addErrorLog({
      date: todayKey,
      subject: errSubject,
      chapter: errChapter.trim() || 'General',
      summary: errSummary.trim(),
      mistakeType: errType,
      takeaway: errTakeaway.trim() || 'Review key lesson and apply next time.',
      status: 'Revisit',
    });
    setErrChapter('');
    setErrSummary('');
    setErrTakeaway('');
  };

  const saveEditError = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    updateErrorLog(id, {
      chapter: draftErr.chapter?.trim() || 'General',
      summary: draftErr.summary?.trim() || '',
      takeaway: draftErr.takeaway?.trim() || '',
    });
    setEditingErrId(null);
    setDraftErr({});
  };

  const openCount = state.errorLog.filter((e) => e.status === 'Revisit').length;
  const dueCount = state.errorLog.filter(
    (e) => e.status === 'Revisit' && isReviewDue(e, todayKey)
  ).length;

  return (
    <div className="space-y-5 animate-soft-in sm:space-y-7">
      <section className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="pr-heading text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
            {ws.navLabels.tests}
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            Track upcoming checks, spot repeat mistakes, and turn gaps into quick reviews.
          </p>
        </div>
      </section>

      <AssistantActionBar
        context={getAssistantPageContext('tests', {
          subject: errSubject,
          openErrors: openCount,
          dueReviews: dueCount,
          upcomingTestTitle: [...state.tests]
            .filter((t) => t.status === 'Upcoming')
            .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0]?.title,
          upcomingTestDate: [...state.tests]
            .filter((t) => t.status === 'Upcoming')
            .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0]?.scheduledDate,
        })}
        busy={aiBusy}
        onSecondary={async () => {
          setAiBusy(true);
          try {
            setAiInsight(await analyzeErrorPatterns(state));
          } finally {
            setAiBusy(false);
          }
        }}
      />

      {aiInsight && (
        <LocalAiStrip
          headline={aiInsight.headline}
          bullets={aiInsight.bullets}
          engineLabel={aiInsight.engineLabel}
          onDismiss={() => setAiInsight(null)}
          onOpenAiTab={() => setActiveTab('ai')}
          primaryAction={
            aiInsight.cards.length > 0
              ? {
                  label: `Confirm: save ${aiInsight.cards.length} review card${aiInsight.cards.length === 1 ? '' : 's'}`,
                  onClick: () => {
                    for (const card of aiInsight.cards) {
                      addGrillCard(card);
                    }
                    showToast(
                      `Saved ${aiInsight.cards.length} card${aiInsight.cards.length === 1 ? '' : 's'} to ${ws.grillTitle}.`,
                      'success'
                    );
                    setAiInsight(null);
                  },
                }
              : undefined
          }
        />
      )}

      {/* Countdown Cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {fixedCountdowns.map((exam) => {
          const isEditing = editingExamId === exam.id && draftExamCard;
          const accent = getExamAccent(exam.accent);
          const daysVal = exam.daysLeft;
          return (
            <article
              key={exam.id}
              className={`pr-panel p-4 space-y-2 transition-colors ${
                isEditing ? accent.border : ''
              }`}
            >
              {isEditing ? (
                <form onSubmit={saveEditExam} className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">
                      Customize Countdown
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        resetExamCards();
                        setEditingExamId(null);
                        setDraftExamCard(null);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset all
                    </button>
                  </div>
                  <input
                    value={draftExamCard.label}
                    onChange={(e) =>
                      setDraftExamCard({ ...draftExamCard, label: e.target.value })
                    }
                    placeholder="Milestone name"
                    className="pr-control w-full px-2.5 py-1.5 text-xs font-medium"
                  />
                  <input
                    value={draftExamCard.note}
                    onChange={(e) =>
                      setDraftExamCard({ ...draftExamCard, note: e.target.value })
                    }
                    placeholder="Subtitle / note"
                    className="pr-control w-full px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="date"
                    value={draftExamCard.date}
                    onChange={(e) =>
                      setDraftExamCard({ ...draftExamCard, date: e.target.value })
                    }
                    className="pr-control w-full px-2.5 py-1.5 font-mono text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-1">
                    {EXAM_ACCENTS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraftExamCard({ ...draftExamCard, accent: opt.id })
                        }
                        className={`pr-btn-radius border px-2 py-0.5 text-[11px] cursor-pointer ${
                          draftExamCard.accent === opt.id
                            ? `${opt.border} bg-surface-muted font-medium text-ink`
                            : 'border-line text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExamId(null);
                        setDraftExamCard(null);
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
                    <p className="text-xs text-ink-muted">{exam.note}</p>
                    <button
                      type="button"
                      onClick={() => openEditExam(exam, exam.date)}
                      aria-label={`Customize ${exam.label}`}
                      className="pr-btn-radius p-1 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  </div>
                  <h2 className="pr-heading text-sm font-bold text-ink">
                    {exam.label}
                  </h2>
                  <div className="flex items-baseline justify-between gap-2 pt-1">
                    <span
                      className={`font-mono text-2xl font-bold tabular-nums sm:text-3xl ${
                        daysVal !== null && daysVal <= 14 ? 'text-alert' : accent.text
                      }`}
                    >
                      {daysVal === null ? 'No date' : daysVal >= 0 ? `${daysVal}d` : 'Past'}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-ink-muted">
                      {exam.date || 'Set date'}
                    </span>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </section>

      {/* Score Summary & Trend (when 1+ scored checkpoints exist) */}
      {scoredTests.length >= 1 && (() => {
        const pcts = scoredTests.map((t) =>
          Math.max(0, Math.min(100, Math.round(((t.score || 0) / (t.maxScore || 1)) * 100)))
        );
        const avgPct = Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length);
        const bestPct = Math.max(...pcts);
        const latestPct = pcts[pcts.length - 1];
        const prevPct = pcts.length >= 2 ? pcts[pcts.length - 2] : null;
        const delta = prevPct !== null ? latestPct - prevPct : null;

        return (
          <section className="pr-panel overflow-hidden">
            <div className="grid grid-cols-2 divide-y divide-line/60 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-3.5 sm:px-5">
                <p className="text-[11px] font-medium text-ink-muted">Average Score</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink tabular-nums">
                  {avgPct}%
                </p>
              </div>
              <div className="px-4 py-3.5 sm:px-5">
                <p className="text-[11px] font-medium text-ink-muted">Best Score</p>
                <p className="mt-1 font-mono text-xl font-bold text-primary tabular-nums">
                  {bestPct}%
                </p>
              </div>
              <div className="px-4 py-3.5 sm:px-5">
                <p className="text-[11px] font-medium text-ink-muted">Latest Change</p>
                <p
                  className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                    delta === null || delta === 0
                      ? 'text-ink-secondary'
                      : delta > 0
                        ? 'text-recovery'
                        : 'text-alert'
                  }`}
                >
                  {delta === null
                    ? `${latestPct}%`
                    : delta > 0
                      ? `+${delta}%`
                      : delta === 0
                        ? 'Steady'
                        : `${delta}%`}
                </p>
              </div>
              <div className="px-4 py-3.5 sm:px-5">
                <p className="text-[11px] font-medium text-ink-muted">Scored</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink tabular-nums">
                  {scoredTests.length}
                </p>
              </div>
            </div>

            {scoredTests.length >= 2 && (
              <div className="border-t border-line/60 p-4 space-y-3 sm:p-5">
                <div className="flex items-baseline justify-between">
                  <h2 className="pr-heading-sm text-sm font-bold text-ink">Score Trend (%)</h2>
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    Last {Math.min(10, scoredTests.length)} {ws.milestoneLabel.toLowerCase()}s
                  </span>
                </div>
                <div className="flex items-end gap-2 h-24 pt-2">
                  {scoredTests.slice(-10).map((t) => {
                    const pct = Math.max(4, Math.min(100, Math.round(((t.score || 0) / (t.maxScore || 1)) * 100)));
                    return (
                      <div key={t.id} className="flex flex-1 flex-col items-center gap-1 min-w-0">
                        <span className="font-mono text-[10px] tabular-nums text-ink-secondary">
                          {pct}%
                        </span>
                        <div className="pr-progress-track flex h-14 w-full items-end">
                          <div
                            style={{ height: `${pct}%` }}
                            className="w-full bg-primary hud-glow-bar transition-[height] duration-200"
                            title={`${t.title}: ${t.score}/${t.maxScore}`}
                          />
                        </div>
                        <span className="w-full truncate text-center font-mono text-[10px] text-ink-muted">
                          {t.scheduledDate.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        );
      })()}

      {/* Milestone / Test Schedule */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              {state.settings.testLockIntervalDays}-Day {ws.milestoneLabel} Schedule
            </h2>
            <p className="text-xs text-ink-secondary">
              Flags a warning if any upcoming {ws.milestoneLabel.toLowerCase()} is postponed past{' '}
              <span className="font-mono tabular-nums">{state.settings.maxPostponeDays}</span> days.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {nextMilestone && nextDaysLeft !== null && (
              <span className="font-mono text-xs font-bold tabular-nums text-primary">
                Next: {nextDaysLeft >= 0 ? `in ${nextDaysLeft}d` : `${Math.abs(nextDaysLeft)}d overdue`}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowAddTest((v) => !v)}
              aria-expanded={showAddTest}
              className="pr-btn-radius inline-flex items-center gap-1.5 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Schedule {ws.milestoneLabel}
            </button>
          </div>
        </div>

        {showAddTest && (
          <form
            onSubmit={handleAddTest}
            className="grid grid-cols-1 gap-2.5 rounded-2xl bg-surface-muted/55 p-4 sm:grid-cols-2 lg:grid-cols-6"
          >
            <input
              required
              placeholder="Title..."
              aria-label={`${ws.milestoneLabel} title`}
              value={testTitle}
              onChange={(e) => setTestTitle(e.target.value)}
              className="pr-control px-3 py-2 text-xs lg:col-span-2"
            />
            <select
              value={testType}
              onChange={(e) => setTestType(e.target.value as TestType)}
              aria-label={`${ws.milestoneLabel} type`}
              className="pr-control px-3 py-2 text-xs"
            >
              {testTypes.map((t) => (
                <option key={t} value={t} className="bg-surface text-ink">
                  {t}
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              value={testDate}
              aria-label={`${ws.milestoneLabel} date`}
              onChange={(e) => setTestDate(e.target.value)}
              className="pr-control px-3 py-2 font-mono text-xs"
            />
            <input
              type="number"
              inputMode="decimal"
              min={1}
              placeholder="Max score"
              aria-label="Maximum score"
              value={testMaxScore}
              onChange={(e) => setTestMaxScore(e.target.value)}
              className="pr-control px-3 py-2 font-mono text-xs tabular-nums"
            />
            <button
              type="submit"
              className="pr-btn-radius bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              Save
            </button>
            <input
              placeholder="Scope / topics / deliverables covered"
              aria-label="Scope, topics, or deliverables covered"
              value={testScope}
              onChange={(e) => setTestScope(e.target.value)}
              className="pr-control px-3 py-2 text-xs sm:col-span-2 lg:col-span-6"
            />
          </form>
        )}

        {sortedTests.length === 0 ? (
          <p className="pr-card border-dashed py-6 text-center text-xs text-ink-muted">
            No {ws.milestoneLabel.toLowerCase()}s scheduled yet.
          </p>
        ) : (
          <div className="divide-y divide-line">
            {sortedTests.map((t) => {
              const daysLeft = daysBetween(todayKey, t.scheduledDate);
              const postponedRaw = daysBetween(t.originalDate, t.scheduledDate);
              const postponedDays = postponedRaw ?? 0;
              const isOverPostponed =
                t.status === 'Upcoming' && postponedDays > state.settings.maxPostponeDays;
              const isEditing = editingTestId === t.id;

              return (
                <article
                  key={t.id}
                  className="py-3.5 first:pt-1 last:pb-1 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => saveEditTest(e, t.id)}
                      className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-4"
                    >
                      <input
                        value={draftTest.title ?? ''}
                        onChange={(e) => setDraftTest({ ...draftTest, title: e.target.value })}
                        placeholder="Title"
                        aria-label={`Edit title for ${t.title}`}
                        className="pr-control px-2.5 py-1.5 text-xs sm:col-span-2"
                      />
                      <input
                        type="number"
                        inputMode="decimal"
                        min={1}
                        value={draftTest.maxScore ?? ''}
                        onChange={(e) =>
                          setDraftTest({
                            ...draftTest,
                            maxScore: e.target.value === '' ? undefined : Number(e.target.value),
                          })
                        }
                        placeholder="Max score"
                        aria-label={`Edit maximum score for ${t.title}`}
                        className="pr-control px-2.5 py-1.5 font-mono text-xs"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="submit"
                          className="pr-btn-radius flex-1 bg-primary px-2.5 py-1 text-xs font-semibold text-primary-ink cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTestId(null)}
                          className="pr-btn-radius border border-line px-2.5 py-1 text-xs text-ink-secondary cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                      <input
                        value={draftTest.scope ?? ''}
                        onChange={(e) => setDraftTest({ ...draftTest, scope: e.target.value })}
                        placeholder="Scope"
                        aria-label={`Edit scope for ${t.title}`}
                        className="pr-control px-2.5 py-1.5 text-xs sm:col-span-4"
                      />
                    </form>
                  ) : (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-ink">{t.title}</h3>
                        <span className="text-xs text-ink-muted">
                          {t.type} · {t.scope}
                        </span>
                      </div>

                      {isOverPostponed && (
                        <div className="pr-btn-radius inline-flex items-center gap-1.5 border border-alert/35 bg-alert-soft px-2.5 py-1 text-xs font-medium text-alert">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          Postponed +{postponedDays}d from original ({t.originalDate})
                        </div>
                      )}

                      {!isOverPostponed && postponedDays > 0 && t.status === 'Upcoming' && (
                        <p className="text-xs text-boards">
                          Rescheduled +{postponedDays}d (limit: {state.settings.maxPostponeDays}d)
                        </p>
                      )}

                      {t.status === 'Completed' && t.score !== undefined && (
                        <p className="font-mono text-xs tabular-nums text-primary">
                          Score: {t.score}
                          {t.maxScore ? ` / ${t.maxScore}` : ''}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                        t.status === 'Completed'
                          ? 'text-ink-muted'
                          : daysLeft !== null && daysLeft < 0
                            ? 'text-alert'
                            : 'text-primary'
                      }`}
                    >
                      {t.status === 'Completed'
                        ? 'Completed'
                        : daysLeft === null
                          ? 'No date'
                          : daysLeft >= 0
                            ? `${daysLeft}d left`
                            : `${Math.abs(daysLeft)}d past`}
                    </span>

                    <label className="pr-control inline-flex items-center gap-1 px-2 py-1 text-xs text-ink-secondary">
                      <Calendar className="h-3 w-3 text-ink-muted" aria-hidden="true" />
                      <input
                        type="date"
                        value={t.scheduledDate}
                        onChange={(e) => {
                          if (e.target.value) rescheduleTest(t.id, e.target.value);
                        }}
                        aria-label={`Reschedule ${t.title}`}
                        className="bg-transparent font-mono text-xs text-ink"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        updateTest(t.id, {
                          status: t.status === 'Upcoming' ? 'Completed' : 'Upcoming',
                        })
                      }
                      className="pr-btn-radius border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      {t.status === 'Upcoming' ? 'Mark Done' : 'Reopen'}
                    </button>

                    {t.status === 'Completed' && (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={t.maxScore}
                          placeholder="Score"
                          value={t.score ?? ''}
                          onChange={(e) =>
                            updateTest(t.id, {
                              score: e.target.value === '' ? undefined : Number(e.target.value),
                            })
                          }
                          aria-label={`Score for ${t.title}`}
                          className="pr-control w-16 px-2 py-1 font-mono text-xs tabular-nums"
                        />
                        <span className="font-mono text-xs text-ink-muted">/</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={1}
                          placeholder="Max"
                          value={t.maxScore ?? ''}
                          onChange={(e) =>
                            updateTest(t.id, {
                              maxScore: e.target.value === '' ? undefined : Number(e.target.value),
                            })
                          }
                          aria-label={`Max score for ${t.title}`}
                          className="pr-control w-16 px-2 py-1 font-mono text-xs tabular-nums"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingTestId(t.id);
                        setDraftTest({ title: t.title, scope: t.scope, maxScore: t.maxScore });
                      }}
                      aria-label={`Edit ${t.title}`}
                      className="pr-btn-radius p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteTest(t.id)}
                      aria-label={`Delete ${t.title}`}
                      className="pr-btn-radius p-1.5 text-ink-muted hover:bg-surface-muted hover:text-alert cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Error / Lessons Log */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              {ws.errorLogTitle}
            </h2>
            <p className="text-xs text-ink-secondary">
              Capture mistakes, blockers, or lessons. Reviews return after 1, 3, 7, then 14 days until mastered.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs tabular-nums text-alert">
              {dueCount > 0 ? `${dueCount} due · ` : ''}{openCount} to revisit
            </span>
          </div>
        </div>

        {/* Quick-add Form */}
        <form
          onSubmit={handleAddError}
          className="grid grid-cols-1 gap-2.5 rounded-2xl bg-surface-muted/55 p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <select
            value={errSubject}
            onChange={(e) => setErrSubject(e.target.value as Subject)}
            aria-label="Category"
            className="pr-control px-3 py-2 text-xs"
          >
            {subjects.map((s) => (
              <option key={s} value={s} className="bg-surface text-ink">
                {s}
              </option>
            ))}
          </select>

          <input
            placeholder="Topic / area"
            aria-label="Topic or area"
            value={errChapter}
            onChange={(e) => setErrChapter(e.target.value)}
            className="pr-control px-3 py-2 text-xs"
          />

          <select
            value={errType}
            onChange={(e) => setErrType(e.target.value as MistakeType)}
            aria-label="Issue type"
            className="pr-control px-3 py-2 text-xs"
          >
            {mistakeTypes.map((t) => (
              <option key={t} value={t} className="bg-surface text-ink">
                {t}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="pr-btn-radius bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
          >
            Log Entry
          </button>

          <input
            required
            placeholder="What went wrong or needs attention?"
            aria-label="What went wrong or needs attention"
            value={errSummary}
            onChange={(e) => setErrSummary(e.target.value)}
            className="pr-control px-3 py-2 text-xs sm:col-span-2"
          />

          <input
            placeholder="Fix / key takeaway for next time"
            aria-label="Fix or key takeaway for next time"
            value={errTakeaway}
            onChange={(e) => setErrTakeaway(e.target.value)}
            className="pr-control px-3 py-2 text-xs sm:col-span-2"
          />
        </form>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line/70 pb-3">
          <input
            type="search"
            value={errSearch}
            onChange={(e) => setErrSearch(e.target.value)}
            placeholder="Search reviews…"
            aria-label="Search review entries"
            className="pr-control min-w-[160px] flex-1 px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted sm:max-w-[220px]"
          />

          <select
            value={errFilterSubject}
            onChange={(e) => setErrFilterSubject(e.target.value as 'All' | Subject)}
            aria-label="Filter entries by category"
            className="pr-control px-2.5 py-1.5 text-xs"
          >
            <option value="All" className="bg-surface text-ink">
              All categories
            </option>
            {subjects.map((s) => (
              <option key={s} value={s} className="bg-surface text-ink">
                {s}
              </option>
            ))}
          </select>

          <select
            value={errFilterType}
            onChange={(e) => setErrFilterType(e.target.value as 'All' | MistakeType)}
            aria-label="Filter entries by type"
            className="pr-control px-2.5 py-1.5 text-xs"
          >
            <option value="All" className="bg-surface text-ink">
              All types
            </option>
            {mistakeTypes.map((t) => (
              <option key={t} value={t} className="bg-surface text-ink">
                {t}
              </option>
            ))}
          </select>

          <div
            className="inline-flex items-center gap-0.5 rounded-full bg-surface-muted/85 p-0.5"
            role="group"
            aria-label="Filter entries by status"
          >
            {(['All', 'Revisit', 'Resolved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={errFilterStatus === status}
                onClick={() => setErrFilterStatus(status)}
                className={`pr-pill px-3 py-1 text-[11px] transition-all cursor-pointer ${
                  errFilterStatus === status
                    ? 'bg-surface font-semibold text-ink shadow-xs'
                    : 'font-medium text-ink-muted hover:text-ink'
                }`}
              >
                {status}
              </button>
            ))}
          </div>

          {(errSearch.trim() ||
            errFilterSubject !== 'All' ||
            errFilterType !== 'All' ||
            errFilterStatus !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setErrSearch('');
                setErrFilterSubject('All');
                setErrFilterType('All');
                setErrFilterStatus('All');
              }}
              className="pr-pill px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {/* Entries */}
        {filteredErrors.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm font-medium text-ink">
              {state.errorLog.length === 0 ? 'No mistakes logged yet' : 'No entries match these filters'}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              {state.errorLog.length === 0
                ? 'When something goes wrong, log it above — it will return for spaced review until it sticks.'
                : 'Try clearing a filter to see more entries.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {filteredErrors.map((entry) => {
              const isEditing = editingErrId === entry.id;
              return (
                <article
                  key={entry.id}
                  className="flex flex-col gap-3 py-3.5 first:pt-1 last:pb-1 lg:flex-row sm:items-start sm:justify-between"
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => saveEditError(e, entry.id)}
                      className="flex-1 space-y-2"
                    >
                      <input
                        value={draftErr.chapter ?? ''}
                        onChange={(e) => setDraftErr({ ...draftErr, chapter: e.target.value })}
                        placeholder="Topic / area"
                        aria-label="Edit topic or area"
                        className="pr-control w-full px-2.5 py-1.5 text-xs"
                      />
                      <input
                        required
                        value={draftErr.summary ?? ''}
                        onChange={(e) => setDraftErr({ ...draftErr, summary: e.target.value })}
                        placeholder="What went wrong?"
                        aria-label="Edit what went wrong"
                        className="pr-control w-full px-2.5 py-1.5 text-xs"
                      />
                      <input
                        value={draftErr.takeaway ?? ''}
                        onChange={(e) => setDraftErr({ ...draftErr, takeaway: e.target.value })}
                        placeholder="Takeaway"
                        aria-label="Edit takeaway"
                        className="pr-control w-full px-2.5 py-1.5 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          className="pr-btn-radius bg-primary px-3 py-1 text-xs font-semibold text-primary-ink cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingErrId(null)}
                          className="pr-btn-radius border border-line px-3 py-1 text-xs text-ink-secondary cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-baseline gap-2 text-xs text-ink-muted">
                        <span className="font-medium text-ink">{entry.subject}</span>
                        <span>·</span>
                        <span>{entry.chapter}</span>
                        <span>·</span>
                        <span>{entry.mistakeType}</span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">{entry.date}</span>
                        {entry.status === 'Revisit' && (
                          <>
                            <span>·</span>
                            <span
                              className={
                                isReviewDue(entry, todayKey)
                                  ? 'font-semibold text-alert'
                                  : 'text-ink-muted'
                              }
                            >
                              {reviewDueLabel(entry, todayKey)}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-sm font-medium text-ink">{entry.summary}</p>
                      <p className="text-xs text-ink-secondary">
                        Takeaway: {entry.takeaway}
                      </p>
                    </div>
                  )}

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {entry.status === 'Revisit' && (() => {
                      const taskTitle = `Fix: ${entry.chapter || entry.summary}`.slice(0, 80);
                      const inToday = todayScheduledTitles.has(taskTitle.trim().toLowerCase());
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSendErrorToToday(entry)}
                            className={`pr-btn-radius inline-flex items-center gap-1 border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                              inToday
                                ? 'border-line bg-surface-muted/70 text-ink-muted hover:text-ink'
                                : 'border-line bg-canvas text-ink-secondary hover:border-primary hover:bg-primary hover:text-primary-ink'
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
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                window.sessionStorage.setItem('pr-grill-source', 'errors');
                              } catch {
                                // Ignore storage restrictions
                              }
                              setActiveTab('grill');
                            }}
                            title="Practice this item in Active Recall"
                            className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                          >
                            <Brain className="h-3 w-3" aria-hidden="true" />
                            <span>Practice</span>
                          </button>
                        </>
                      );
                    })()}
                    {entry.status === 'Revisit' && isReviewDue(entry, todayKey) && (
                      <>
                        <button
                          type="button"
                          onClick={() => reviewErrorLog(entry.id, false)}
                          className="pr-btn-radius border border-alert/35 bg-alert-soft px-3 py-1.5 text-xs font-semibold text-alert cursor-pointer"
                        >
                          Still shaky
                        </button>
                        <button
                          type="button"
                          onClick={() => reviewErrorLog(entry.id, true)}
                          className="pr-btn-radius border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink cursor-pointer"
                        >
                          Got it
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        updateErrorLog(
                          entry.id,
                          entry.status === 'Revisit'
                            ? { status: 'Resolved' }
                            : { status: 'Revisit', ...initialReviewSchedule(todayKey) }
                        )
                      }
                      className={`pr-btn-radius border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        entry.status === 'Resolved'
                          ? 'border-primary/35 bg-primary-soft text-primary'
                          : 'border-alert/35 bg-alert-soft text-alert'
                      }`}
                    >
                      {entry.status}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingErrId(entry.id);
                        setDraftErr({
                          chapter: entry.chapter,
                          summary: entry.summary,
                          takeaway: entry.takeaway,
                        });
                      }}
                      aria-label={`Edit entry: ${entry.summary}`}
                      className="pr-btn-radius p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteErrorLog(entry.id)}
                      aria-label={`Delete entry: ${entry.summary}`}
                      className="pr-btn-radius p-1.5 text-ink-muted hover:bg-surface-muted hover:text-alert cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
