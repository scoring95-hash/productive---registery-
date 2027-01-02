import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Pencil,
  RotateCcw,
  Target,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import type { ExamRevisionSettings } from '../types/study';
import {
  buildExamRevisionTasks,
  DEFAULT_EXAM_REVISION_SETTINGS,
  getExamRevisionPlan,
  normalizeExamRevisionSettings,
} from '../utils/examRevision';
import { reviewDueLabel } from '../utils/reviewSchedule';
import { getTodayKey } from '../utils/storage';

function progressPct(done: number, target: number): number {
  if (target <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((done / target) * 100)));
}

export function ExamCountdownRevisionPanel() {
  const { state, setActiveTab, updateSettings, addScheduledTasksBatch, showToast } =
    useStudy();
  const todayKey = getTodayKey();
  const plan = useMemo(() => getExamRevisionPlan(state, todayKey), [state, todayKey]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ExamRevisionSettings>(plan.settings);

  useEffect(() => {
    if (!editing) setDraft(plan.settings);
  }, [editing, plan.settings]);

  const saveSettings = (next: ExamRevisionSettings) => {
    const clean = normalizeExamRevisionSettings(next);
    const jee = clean.exams.find((exam) => exam.id === 'jeeMain');
    const cbse = clean.exams.find((exam) => exam.id === 'cbseBoards');
    updateSettings({
      examRevision: clean,
      examDates: {
        ...state.settings.examDates,
        jeeMain: jee?.date ?? state.settings.examDates.jeeMain,
        cbseBoards: cbse?.date ?? state.settings.examDates.cbseBoards,
      },
      examCards: state.settings.examCards.map((card) => {
        const exam = clean.exams.find((item) => item.id === card.id);
        return exam ? { ...card, label: exam.name, note: `Starts ${exam.date} · editable` } : card;
      }),
    });
    setDraft(clean);
    setEditing(false);
    showToast('Exam revision settings saved on this device.', 'success');
  };

  const addTodayTargets = () => {
    const tasks = buildExamRevisionTasks(plan, todayKey, state.scheduledTasks ?? []);
    if (tasks.length === 0) {
      showToast('Today’s exam revision targets are already in Today.', 'info');
      setActiveTab('today');
      return;
    }
    addScheduledTasksBatch(tasks);
    showToast(
      `${tasks.length} exam revision target${tasks.length === 1 ? '' : 's'} added to Today. Complete the work, then mark each one done.`,
      'success'
    );
  };

  if (!plan.settings.enabled && !editing) {
    return (
      <section aria-label="Exam countdown revision" className="pr-panel px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold text-ink">Exam countdown revision is off</p>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-surface-muted px-4 text-xs font-bold text-ink cursor-pointer"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" /> Edit / turn on
          </button>
        </div>
      </section>
    );
  }

  const minutePct = progressPct(
    plan.loggedRevisionMinutes,
    plan.settings.dailyRevisionMinutes
  );
  const errorPct = progressPct(
    plan.reviewedErrorsToday,
    plan.settings.dailyErrorReviewCount
  );

  return (
    <section
      aria-labelledby="exam-revision-heading"
      className="pr-panel overflow-hidden px-4 py-4 sm:px-5 sm:py-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Exam countdown revision
          </p>
          <h2
            id="exam-revision-heading"
            className="pr-heading mt-1 text-xl font-semibold tracking-[-0.02em] text-ink"
          >
            {plan.nearest
              ? `${plan.nearest.name}: ${plan.nearest.label}`
              : 'Set the next exam cycle'}
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-muted">
            {plan.phaseLabel} Targets count real logged work and reviewed mistakes — opening
            this panel earns nothing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing((value) => !value)}
          aria-expanded={editing}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-surface-muted px-4 text-xs font-bold text-ink cursor-pointer"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
          {editing ? 'Close editor' : 'Edit exams & targets'}
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {plan.countdowns.map((exam) => (
          <article
            key={exam.id}
            className="rounded-2xl bg-surface-muted/55 px-4 py-3"
            aria-label={`${exam.name} starts ${exam.date}, ${exam.label}`}
          >
            <p className="text-xs font-bold text-ink">{exam.name}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums tracking-[-0.03em] text-ink">
              {exam.daysLeft >= 0 ? exam.daysLeft : 0}
              <span className="ml-1 text-sm font-semibold text-ink-muted">
                {exam.daysLeft === 1 ? 'day' : 'days'}
              </span>
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              Starts {exam.date} · {exam.label}
            </p>
          </article>
        ))}
      </div>

      {editing && (
        <form
          className="mt-4 rounded-2xl border border-line/70 bg-surface/70 px-4 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            saveSettings(draft);
          }}
        >
          <h3 className="text-sm font-bold text-ink">Editable revision settings</h3>
          <p className="mt-1 text-xs text-ink-muted">
            Saved only in your local Productive Registry workspace. No new student data is
            collected or sent anywhere.
          </p>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {draft.exams.map((exam, index) => (
              <fieldset key={exam.id} className="grid gap-2">
                <legend className="text-xs font-bold text-ink">
                  {index === 0 ? 'First exam' : 'Second exam'}
                </legend>
                <label className="grid gap-1 text-xs font-semibold text-ink-muted">
                  Exam name
                  <input
                    value={exam.name}
                    maxLength={60}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        exams: current.exams.map((item) =>
                          item.id === exam.id ? { ...item, name: event.target.value } : item
                        ),
                      }))
                    }
                    className="min-h-[44px] rounded-xl border border-line bg-surface px-3 text-sm text-ink"
                  />
                </label>
                <label className="grid gap-1 text-xs font-semibold text-ink-muted">
                  Start date
                  <input
                    type="date"
                    required
                    value={exam.date}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        exams: current.exams.map((item) =>
                          item.id === exam.id ? { ...item, date: event.target.value } : item
                        ),
                      }))
                    }
                    className="min-h-[44px] rounded-xl border border-line bg-surface px-3 text-sm text-ink"
                  />
                </label>
              </fieldset>
            ))}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold text-ink-muted">
              Daily revision minutes
              <input
                type="number"
                min={15}
                max={480}
                step={5}
                value={draft.dailyRevisionMinutes}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    dailyRevisionMinutes: Number(event.target.value),
                  }))
                }
                className="min-h-[44px] rounded-xl border border-line bg-surface px-3 text-sm text-ink"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-ink-muted">
              Daily chapter targets
              <input
                type="number"
                min={1}
                max={10}
                value={draft.dailyChapterTarget}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    dailyChapterTarget: Number(event.target.value),
                  }))
                }
                className="min-h-[44px] rounded-xl border border-line bg-surface px-3 text-sm text-ink"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-ink-muted">
              Daily error reviews
              <input
                type="number"
                min={1}
                max={30}
                value={draft.dailyErrorReviewCount}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    dailyErrorReviewCount: Number(event.target.value),
                  }))
                }
                className="min-h-[44px] rounded-xl border border-line bg-surface px-3 text-sm text-ink"
              />
            </label>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {[
              ['enabled', 'Show countdown revision'],
              ['errorReviewEnabled', 'Include error-log review'],
              ['errorReviewDueOnly', 'Due errors only'],
            ].map(([key, label]) => (
              <label
                key={key}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-surface-muted/55 px-3 text-xs font-semibold text-ink"
              >
                <input
                  type="checkbox"
                  checked={Boolean(draft[key as keyof ExamRevisionSettings])}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, [key]: event.target.checked }))
                  }
                  className="h-5 w-5"
                />
                {label}
              </label>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="submit"
              className="min-h-[44px] rounded-full bg-primary px-5 text-xs font-bold text-white cursor-pointer"
            >
              Save settings
            </button>
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_EXAM_REVISION_SETTINGS)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-surface-muted px-4 text-xs font-bold text-ink cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset JEE / CBSE defaults
            </button>
          </div>
        </form>
      )}

      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        <article className="rounded-2xl bg-surface-muted/45 px-4 py-3">
          <p className="flex items-center gap-2 text-xs font-bold text-ink">
            <Target className="h-4 w-4 text-primary" aria-hidden="true" />
            Daily revision target
          </p>
          <p className="mt-2 text-sm font-semibold tabular-nums text-ink">
            {plan.loggedRevisionMinutes} / {plan.settings.dailyRevisionMinutes} min logged
          </p>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-line/60"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={plan.settings.dailyRevisionMinutes}
            aria-valuenow={Math.min(
              plan.loggedRevisionMinutes,
              plan.settings.dailyRevisionMinutes
            )}
            aria-label="Daily revision minutes"
          >
            <div className="h-full rounded-full bg-primary" style={{ width: `${minutePct}%` }} />
          </div>
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            {plan.chapterPriorities.length > 0
              ? `Close ${plan.chapterPriorities
                  .map((chapter) => `${chapter.subject} · ${chapter.title}`)
                  .join('; ')} with questions.`
              : `Close ${plan.settings.dailyChapterTarget} priority chapter${
                  plan.settings.dailyChapterTarget === 1 ? '' : 's'
                } with questions.`}
          </p>
        </article>

        <article className="rounded-2xl bg-surface-muted/45 px-4 py-3">
          <p className="flex items-center gap-2 text-xs font-bold text-ink">
            <AlertTriangle className="h-4 w-4 text-alert" aria-hidden="true" />
            Error-log review
          </p>
          {plan.settings.errorReviewEnabled ? (
            <>
              <p className="mt-2 text-sm font-semibold tabular-nums text-ink">
                {plan.reviewedErrorsToday} / {plan.settings.dailyErrorReviewCount} reviewed today
              </p>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-line/60"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={plan.settings.dailyErrorReviewCount}
                aria-valuenow={Math.min(
                  plan.reviewedErrorsToday,
                  plan.settings.dailyErrorReviewCount
                )}
                aria-label="Daily error reviews"
              >
                <div className="h-full rounded-full bg-alert" style={{ width: `${errorPct}%` }} />
              </div>
              <p className="mt-2 text-xs text-ink-muted">
                {plan.dueErrorCount} due · {plan.openErrorCount} open. Re-solve before reading
                the takeaway.
              </p>
            </>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              Error review is off in your editable settings.
            </p>
          )}
        </article>

        <article className="rounded-2xl bg-surface-muted/45 px-4 py-3">
          <p className="flex items-center gap-2 text-xs font-bold text-ink">
            <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />
            Active completion
          </p>
          <p className="mt-2 text-sm font-semibold tabular-nums text-ink">
            {plan.completedScheduledTargetCount} / {plan.scheduledTargetCount} scheduled targets
            done
          </p>
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            Add the targets to Today, do the timed work, then mark them done there. No
            one-click completion here.
          </p>
          <button
            type="button"
            onClick={addTodayTargets}
            className="mt-3 min-h-[44px] w-full rounded-full bg-primary px-4 text-xs font-bold text-white cursor-pointer"
          >
            Add today’s targets to Today
          </button>
        </article>
      </div>

      {plan.settings.errorReviewEnabled && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink">Review queue</h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('tests')}
                className="min-h-[44px] rounded-full bg-surface-muted px-4 text-xs font-bold text-ink cursor-pointer"
              >
                Open error log
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('grill')}
                className="min-h-[44px] rounded-full bg-surface-muted px-4 text-xs font-bold text-ink cursor-pointer"
              >
                Start recall
              </button>
            </div>
          </div>
          {plan.errorQueue.length > 0 ? (
            <ul className="mt-2 divide-y divide-line/60">
              {plan.errorQueue.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <span className="font-semibold text-ink">
                    {entry.subject} · {entry.chapter}
                  </span>
                  <span className="text-ink-muted">
                    {entry.mistakeType} · {reviewDueLabel(entry, todayKey)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 rounded-2xl bg-surface-muted/45 px-4 py-3 text-xs text-ink-muted">
              No {plan.settings.errorReviewDueOnly ? 'due ' : ''}open errors in the queue.
              Log the next real mistake after a timed set so tomorrow has something honest to
              review.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
