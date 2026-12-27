import React, { useMemo, useState } from 'react';
import { Clock, Pencil, Plus, RotateCcw, Search, X } from 'lucide-react';
import {
  CardAccent,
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
  getExecutionBlocks,
  getTodayKey,
} from '../utils/storage';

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
    updateSettings,
    updatePhaseCard,
    resetPhaseCards,
    addChapter,
    setChapterStatus,
    startChapterTimeBox,
    clearChapterTimeBox,
    togglePhase3Milestone,
  } = useStudy();

  const ws = state.settings.workspace;
  const subjectFilters = useMemo(() => ['All', ...ws.subjects], [ws.subjects]);
  const todayKey = getTodayKey();
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [classFilter, setClassFilter] = useState<'all' | '11' | '12'>('all');
  const [statusFilter, setStatusFilter] = useState<'All' | ChapterStatus>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Quick-add item inline
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState<Subject>(ws.subjects[0] || 'General');
  const [newLevel, setNewLevel] = useState<ClassLevel>(12);
  const [newStatus, setNewStatus] = useState<ChapterStatus>('Priority Pending');
  const [newIsBridge, setNewIsBridge] = useState(false);
  const [newHighRoi, setNewHighRoi] = useState(false);
  const [newNotes, setNewNotes] = useState('');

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
    addChapter({
      title: newTitle.trim(),
      subject: ws.subjects.includes(newSubject) ? newSubject : ws.subjects[0] || 'General',
      classLevel: newLevel,
      status: newStatus,
      isBridge: newLevel === 11 ? newIsBridge : false,
      highRoi: newHighRoi,
      notes: newNotes.trim() || undefined,
    });
    setNewTitle('');
    setNewNotes('');
    setNewIsBridge(false);
    setNewHighRoi(false);
    setShowAdd(false);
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

  // Filtered ledger
  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.chapters.filter((ch) => {
      if (subjectFilter !== 'All' && ch.subject !== subjectFilter) return false;
      if (classFilter !== 'all' && String(ch.classLevel) !== classFilter) return false;
      if (statusFilter !== 'All' && ch.status !== statusFilter) return false;
      if (q && !`${ch.title} ${ch.subject} ${ch.notes || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [state.chapters, subjectFilter, classFilter, statusFilter, searchQuery]);

  const targetMainPct = state.settings.main12SplitPct;
  const targetSecondaryPct = 100 - targetMainPct;

  return (
    <div className="space-y-4 animate-soft-in">
      <section className="flex flex-col gap-3 border-l-2 border-primary pl-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-primary">
            3-Stage Roadmap · {targetMainPct}/{targetSecondaryPct} Split · Time-Boxer
          </p>
          <h1 className="pr-heading text-xl font-bold text-ink sm:text-2xl">
            {ws.navLabels.syllabus}
          </h1>
        </div>
        <div className="pr-card inline-flex items-center gap-1 bg-surface-muted/60 p-1 text-xs">
          {([1, 2, 3] as const).map((phase) => (
            <button
              key={phase}
              type="button"
              onClick={() => updateSettings({ activePhase: phase })}
              className={`pr-btn-radius px-3 py-1.5 font-mono text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                state.settings.activePhase === phase
                  ? 'bg-primary font-bold text-primary-ink'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Stage {phase}
            </button>
          ))}
        </div>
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
                    className="pr-control w-full px-2.5 py-1.5 text-xs"
                  />

                  <input
                    value={draftPhaseCard.title}
                    onChange={(e) =>
                      setDraftPhaseCard({ ...draftPhaseCard, title: e.target.value })
                    }
                    placeholder="Card title"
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
                    className="pr-control w-full px-2.5 py-1.5 text-xs"
                  />

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-ink-muted mr-1">Accent:</span>
                    {ACCENT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraftPhaseCard({ ...draftPhaseCard, accent: opt.id })
                        }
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
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <h2 className="pr-heading text-base font-bold text-ink">
                    {card.title}
                  </h2>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    {card.description}
                  </p>
                  <div className="pr-progress-track h-1.5">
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

      {/* Filterable Ledger + Quick Add */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              {ws.groupALabel} & {ws.groupBLabel} Ledger
            </h2>
            <p className="text-xs text-ink-secondary">
              Update status in 1 click, add new {ws.itemPlural} inline, or batch edit in {ws.navLabels.customize}.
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
                className="pr-control w-full pl-8 pr-3 py-1.5 text-xs placeholder:text-ink-muted"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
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
            className="pr-card grid grid-cols-1 gap-2.5 bg-canvas/70 p-3.5 sm:grid-cols-2 lg:grid-cols-6"
          >
            <input
              required
              placeholder={`Title of ${ws.itemPlural.replace(/s$/, '')}...`}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="pr-control px-3 py-1.5 text-xs lg:col-span-2"
            />
            <select
              value={newSubject}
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
            <input
              placeholder="Optional note..."
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              className="pr-control px-3 py-1.5 text-xs sm:col-span-2 lg:col-span-4"
            />
            <div className="flex items-center gap-4 text-xs text-ink-secondary sm:col-span-2">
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
                className={`pr-btn-radius px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  subjectFilter === subj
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
        </div>

        {/* Rows */}
        {filteredChapters.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-muted">
            No {ws.itemPlural} match these filters yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                  <th className="py-2.5 pr-4">Item</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Track</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 text-right">Time-Box</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredChapters.map((ch) => (
                  <tr key={ch.id} className="transition-colors hover:bg-surface-muted/35">
                    <td className="py-3 pr-4">
                      <p className="font-medium text-ink">{ch.title}</p>
                      {ch.notes && (
                        <p className="mt-0.5 text-xs text-ink-muted">{ch.notes}</p>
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
                      ) : ch.timeBox ? (
                        <span className="font-mono text-xs tabular-nums text-primary">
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
                className="pr-card flex items-start gap-3 bg-canvas/60 px-3.5 py-3 text-xs cursor-pointer hover:bg-surface-muted/45"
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
