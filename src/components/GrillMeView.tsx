import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Flame,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { MistakeType, Subject } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { BUILTIN_GRILL_BANK, GrillQuestion } from '../data/grillBank';
import { getTodayKey } from '../utils/storage';

type GrillSource = 'mixed' | 'errors' | 'bridge' | 'custom';
type GrillLevel = 'All' | 'Board' | 'JEE Main';

interface ActiveItem {
  id: string;
  kind: 'question' | 'error';
  subject: Subject;
  chapter: string;
  badge: string;
  prompt: string;
  answer: string;
  formulaCue?: string;
  errorLogId?: string;
  mistakeType?: MistakeType;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function GrillMeView() {
  const {
    state,
    updateErrorLog,
    addErrorLog,
    addGrillCard,
    deleteGrillCard,
    showToast,
  } = useStudy();

  const ws = state.settings.workspace;
  const subjects = ws.subjects;
  const subjectFilters = useMemo(() => ['All', ...subjects], [subjects]);

  const [source, setSource] = useState<GrillSource>('mixed');
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [levelFilter, setLevelFilter] = useState<GrillLevel>('All');
  const [secondsPerCard, setSecondsPerCard] = useState<number>(60); // 0 = untimed

  // Session state
  const [sessionActive, setSessionActive] = useState(false);
  const [queue, setQueue] = useState<ActiveItem[]>([]);
  const [index, setIndex] = useState(0);
  const [draftAnswer, setDraftAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [gotItIds, setGotItIds] = useState<string[]>([]);
  const [missedItems, setMissedItems] = useState<ActiveItem[]>([]);
  const [sessionFinished, setSessionFinished] = useState(false);
  const [autoResolveError, setAutoResolveError] = useState(true);

  // Add custom card state
  const [showAddCard, setShowAddCard] = useState(false);
  const [newSubject, setNewSubject] = useState<Subject>(subjects[0] || 'General');
  const [newChapter, setNewChapter] = useState('');
  const [newLevel, setNewLevel] = useState<string>('Board');
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newFormula, setNewFormula] = useState('');

  useEffect(() => {
    if (!subjects.includes(newSubject) && subjects[0]) setNewSubject(subjects[0]);
    if (subjectFilter !== 'All' && !subjects.includes(subjectFilter)) setSubjectFilter('All');
  }, [subjects, newSubject, subjectFilter]);

  const allQuestions: GrillQuestion[] = useMemo(() => {
    const customMapped: GrillQuestion[] = state.customGrillCards.map((c) => ({
      ...c,
      isCustom: true,
    }));
    const activeSubjectsSet = new Set(subjects);
    const matchingBuiltin = BUILTIN_GRILL_BANK.filter((q) =>
      activeSubjectsSet.has(q.subject)
    );
    return [...customMapped, ...matchingBuiltin];
  }, [state.customGrillCards, subjects]);

  const bridgeTitles = useMemo(() => {
    return new Set(
      state.chapters
        .filter((c) => (c.isBridge || c.status === 'Priority Pending' || c.status === 'Backlog') && c.status !== 'Done')
        .map((c) => c.title.toLowerCase())
    );
  }, [state.chapters]);

  const buildPool = (): ActiveItem[] => {
    const items: ActiveItem[] = [];

    if (source === 'errors' || source === 'mixed') {
      const openErrors = state.errorLog.filter((e) => {
        if (e.status !== 'Revisit') return false;
        if (subjectFilter !== 'All' && e.subject !== subjectFilter) return false;
        return true;
      });
      openErrors.forEach((e) => {
        items.push({
          id: `err-${e.id}`,
          kind: 'error',
          subject: e.subject,
          chapter: e.chapter,
          badge: `Error Log · ${e.mistakeType}`,
          prompt: `Your past mistake: "${e.summary}". Explain the exact rule/fix so you never repeat it.`,
          answer: e.takeaway,
          errorLogId: e.id,
          mistakeType: e.mistakeType,
        });
      });
    }

    if (source !== 'errors') {
      const qs = allQuestions.filter((q) => {
        if (source === 'custom' && !q.isCustom) return false;
        if (subjectFilter !== 'All' && q.subject !== subjectFilter) return false;
        if (levelFilter !== 'All' && q.level !== levelFilter) return false;
        if (source === 'bridge' && !bridgeTitles.has(q.chapter.toLowerCase())) return false;
        return true;
      });
      qs.forEach((q) => {
        items.push({
          id: q.id,
          kind: 'question',
          subject: q.subject,
          chapter: q.chapter,
          badge: `${q.level}${q.isCustom ? ' · Custom' : ''}`,
          prompt: q.question,
          answer: q.answer,
          formulaCue: q.formulaCue,
        });
      });
    }

    return items;
  };

  const availablePool = useMemo(
    () => buildPool(),
    [source, subjectFilter, levelFilter, state.errorLog, allQuestions, bridgeTitles]
  );

  // Per-question countdown timer when active & not revealed
  useEffect(() => {
    if (!sessionActive || sessionFinished || revealed || secondsPerCard <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sessionActive, sessionFinished, revealed, secondsPerCard, index]);

  const startSession = (itemsToRun?: ActiveItem[]) => {
    const pool = itemsToRun ?? shuffle(availablePool).slice(0, 8);
    if (pool.length === 0) {
      showToast('No questions match your current filter. Add a custom card or switch mode.', 'warning');
      return;
    }
    setQueue(pool);
    setIndex(0);
    setDraftAnswer('');
    setRevealed(false);
    setSecondsLeft(secondsPerCard);
    setGotItIds([]);
    setMissedItems([]);
    setSessionFinished(false);
    setSessionActive(true);
  };

  const currentItem = queue[index];

  const handleGrade = (passed: boolean) => {
    if (!currentItem) return;
    if (passed) {
      setGotItIds((prev) => [...prev, currentItem.id]);
      if (currentItem.kind === 'error' && currentItem.errorLogId && autoResolveError) {
        updateErrorLog(currentItem.errorLogId, { status: 'Resolved' });
      }
    } else {
      setMissedItems((prev) => [...prev, currentItem]);
    }

    if (index + 1 >= queue.length) {
      setSessionFinished(true);
    } else {
      setIndex((i) => i + 1);
      setDraftAnswer('');
      setRevealed(false);
      setSecondsLeft(secondsPerCard);
    }
  };

  const sendMissedToErrorLog = (item: ActiveItem) => {
    if (item.kind === 'error') {
      showToast('Already tracked in Error Log.', 'info');
      return;
    }
    addErrorLog({
      date: getTodayKey(),
      subject: item.subject,
      chapter: item.chapter,
      summary: `Grill Me recall miss: ${item.prompt}`,
      mistakeType: ws.mistakeTypes[0] || 'Conceptual',
      takeaway: item.answer,
      status: 'Revisit',
    });
  };

  const handleAddCustomCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim() || !newAnswer.trim()) return;
    addGrillCard({
      subject: newSubject,
      chapter: newChapter.trim() || 'General',
      level: newLevel,
      question: newQuestion.trim(),
      answer: newAnswer.trim(),
      formulaCue: newFormula.trim() || undefined,
    });
    setNewChapter('');
    setNewQuestion('');
    setNewAnswer('');
    setNewFormula('');
    setShowAddCard(false);
  };

