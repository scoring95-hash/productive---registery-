import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Flame, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { MistakeType, Subject } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { BUILTIN_GRILL_BANK, GrillQuestion } from '../data/grillBank';
import { getTodayKey } from '../utils/storage';
import { isReviewDue, reviewDueLabel } from '../utils/reviewSchedule';
import { AssistantActionBar } from './AssistantActionBar';
import { getAssistantPageContext } from '../utils/assistantContext';
import { secureRandomInt } from '../utils/secureRandom';

type GrillSource = 'mixed' | 'errors' | 'bridge' | 'custom';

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
  grillCardId?: string;
  reviewDueDate?: string;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function GrillMeView() {
  const {
    state,
    reviewErrorLog,
    addErrorLog,
    addGrillCard,
    updateGrillCard,
    reviewGrillCard,
    deleteGrillCard,
    showToast,
  } = useStudy();


  const ws = state.settings.workspace;
  const subjects = ws.subjects;
  const subjectFilters = useMemo(() => ['All', ...subjects], [subjects]);

  const defaultUseBuiltin = BUILTIN_GRILL_BANK.length > 0;

  const [source, setSource] = useState<GrillSource>(() => {
    try {
      const requested = window.sessionStorage.getItem('pr-grill-source');
      if (requested === 'errors' || requested === 'bridge' || requested === 'custom' || requested === 'mixed') {
        window.sessionStorage.removeItem('pr-grill-source');
        return requested;
      }
    } catch {
      // Ignore storage restrictions
    }
    return 'mixed';
  });
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [levelFilter, setLevelFilter] = useState<string>('All');
  const [secondsPerCard, setSecondsPerCard] = useState<number>(60);
  const [includeBuiltinBank, setIncludeBuiltinBank] = useState<boolean>(defaultUseBuiltin);

  // Session state
  const [sessionActive, setSessionActive] = useState(false);
  const [queue, setQueue] = useState<ActiveItem[]>([]);
  const [index, setIndex] = useState(0);
  const [draftAnswer, setDraftAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [gotItIds, setGotItIds] = useState<string[]>([]);
  const [missedItems, setMissedItems] = useState<ActiveItem[]>([]);
  const [sentErrorIds, setSentErrorIds] = useState<string[]>([]);
  const [sessionFinished, setSessionFinished] = useState(false);
  const [revealArmed, setRevealArmed] = useState(false);
  const [deleteArmedId, setDeleteArmedId] = useState<string | null>(null);
  // Guards against double-click / key-repeat grading the same card twice,
  // which would advance its spaced-review schedule twice.
  const gradedIndexRef = useRef<number | null>(null);

  // Add/Edit custom card state
  const [showAddCard, setShowAddCard] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [newSubject, setNewSubject] = useState<Subject>(subjects[0] || 'General');
  const [newChapter, setNewChapter] = useState('');
  const [newLevel, setNewLevel] = useState<string>(ws.grillLevels[0] || 'Core');
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newFormula, setNewFormula] = useState('');

  useEffect(() => {
    if (!subjects.includes(newSubject) && subjects[0]) setNewSubject(subjects[0]);
    if (subjectFilter !== 'All' && !subjects.includes(subjectFilter)) setSubjectFilter('All');
  }, [subjects, newSubject, subjectFilter]);

  useEffect(() => {
    setIncludeBuiltinBank(defaultUseBuiltin);
  }, [ws.profileTag, defaultUseBuiltin]);

  const allQuestions: GrillQuestion[] = useMemo(() => {
    const customMapped: GrillQuestion[] = state.customGrillCards.map((c) => ({
      ...c,
      isCustom: true,
    }));
    if (!includeBuiltinBank) return customMapped;
    const activeSubjectsSet = new Set(subjects);
    const matchingBuiltin = BUILTIN_GRILL_BANK.filter((q) =>
      activeSubjectsSet.has(q.subject)
    );
    return [...customMapped, ...matchingBuiltin];
  }, [state.customGrillCards, subjects, includeBuiltinBank]);

  const availableLevels = useMemo(() => {
    const set = new Set<string>(ws.grillLevels);
    allQuestions.forEach((q) => {
      if (q.level.trim()) set.add(q.level.trim());
    });
    return ['All', ...Array.from(set)];
  }, [ws.grillLevels, allQuestions]);

  const bridgeTitles = useMemo(() => {
    return new Set(
      state.chapters
        .filter(
          (c) =>
            (c.isBridge || c.status === 'Priority Pending' || c.status === 'Backlog') &&
            c.status !== 'Done'
        )
        .map((c) => c.title.toLowerCase())
    );
  }, [state.chapters]);

  const availablePool = useMemo(() => {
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
          badge: `${ws.errorLogTitle} · ${e.mistakeType} · ${reviewDueLabel(e, getTodayKey())}`,
          reviewDueDate: e.reviewDueDate,
          prompt: `Past entry: "${e.summary}". Recall the exact rule, fix, or takeaway.`,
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
          grillCardId: q.isCustom ? q.id : undefined,
          reviewDueDate: q.reviewDueDate,
        });
      });
    }

    // Due spaced reviews first, then everything else.
    const today = getTodayKey();
    return items.sort((a, b) => {
      const aDue = a.reviewDueDate && a.reviewDueDate <= today ? a.reviewDueDate : '9999-12-31';
      const bDue = b.reviewDueDate && b.reviewDueDate <= today ? b.reviewDueDate : '9999-12-31';
      return aDue.localeCompare(bDue);
    });
  }, [source, subjectFilter, levelFilter, state.errorLog, allQuestions, bridgeTitles, ws.errorLogTitle]);

  // Countdown timer
  useEffect(() => {
    if (!sessionActive || sessionFinished || revealed || secondsPerCard <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sessionActive, sessionFinished, revealed, secondsPerCard, index]);

  const currentItem = queue[index];

  const handleGrade = useCallback(
    (passed: boolean) => {
      if (!currentItem || gradedIndexRef.current === index) return;
      gradedIndexRef.current = index;
      if (passed) {
        setGotItIds((prev) => [...prev, currentItem.id]);
      } else {
        setMissedItems((prev) => [...prev, currentItem]);
      }
      // Spaced review: advance on pass, restart on miss (1→3→7→14 days).
      if (currentItem.kind === 'error' && currentItem.errorLogId) {
        reviewErrorLog(currentItem.errorLogId, passed);
      } else if (currentItem.grillCardId) {
        reviewGrillCard(currentItem.grillCardId, passed);
      }

      if (index + 1 >= queue.length) {
        setSessionFinished(true);
      } else {
        setIndex((i) => i + 1);
        setDraftAnswer('');
        setRevealed(false);
        setRevealArmed(false);
        setSecondsLeft(secondsPerCard);
      }
    },
    [currentItem, reviewErrorLog, reviewGrillCard, index, queue.length, secondsPerCard]
  );

  // Productive friction: revealing with no written attempt needs a second,
  // deliberate tap (oral recall still counts, passive peeking does not).
  const requestReveal = useCallback(() => {
    if (!draftAnswer.trim() && !revealArmed) {
      setRevealArmed(true);
      return;
    }
    setRevealed(true);
  }, [draftAnswer, revealArmed]);

  // Keyboard shortcuts during active round (ignored when typing in inputs/textareas)
  useEffect(() => {
    if (!sessionActive || sessionFinished) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      // Let Space/Enter activate a focused button/link natively (e.g. Exit
      // Round) instead of hijacking it to reveal the answer.
      if (!revealed && (tag === 'BUTTON' || tag === 'A')) return;
      if (!revealed && (e.code === 'Space' || e.key === 'Enter')) {
        e.preventDefault();
        requestReveal();
      } else if (revealed && e.key === '1') {
        handleGrade(false);
      } else if (revealed && e.key === '2') {
        handleGrade(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sessionActive, sessionFinished, revealed, handleGrade, requestReveal]);

  const startSession = (itemsToRun?: ActiveItem[]) => {
    const today = getTodayKey();
    const due = availablePool.filter(
      (i) => i.reviewDueDate && i.reviewDueDate <= today
    );
    const rest = shuffle(availablePool.filter((i) => !due.includes(i)));
    const pool = itemsToRun ?? [...due, ...rest].slice(0, 8);
    if (pool.length === 0) {
      showToast('No cards match this filter. Add a custom card or switch mode.', 'warning');
      return;
    }
    setQueue(pool);
    setIndex(0);
    gradedIndexRef.current = null;
    setDraftAnswer('');
    setRevealed(false);
    setRevealArmed(false);
    setSecondsLeft(secondsPerCard);
    setGotItIds([]);
    setMissedItems([]);
    setSentErrorIds([]);
    setSessionFinished(false);
    setSessionActive(true);
  };

  const sendMissedToErrorLog = (item: ActiveItem) => {
    if (item.kind === 'error') {
      showToast(`Already in ${ws.errorLogTitle}.`, 'info');
      return;
    }
    if (sentErrorIds.includes(item.id)) return;
    addErrorLog({
      date: getTodayKey(),
      subject: item.subject,
      chapter: item.chapter,
      summary: `${ws.grillTitle} miss: ${item.prompt}`,
      mistakeType: ws.mistakeTypes[0] || 'Lesson',
      takeaway: item.answer,
      status: 'Revisit',
    });
    setSentErrorIds((prev) => [...prev, item.id]);
  };

  const resetCardForm = () => {
    setEditingCardId(null);
    setNewChapter('');
    setNewLevel(ws.grillLevels[0] || 'Core');
    setNewQuestion('');
    setNewAnswer('');
    setNewFormula('');
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim() || !newAnswer.trim()) return;
    const payload = {
      subject: newSubject,
      chapter: newChapter.trim() || 'General',
      level: newLevel.trim() || 'Core',
      question: newQuestion.trim(),
      answer: newAnswer.trim(),
      formulaCue: newFormula.trim() || undefined,
    };
    if (editingCardId) {
      updateGrillCard(editingCardId, payload);
    } else {
      addGrillCard(payload);
    }
    resetCardForm();
    setShowAddCard(false);
  };

  const accuracyPct =
    queue.length > 0 ? Math.round((gotItIds.length / queue.length) * 100) : 0;

  return (
    <div className="space-y-5 animate-soft-in sm:space-y-7">
      <section className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="pr-heading text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
            {ws.grillTitle}
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            Quick active-recall practice to keep what matters most fresh and effortless.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              resetCardForm();
              setShowAddCard((v) => !v);
            }}
            className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 bg-primary px-4.5 py-1.5 text-xs font-semibold text-primary-ink shadow-xs hover:bg-primary-hover whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Custom Card
          </button>
        </div>
      </section>

      {!sessionActive && (
        <AssistantActionBar
          context={getAssistantPageContext('grill', {
            subject: subjectFilter !== 'All' ? subjectFilter : undefined,
            dueCards: availablePool.filter(
              (i) => i.reviewDueDate && i.reviewDueDate <= getTodayKey()
            ).length,
            openErrors: state.errorLog.filter((e) => e.status === 'Revisit').length,
          })}
        />
      )}

      {/* Setup Card */}
      {!sessionActive && (
        <section className="pr-panel p-4 space-y-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="pr-heading-sm text-sm font-bold text-ink">
                Configure Recall Round
              </h2>
              <p className="text-xs text-ink-secondary">{ws.grillSubtitle}</p>
            </div>
            <span className="font-mono text-xs font-bold tabular-nums text-primary">
              {availablePool.length} cards ready
              {availablePool.some((i) => i.reviewDueDate && i.reviewDueDate <= getTodayKey())
                ? ` · ${availablePool.filter((i) => i.reviewDueDate && i.reviewDueDate <= getTodayKey()).length} due`
                : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Source</span>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as GrillSource)}
                className="pr-control w-full px-3 py-2 text-xs"
              >
                <option value="mixed" className="bg-surface text-ink">
                  Mixed ({ws.errorLogTitle} + Cards)
                </option>
                <option value="errors" className="bg-surface text-ink">
                  {ws.errorLogTitle} Only ({state.errorLog.filter((e) => e.status === 'Revisit').length} open)
                </option>
                <option value="bridge" className="bg-surface text-ink">
                  Pending {ws.bridgeTagLabel} / Priority
                </option>
                <option value="custom" className="bg-surface text-ink">
                  My Custom Cards ({state.customGrillCards.length})
                </option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Category</span>
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value as 'All' | Subject)}
                className="pr-control w-full px-3 py-2 text-xs"
              >
                {subjectFilters.map((s) => (
                  <option key={s} value={s} className="bg-surface text-ink">
                    {s}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Level / Tag</span>
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                disabled={source === 'errors'}
                className="pr-control w-full px-3 py-2 text-xs disabled:opacity-50"
              >
                {availableLevels.map((lvl) => (
                  <option key={lvl} value={lvl} className="bg-surface text-ink">
                    {lvl === 'All' ? 'All Levels' : lvl}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Timer per Card</span>
              <select
                value={secondsPerCard}
                onChange={(e) => setSecondsPerCard(Number(e.target.value))}
                className="pr-control w-full px-3 py-2 font-mono text-xs"
              >
                <option value={30} className="bg-surface text-ink">30s / card</option>
                <option value={45} className="bg-surface text-ink">45s / card</option>
                <option value={60} className="bg-surface text-ink">60s / card</option>
                <option value={90} className="bg-surface text-ink">90s / card</option>
                <option value={0} className="bg-surface text-ink">Untimed</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
              <span>
                Spaced review: items return after 1, 3, 7, then 14 days.
              </span>
              {BUILTIN_GRILL_BANK.length > 0 && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBuiltinBank}
                    onChange={(e) => setIncludeBuiltinBank(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  Include starter card bank
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={() => startSession()}
              disabled={availablePool.length === 0}
              aria-describedby={
                availablePool.length === 0 ? 'grill-empty-hint' : undefined
              }
              title={
                availablePool.length === 0
                  ? 'No cards match this filter yet'
                  : undefined
              }
              className={`hud-glow-btn pr-btn-radius inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold transition-colors ${
                availablePool.length === 0
                  ? 'cursor-not-allowed border border-line bg-surface-muted text-ink-muted shadow-none'
                  : 'bg-primary text-primary-ink hover:bg-primary-hover cursor-pointer'
              }`}
            >
              <Flame className="h-4 w-4" aria-hidden="true" />
              Start Round ({Math.min(8, availablePool.length)})
            </button>
          </div>
          {availablePool.length === 0 && (
            <p id="grill-empty-hint" className="text-xs text-ink-muted">
              No cards match this filter yet. Add a custom card above, include the
              starter card bank, or switch the source/category to start a round.
            </p>
          )}
        </section>
      )}

      {/* Active Drill Card */}
      {sessionActive && !sessionFinished && currentItem && (
        <section className="pr-panel p-4 space-y-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
            <div className="flex flex-wrap items-baseline gap-2 text-xs text-ink-muted">
              <span className="font-mono font-bold tabular-nums text-primary">
                Card {index + 1} / {queue.length}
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
                  className={`font-mono text-xs font-bold tabular-nums ${
                    !revealed && secondsLeft === 0
                      ? 'text-alert'
                      : !revealed && secondsLeft <= 10
                        ? 'text-boards'
                        : 'text-ink-secondary'
                  }`}
                >
                  {revealed
                    ? 'Revealed'
                    : secondsLeft === 0
                      ? 'Time’s up!'
                      : `${secondsLeft}s left`}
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
            <h2 className="pr-heading text-lg leading-snug text-ink [overflow-wrap:anywhere] sm:text-2xl">
              {currentItem.prompt}
            </h2>

            {!revealed ? (
              <div className="space-y-3">
                <textarea
                  rows={3}
                  value={draftAnswer}
                  onChange={(e) => setDraftAnswer(e.target.value)}
                  aria-label="Your recall attempt"
                  aria-describedby={revealArmed ? 'grill-reveal-hint' : undefined}
                  placeholder="Write your answer, step, or key idea before revealing..."
                  className="pr-control w-full px-4 py-3 text-sm placeholder:text-ink-muted"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-ink-muted">
                    {revealArmed && !draftAnswer.trim() ? (
                      <span id="grill-reveal-hint" role="status">
                        No attempt yet — write your recall, or tap again if you recalled it aloud.
                      </span>
                    ) : (
                      <span className="pr-keyboard-hint">Tip: press Space (outside textbox) to reveal</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={requestReveal}
                    className="pr-btn-radius min-h-[44px] bg-primary px-5 py-2.5 text-xs font-bold text-primary-ink hover:bg-primary-hover cursor-pointer"
                  >
                    {revealArmed && !draftAnswer.trim()
                      ? 'I recalled it aloud — reveal'
                      : 'Reveal Answer & Check'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {draftAnswer.trim() && (
                  <div className="rounded-xl bg-surface-muted/55 px-4 py-3 text-xs text-ink-secondary">
                    <span className="font-semibold text-ink">Your recall:</span>{}<span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{draftAnswer}</span>
                  </div>
                )}

                <div className="pr-card border-primary/40 bg-primary-soft/45 px-4 py-4 space-y-2">
                  <p className="text-xs font-bold text-primary">Reference Answer</p>
                  <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ink">{currentItem.answer}</p>
                  {currentItem.formulaCue && (
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-xs text-ink-secondary pt-1">
                      Cue: {currentItem.formulaCue}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <span className="font-mono text-[11px] text-ink-muted">
                    <span className="pr-keyboard-hint">Shortcuts: [1] Needs Work · [2] Got It</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleGrade(false)}
                      className="pr-btn-radius min-h-[44px] border border-alert/40 bg-alert-soft px-4 py-2 text-xs font-semibold text-alert hover:opacity-90 cursor-pointer"
                    >
                      Needs Work (1)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGrade(true)}
                      className="pr-btn-radius inline-flex min-h-[44px] items-center gap-1.5 bg-primary px-4 py-2 text-xs font-bold text-primary-ink hover:bg-primary-hover cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Got It (2)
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
        <section className="pr-panel p-4 space-y-5 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
            <div>
              <p className="text-xs text-ink-muted">Round Complete</p>
              <h2 className="pr-heading text-2xl font-bold text-ink">
                {accuracyPct}% Recall Accuracy
              </h2>
            </div>
            <div className="font-mono text-sm tabular-nums text-ink-secondary">
              {gotItIds.length} nailed · {missedItems.length} missed
            </div>
          </div>

          {missedItems.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-ink">Cards to reinforce</p>
              <div className="pr-card divide-y divide-line">
                {missedItems.map((item) => {
                  const alreadySent = sentErrorIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-xs text-ink-muted">
                          {item.subject} · {item.chapter}
                        </p>
                        <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{item.prompt}</p>
                      </div>
                      {item.kind !== 'error' && (
                        <button
                          type="button"
                          disabled={alreadySent}
                          onClick={() => sendMissedToErrorLog(item)}
                          className={`pr-btn-radius shrink-0 border px-3 py-1.5 text-xs font-medium transition-colors ${
                            alreadySent
                              ? 'border-primary/35 bg-primary-soft text-primary cursor-default'
                              : 'border-line bg-canvas text-ink hover:bg-surface-muted cursor-pointer'
                          }`}
                        >
                          {alreadySent ? `Sent to ${ws.errorLogTitle}` : `Send to ${ws.errorLogTitle}`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {missedItems.length > 0 && (
              <button
                type="button"
                onClick={() => startSession(missedItems)}
                className="pr-btn-radius inline-flex items-center gap-1.5 bg-primary px-4 py-2 text-xs font-bold text-primary-ink hover:bg-primary-hover cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry Missed ({missedItems.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => startSession()}
              disabled={availablePool.length === 0}
              title={
                availablePool.length === 0
                  ? 'No cards match this filter yet'
                  : undefined
              }
              className="pr-btn-radius border border-line bg-canvas px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-muted disabled:opacity-60"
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

      {/* Custom Card Creator / Editor */}
      {showAddCard && (
        <section className="pr-panel p-4 space-y-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              {editingCardId ? 'Edit Custom Card' : 'Add Custom Card'}
            </h2>
            <button
              type="button"
              onClick={() => {
                resetCardForm();
                setShowAddCard(false);
              }}
              className="text-xs text-ink-muted hover:text-ink cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={handleSaveCard} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              aria-label="Card subject"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value as Subject)}
              className="pr-control px-3 py-2 text-xs"
            >
              {subjects.map((s) => (
                <option key={s} value={s} className="bg-surface text-ink">
                  {s}
                </option>
              ))}
            </select>
            <input
              aria-label="Card topic"
              placeholder="Topic / area"
              value={newChapter}
              onChange={(e) => setNewChapter(e.target.value)}
              className="pr-control px-3 py-2 text-xs"
            />
            <input
              list="grill-level-suggestions"
              aria-label="Card level or tag"
              placeholder="Level / Tag"
              value={newLevel}
              onChange={(e) => setNewLevel(e.target.value)}
              className="pr-control px-3 py-2 text-xs"
            />
            <datalist id="grill-level-suggestions">
              {ws.grillLevels.map((lvl) => (
                <option key={lvl} value={lvl} />
              ))}
            </datalist>
            <textarea
              required
              rows={2}
              aria-label="Card question"
              placeholder="Question, scenario, or prompt..."
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              className="pr-control px-3 py-2 text-xs sm:col-span-3"
            />
            <textarea
              required
              rows={2}
              aria-label="Card reference answer"
              placeholder="Reference answer / key steps..."
              value={newAnswer}
              onChange={(e) => setNewAnswer(e.target.value)}
              className="pr-control px-3 py-2 text-xs sm:col-span-3"
            />
            <input
              aria-label="Card cue or hint"
              placeholder="Optional cue / formula / hint"
              value={newFormula}
              onChange={(e) => setNewFormula(e.target.value)}
              className="pr-control px-3 py-2 font-mono text-xs sm:col-span-2"
            />
            <button
              type="submit"
              className="pr-btn-radius bg-primary px-4 py-2 text-xs font-bold text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              {editingCardId ? 'Update Card' : 'Save Card'}
            </button>
          </form>
        </section>
      )}

      {/* Custom Cards Deck */}
      {state.customGrillCards.length > 0 && (
        <section className="pr-panel p-4 space-y-3 sm:p-5">
          <div className="flex items-baseline justify-between">
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              Your Custom Cards
            </h2>
            <span className="font-mono text-xs tabular-nums text-primary">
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
                    {card.subject} · {card.chapter} · {card.level} ·{' '}
                    <span className={isReviewDue(card, getTodayKey()) ? 'font-semibold text-alert' : undefined}>
                      {reviewDueLabel(card, getTodayKey())}
                    </span>
                  </p>
                  <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{card.question}</p>
                  <p className="text-xs text-ink-secondary [overflow-wrap:anywhere]">{card.answer}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCardId(card.id);
                      setNewSubject(card.subject);
                      setNewChapter(card.chapter);
                      setNewLevel(card.level);
                      setNewQuestion(card.question);
                      setNewAnswer(card.answer);
                      setNewFormula(card.formulaCue || '');
                      setShowAddCard(true);
                    }}
                    aria-label={`Edit custom card: ${card.question}`}
                    className="pr-btn-radius inline-flex min-h-[44px] min-w-[44px] items-center justify-center p-1.5 text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {deleteArmedId === card.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        deleteGrillCard(card.id);
                        setDeleteArmedId(null);
                      }}
                      aria-label={`Confirm delete custom card: ${card.question}`}
                      className="pr-btn-radius min-h-[44px] border border-alert/40 bg-alert-soft px-3 py-1.5 text-xs font-semibold text-alert cursor-pointer"
                    >
                      Confirm delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteArmedId(card.id)}
                      aria-label={`Delete custom card: ${card.question}`}
                      className="pr-btn-radius inline-flex min-h-[44px] min-w-[44px] items-center justify-center p-1.5 text-ink-muted hover:text-alert cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
