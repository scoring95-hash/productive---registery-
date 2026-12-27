import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  CardAccent,
  ErrorStatus,
  ExamCardConfig,
  MistakeType,
  Subject,
  TestType,
} from '../types/study';
import { useStudy } from '../context/StudyContext';
import { daysBetween, getTodayKey, shiftDateKey } from '../utils/storage';

const EXAM_ACCENTS: { id: CardAccent; label: string; text: string; border: string }[] = [
  { id: 'primary', label: 'Sage', text: 'text-primary', border: 'border-primary/45' },
  { id: 'boards', label: 'Ochre', text: 'text-boards', border: 'border-boards/45' },
  { id: 'jee', label: 'Slate', text: 'text-jee', border: 'border-jee/45' },
  { id: 'alert', label: 'Brick', text: 'text-alert', border: 'border-alert/45' },
];

function getExamAccent(accent: CardAccent) {
  return EXAM_ACCENTS.find((a) => a.id === accent) || EXAM_ACCENTS[0];
}

export function TestsErrorLogView() {
  const {
    state,
    addTest,
    updateTest,
    rescheduleTest,
    deleteTest,
    addErrorLog,
    updateErrorLog,
    deleteErrorLog,
    updateExamCard,
    resetExamCards,
  } = useStudy();

  const ws = state.settings.workspace;
  const subjects = ws.subjects;
  const testTypes = ws.testTypes;
  const mistakeTypes = ws.mistakeTypes;
  const todayKey = getTodayKey();

  // Inline exam card customization
  const [editingExamId, setEditingExamId] = useState<ExamCardConfig['id'] | null>(null);
  const [draftExamCard, setDraftExamCard] = useState<
    (ExamCardConfig & { date: string }) | null
  >(null);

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

  // New test form
  const [showAddTest, setShowAddTest] = useState(false);
  const [testTitle, setTestTitle] = useState('');
  const [testType, setTestType] = useState<TestType>(testTypes[0] || 'Milestone');
  const [testScope, setTestScope] = useState('');
  const [testDate, setTestDate] = useState(
    shiftDateKey(todayKey, state.settings.testLockIntervalDays)
  );

  // New error form
  const [errSubject, setErrSubject] = useState<Subject>(subjects[0] || 'General');
  const [errChapter, setErrChapter] = useState('');
  const [errType, setErrType] = useState<MistakeType>(mistakeTypes[0] || 'Conceptual');
  const [errSummary, setErrSummary] = useState('');
  const [errTakeaway, setErrTakeaway] = useState('');

  // Error filters
  const [errFilterSubject, setErrFilterSubject] = useState<'All' | Subject>('All');
  const [errFilterType, setErrFilterType] = useState<'All' | MistakeType>('All');
  const [errFilterStatus, setErrFilterStatus] = useState<'All' | ErrorStatus>('All');

  useEffect(() => {
    if (!testTypes.includes(testType) && testTypes[0]) setTestType(testTypes[0]);
    if (!subjects.includes(errSubject) && subjects[0]) setErrSubject(subjects[0]);
    if (!mistakeTypes.includes(errType) && mistakeTypes[0]) setErrType(mistakeTypes[0]);
  }, [testTypes, subjects, mistakeTypes, testType, errSubject, errType]);

  const fixedCountdowns = useMemo(
    () =>
      state.settings.examCards.map((card) => {
        const date = state.settings.examDates[card.id];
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

  const nextMilestone = sortedTests.find((t) => t.status === 'Upcoming');
  const nextDaysLeft = nextMilestone
    ? daysBetween(todayKey, nextMilestone.scheduledDate)
    : null;

  const filteredErrors = useMemo(() => {
    return state.errorLog.filter((entry) => {
      if (errFilterSubject !== 'All' && entry.subject !== errFilterSubject) return false;
      if (errFilterType !== 'All' && entry.mistakeType !== errFilterType) return false;
      if (errFilterStatus !== 'All' && entry.status !== errFilterStatus) return false;
      return true;
    });
  }, [state.errorLog, errFilterSubject, errFilterType, errFilterStatus]);

  const handleAddTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testTitle.trim()) return;
    addTest({
      title: testTitle.trim(),
      type: testType,
      scope: testScope.trim() || 'Cumulative syllabus',
      scheduledDate: testDate,
      status: 'Upcoming',
    });
    setTestTitle('');
    setTestScope('');
    setTestDate(shiftDateKey(todayKey, state.settings.testLockIntervalDays));
    setShowAddTest(false);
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
      takeaway: errTakeaway.trim() || 'Revise concept and re-attempt similar question.',
      status: 'Revisit',
    });
    setErrChapter('');
    setErrSummary('');
    setErrTakeaway('');
  };

  const openCount = state.errorLog.filter((e) => e.status === 'Revisit').length;

  return (
    <div className="space-y-6 animate-soft-in">
      <section>
        <p className="text-xs text-ink-muted">
          {state.settings.testLockIntervalDays}-Day Lock · Fixed Countdowns · {ws.errorLogTitle}
        </p>
        <h1 className="font-editorial text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          {ws.milestoneLabel}s & {ws.errorLogTitle}
        </h1>
      </section>

      {/* Fixed Exam Countdown Cards (Customizable inline) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {fixedCountdowns.map((exam) => {
          const isEditing = editingExamId === exam.id && draftExamCard;
          const accent = getExamAccent(exam.accent);
          return (
            <article
              key={exam.id}
              className={`rounded-xl border p-5 space-y-2 transition-colors ${
                isEditing ? `${accent.border} bg-surface` : 'border-line bg-surface'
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
                    placeholder="Exam name"
                    className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink"
                  />
                  <input
                    value={draftExamCard.note}
                    onChange={(e) =>
                      setDraftExamCard({ ...draftExamCard, note: e.target.value })
                    }
                    placeholder="Subtitle / priority note"
                    className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
                  />
                  <input
                    type="date"
                    value={draftExamCard.date}
                    onChange={(e) =>
                      setDraftExamCard({ ...draftExamCard, date: e.target.value })
                    }
                    className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                  <div className="flex flex-wrap items-center gap-1">
                    {EXAM_ACCENTS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraftExamCard({ ...draftExamCard, accent: opt.id })
                        }
                        className={`rounded border px-2 py-0.5 text-[11px] cursor-pointer ${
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
                      className="rounded-md border border-line px-2.5 py-1 text-xs text-ink-secondary hover:bg-surface-muted cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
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
                      className="rounded p-1 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  </div>
                  <h2 className="font-editorial text-base font-semibold text-ink">
                    {exam.label}
                  </h2>
                  <div className="flex items-baseline justify-between gap-2 pt-1.5">
                    <span
                      className={`font-mono text-3xl font-semibold tabular-nums ${
                        exam.daysLeft <= 14 ? 'text-alert' : accent.text
                      }`}
                    >
                      {exam.daysLeft >= 0 ? `${exam.daysLeft}d` : 'Past'}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-ink-muted">
                      {exam.date}
                    </span>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </section>

      {/* 14-Day Test-Lock Countdown & Flexible Scheduler */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-editorial text-lg font-semibold text-ink">
              {state.settings.testLockIntervalDays}-Day Test-Lock Schedule
            </h2>
            <p className="text-xs text-ink-muted">
              Flexible dates allowed—flags a warning if any milestone test is postponed past{' '}
              <span className="font-mono tabular-nums">
                {state.settings.maxPostponeDays}
              </span>{' '}
              days.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {nextMilestone && nextDaysLeft !== null && (
              <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                Next lock: {nextDaysLeft >= 0 ? `in ${nextDaysLeft}d` : `${Math.abs(nextDaysLeft)}d overdue`}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowAddTest((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Schedule Test
            </button>
          </div>
        </div>

        {showAddTest && (
          <form
            onSubmit={handleAddTest}
            className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-canvas p-4 sm:grid-cols-2 lg:grid-cols-5"
          >
            <input
              required
              placeholder="Test title (e.g. PW Milestone 02)"
              value={testTitle}
              onChange={(e) => setTestTitle(e.target.value)}
              className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink lg:col-span-2"
            />
            <select
              value={testType}
              onChange={(e) => setTestType(e.target.value as TestType)}
              className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
            >
              {testTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              value={testDate}
              onChange={(e) => setTestDate(e.target.value)}
              className="rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
            <button
              type="submit"
              className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              Save Test
            </button>
            <input
              placeholder="Syllabus scope (chapters covered)"
              value={testScope}
              onChange={(e) => setTestScope(e.target.value)}
              className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink sm:col-span-2 lg:col-span-5"
            />
          </form>
        )}

        {sortedTests.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong py-6 text-center text-xs text-ink-muted">
            No milestone tests scheduled yet.
          </p>
        ) : (
          <div className="divide-y divide-line">
            {sortedTests.map((t) => {
              const daysLeft = daysBetween(todayKey, t.scheduledDate);
              const postponedDays = daysBetween(t.originalDate, t.scheduledDate);
              const isOverPostponed =
                t.status === 'Upcoming' &&
                postponedDays > state.settings.maxPostponeDays;

              return (
                <article
                  key={t.id}
                  className="py-4 first:pt-1 last:pb-1 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink">{t.title}</h3>
                      <span className="text-xs text-ink-muted">
                        {t.type} · {t.scope}
                      </span>
                    </div>

                    {isOverPostponed && (
                      <div className="inline-flex items-center gap-1.5 rounded-md border border-alert/30 bg-alert-soft px-2.5 py-1 text-xs font-medium text-alert">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        Postponed +{postponedDays} days from original lock ({t.originalDate})
                      </div>
                    )}

                    {!isOverPostponed && postponedDays > 0 && t.status === 'Upcoming' && (
                      <p className="text-xs text-boards">
                        Rescheduled +{postponedDays}d (threshold: {state.settings.maxPostponeDays}d)
                      </p>
                    )}

                    {t.status === 'Completed' && t.score !== undefined && (
                      <p className="font-mono text-xs tabular-nums text-primary">
                        Score: {t.score}
                        {t.maxScore ? ` / ${t.maxScore}` : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                        t.status === 'Completed'
                          ? 'text-ink-muted'
                          : daysLeft < 0
                            ? 'text-alert'
                            : 'text-primary'
                      }`}
                    >
                      {t.status === 'Completed'
                        ? 'Completed'
                        : daysLeft >= 0
                          ? `${daysLeft}d left`
                          : `${Math.abs(daysLeft)}d past`}
                    </span>

                    <label className="inline-flex items-center gap-1 rounded-md border border-line bg-canvas px-2 py-1 text-xs text-ink-secondary">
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
                      className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      {t.status === 'Upcoming' ? 'Mark Done' : 'Reopen'}
                    </button>

                    {t.status === 'Completed' && (
                      <input
                        type="number"
                        min={0}
                        placeholder="Score"
                        value={t.score ?? ''}
                        onChange={(e) =>
                          updateTest(t.id, {
                            score: e.target.value === '' ? undefined : Number(e.target.value),
                          })
                        }
                        aria-label={`Score for ${t.title}`}
                        className="w-20 rounded-md border border-line bg-canvas px-2 py-1 font-mono text-xs tabular-nums text-ink"
                      />
                    )}

                    <button
                      type="button"
                      onClick={() => deleteTest(t.id)}
                      aria-label={`Delete ${t.title}`}
                      className="rounded p-1.5 text-ink-muted hover:bg-surface-muted hover:text-alert cursor-pointer"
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

      {/* Mistake / Error Log */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-editorial text-lg font-semibold text-ink">
              {ws.errorLogTitle}
            </h2>
            <p className="text-xs text-ink-muted">
              Overcome pillar — capture wrong moves or blockers and turn them into sharp takeaways.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-alert">
            {openCount} to revisit
          </span>
        </div>

        {/* Quick-add Form */}
        <form
          onSubmit={handleAddError}
          className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-canvas p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <select
            value={errSubject}
            onChange={(e) => setErrSubject(e.target.value as Subject)}
            aria-label="Error subject"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
          >
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <input
            placeholder="Topic / chapter"
            value={errChapter}
            onChange={(e) => setErrChapter(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
          />

          <select
            value={errType}
            onChange={(e) => setErrType(e.target.value as MistakeType)}
            aria-label="Issue type"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
          >
            {mistakeTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
          >
            Log Entry
          </button>

          <input
            required
            placeholder="What went wrong or got skipped?"
            value={errSummary}
            onChange={(e) => setErrSummary(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink sm:col-span-2"
          />

          <input
            placeholder="Fix / key takeaway for next revision"
            value={errTakeaway}
            onChange={(e) => setErrTakeaway(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink sm:col-span-2"
          />
        </form>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          <select
            value={errFilterSubject}
            onChange={(e) => setErrFilterSubject(e.target.value as 'All' | Subject)}
            aria-label="Filter errors by category"
            className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
          >
            <option value="All">All categories</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={errFilterType}
            onChange={(e) => setErrFilterType(e.target.value as 'All' | MistakeType)}
            aria-label="Filter errors by type"
            className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
          >
            <option value="All">All types</option>
            {mistakeTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 rounded-lg bg-surface-muted p-1">
            {(['All', 'Revisit', 'Resolved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setErrFilterStatus(status)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  errFilterStatus === status
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {/* Entries */}
        {filteredErrors.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-muted">
            No error log entries match these filters.
          </p>
        ) : (
          <div className="divide-y divide-line">
            {filteredErrors.map((entry) => (
              <article
                key={entry.id}
                className="flex flex-col gap-3 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-baseline gap-2 text-xs text-ink-muted">
                    <span className="font-medium text-ink">{entry.subject}</span>
                    <span>·</span>
                    <span>{entry.chapter}</span>
                    <span>·</span>
                    <span>{entry.mistakeType}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">{entry.date}</span>
                  </div>
                  <p className="text-sm font-medium text-ink">{entry.summary}</p>
                  <p className="text-xs text-ink-secondary">
                    Takeaway: {entry.takeaway}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateErrorLog(entry.id, {
                        status: entry.status === 'Revisit' ? 'Resolved' : 'Revisit',
                      })
                    }
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      entry.status === 'Resolved'
                        ? 'border-primary/25 bg-primary-soft text-primary'
                        : 'border-alert/30 bg-alert-soft text-alert'
                    }`}
                  >
                    {entry.status}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteErrorLog(entry.id)}
                    aria-label="Delete error entry"
                    className="rounded p-1.5 text-ink-muted hover:bg-surface-muted hover:text-alert cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