  const accuracyPct =
    queue.length > 0 ? Math.round((gotItIds.length / queue.length) * 100) : 0;

  return (
    <div className="space-y-6 animate-soft-in">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs text-ink-muted">
            Active Recall Viva · Error Log Interrogation · Timed Pressure Drills
          </p>
          <h1 className="font-editorial text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Grill Me
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setShowAddCard((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Custom Card
        </button>
      </section>

      {/* Setup / Launcher Card */}
      {!sessionActive && (
        <section className="rounded-xl border border-line bg-surface p-5 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-editorial text-lg font-semibold text-ink">
                Configure Your Recall Round
              </h2>
              <p className="text-xs text-ink-muted">
                Pulls live from your Error Log, pending bridge/backlog chapters, built-in CBSE/JEE bank, and custom cards.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-primary">
              {availablePool.length} cards ready
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
              <span>Grill Mode</span>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as GrillSource)}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
              >
                <option value="mixed">Mixed (Error Log + Syllabus)</option>
                <option value="errors">Error Log Only ({state.errorLog.filter((e) => e.status === 'Revisit').length} open)</option>
                <option value="bridge">Pending Bridge & Backlog Chapters</option>
                <option value="custom">My Custom Cards ({state.customGrillCards.length})</option>
              </select>
            </label>

            <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
              <span>Category Focus</span>
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value as 'All' | Subject)}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
              >
                {subjectFilters.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
              <span>Level</span>
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value as GrillLevel)}
                disabled={source === 'errors'}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink disabled:opacity-50"
              >
                <option value="All">Board + JEE Main</option>
                <option value="Board">Class 12 Board</option>
                <option value="JEE Main">JEE Main</option>
              </select>
            </label>

            <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
              <span>Pressure Timer</span>
              <select
                value={secondsPerCard}
                onChange={(e) => setSecondsPerCard(Number(e.target.value))}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink"
              >
                <option value={45}>45s / question</option>
                <option value={60}>60s / question</option>
                <option value={90}>90s / question</option>
                <option value={0}>Untimed (deep recall)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={autoResolveError}
                onChange={(e) => setAutoResolveError(e.target.checked)}
                className="h-3.5 w-3.5 accent-primary"
              />
              Auto-mark Error Log entries as Resolved when I nail them
            </label>

            <button
              type="button"
              onClick={() => startSession()}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover cursor-pointer"
            >
              <Flame className="h-4 w-4" aria-hidden="true" />
              Start Grill Session ({Math.min(8, availablePool.length)})
            </button>
          </div>
        </section>
      )}

      {/* Active Drill Card */}
      {sessionActive && !sessionFinished && currentItem && (
        <section className="rounded-xl border border-line bg-surface p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div className="flex flex-wrap items-baseline gap-2 text-xs text-ink-muted">
              <span className="font-mono font-semibold tabular-nums text-ink">
                Question {index + 1} / {queue.length}
              </span>
              <span>·</span>
              <span className="font-medium text-ink">{currentItem.subject}</span>
              <span>·</span>
              <span>{currentItem.chapter}</span>
              <span>·</span>
              <span>{currentItem.badge}</span>
            </div>

            <div className="flex items-center gap-3">
              {secondsPerCard > 0 && (
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    secondsLeft <= 10 && !revealed ? 'text-alert' : 'text-ink-secondary'
                  }`}
                >
                  {revealed ? 'Revealed' : `${secondsLeft}s left`}
                </span>
              )}
              <button
                type="button"
                onClick={() => setSessionActive(false)}
                className="text-xs text-ink-muted hover:text-ink cursor-pointer"
              >
                Exit Round
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="font-editorial text-xl leading-snug text-ink sm:text-2xl">
              {currentItem.prompt}
            </h2>

            {!revealed ? (
              <div className="space-y-3">
                <textarea
                  rows={3}
                  value={draftAnswer}
                  onChange={(e) => setDraftAnswer(e.target.value)}
                  placeholder="Write your recall answer, formula, or key reasoning step before revealing..."
                  className="w-full rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-ink placeholder:text-ink-muted"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="rounded-lg bg-primary px-5 py-2.5 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
                  >
                    Reveal Answer & Check
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {draftAnswer.trim() && (
                  <div className="rounded-lg border border-line bg-canvas px-4 py-3 text-xs text-ink-secondary">
                    <span className="font-semibold text-ink">Your recall:</span> {draftAnswer}
                  </div>
                )}

                <div className="rounded-lg border border-primary/30 bg-primary-soft/50 px-4 py-4 space-y-2">
                  <p className="text-xs font-semibold text-primary">Reference Answer</p>
                  <p className="text-sm leading-relaxed text-ink">{currentItem.answer}</p>
                  {currentItem.formulaCue && (
                    <p className="font-mono text-xs text-ink-secondary pt-1">
                      Cue: {currentItem.formulaCue}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <span className="text-xs text-ink-muted">
                    Be honest — grade your recall to update mastery:
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleGrade(false)}
                      className="rounded-lg border border-alert/35 bg-alert-soft px-4 py-2 text-xs font-medium text-alert hover:opacity-90 cursor-pointer"
                    >
                      Needs Work
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGrade(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Got It
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Session Summary */}
      {sessionActive && sessionFinished && (
        <section className="rounded-xl border border-line bg-surface p-6 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
            <div>
              <p className="text-xs text-ink-muted">Round Complete</p>
              <h2 className="font-editorial text-2xl font-semibold text-ink">
                {accuracyPct}% Recall Accuracy
              </h2>
            </div>
            <div className="font-mono text-sm tabular-nums text-ink-secondary">
              {gotItIds.length} nailed · {missedItems.length} missed
            </div>
          </div>

          {missedItems.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-ink">Questions to reinforce</p>
              <div className="divide-y divide-line rounded-lg border border-line">
                {missedItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-xs text-ink-muted">
                        {item.subject} · {item.chapter}
                      </p>
                      <p className="text-sm font-medium text-ink">{item.prompt}</p>
                    </div>
                    {item.kind !== 'error' && (
                      <button
                        type="button"
                        onClick={() => sendMissedToErrorLog(item)}
                        className="shrink-0 rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
                      >
                        Send to Error Log
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {missedItems.length > 0 && (
              <button
                type="button"
                onClick={() => startSession(missedItems)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Re-Grill Missed ({missedItems.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => startSession()}
              className="rounded-lg border border-line bg-canvas px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              New Round
            </button>
            <button
              type="button"
              onClick={() => setSessionActive(false)}
              className="px-3 py-2 text-xs text-ink-muted hover:text-ink cursor-pointer"
            >
              Change Filters
            </button>
          </div>
        </section>
      )}

      {/* Custom Card Creator */}
      {showAddCard && (
        <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
          <h2 className="font-editorial text-base font-semibold text-ink">
            Add Custom Grill Card
          </h2>
          <form onSubmit={handleAddCustomCard} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value as Subject)}
              className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
            >
              {subjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              placeholder="Topic / chapter"
              value={newChapter}
              onChange={(e) => setNewChapter(e.target.value)}
              className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
            />
            <input
              placeholder="Level / Tag (e.g. Board, Core)"
              value={newLevel}
              onChange={(e) => setNewLevel(e.target.value)}
              className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
            />
            <textarea
              required
              rows={2}
              placeholder="Question or viva prompt..."
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink sm:col-span-3"
            />
            <textarea
              required
              rows={2}
              placeholder="Reference answer / key derivation steps..."
              value={newAnswer}
              onChange={(e) => setNewAnswer(e.target.value)}
              className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink sm:col-span-3"
            />
            <input
              placeholder="Optional formula cue"
              value={newFormula}
              onChange={(e) => setNewFormula(e.target.value)}
              className="rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink sm:col-span-2"
            />
            <button
              type="submit"
              className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              Save Card
            </button>
          </form>
        </section>
      )}

      {/* Custom Cards Deck */}
      {state.customGrillCards.length > 0 && (
        <section className="rounded-xl border border-line bg-surface p-5 space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-editorial text-base font-semibold text-ink">
              Your Custom Grill Cards
            </h2>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              {state.customGrillCards.length} saved
            </span>
          </div>
          <div className="divide-y divide-line">
            {state.customGrillCards.map((card) => (
              <div
                key={card.id}
                className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="space-y-0.5">
                  <p className="text-xs text-ink-muted">
                    {card.subject} · {card.chapter} · {card.level}
                  </p>
                  <p className="text-sm font-medium text-ink">{card.question}</p>
                  <p className="text-xs text-ink-secondary">{card.answer}</p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteGrillCard(card.id)}
                  aria-label="Delete custom grill card"
                  className="rounded p-1.5 text-ink-muted hover:text-alert cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
