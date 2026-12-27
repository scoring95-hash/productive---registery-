import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Flame,
  Mic,
  MicOff,
  Pencil,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MistakeType, Subject } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { BUILTIN_GRILL_BANK, GrillQuestion } from '../data/grillBank';
import { getTodayKey } from '../utils/storage';
import {
  describeSpeechError,
  extractLatestTranscript,
  getSpeechRecCtor,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  loadVoicePrefs,
  speakText,
  SpeechRecInstance,
  stopSpeaking,
} from '../utils/voiceChat';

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
    updateGrillCard,
    deleteGrillCard,
    showToast,
  } = useStudy();

  const ws = state.settings.workspace;
  const subjects = ws.subjects;
  const subjectFilters = useMemo(() => ['All', ...subjects], [subjects]);

  const defaultUseBuiltin =
    ws.profileTag === 'Class 11–12' || ws.profileTag === 'NEET UG' || !ws.profileTag;

  const [source, setSource] = useState<GrillSource>('mixed');
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [levelFilter, setLevelFilter] = useState<string>('All');
  const [secondsPerCard, setSecondsPerCard] = useState<number>(60);
  const [includeBuiltinBank, setIncludeBuiltinBank] = useState<boolean>(defaultUseBuiltin);

  // Voice Viva state
  const recSupported = isSpeechRecognitionSupported();
  const ttsSupported = isSpeechSynthesisSupported();
  const [voiceMode, setVoiceMode] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceSpeaking, setVoiceSpeaking] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const recRef = useRef<SpeechRecInstance | null>(null);
  const transcriptRef = useRef('');
  const voiceManualStopRef = useRef(false);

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
  const [autoResolveError, setAutoResolveError] = useState(true);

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

  const stopVoiceCapture = useCallback(() => {
    voiceManualStopRef.current = true;
    try {
      recRef.current?.stop();
    } catch {
      // Ignore
    }
    recRef.current = null;
    setVoiceListening(false);
  }, []);

  const stopAllVoice = useCallback(() => {
    stopVoiceCapture();
    stopSpeaking();
    setVoiceSpeaking(false);
    setVoiceStatus('');
  }, [stopVoiceCapture]);

  useEffect(() => {
    return () => {
      stopAllVoice();
    };
  }, [stopAllVoice]);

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
          badge: `${ws.errorLogTitle} · ${e.mistakeType}`,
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
        });
      });
    }

    return items;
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
      if (!currentItem) return;
      stopAllVoice();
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
    },
    [currentItem, autoResolveError, updateErrorLog, index, queue.length, secondsPerCard, stopAllVoice]
  );

  const speakCurrentText = useCallback(
    (text: string, label: string, onDone?: () => void) => {
      if (!ttsSupported) {
        showToast('Read aloud is not supported in this browser.', 'warning');
        return;
      }
      stopVoiceCapture();
      setVoiceStatus(label);
      speakText({
        text,
        prefs: loadVoicePrefs(),
        onStart: () => setVoiceSpeaking(true),
        onEnd: () => {
          setVoiceSpeaking(false);
          setVoiceStatus('');
          onDone?.();
        },
        onError: () => {
          setVoiceSpeaking(false);
          setVoiceStatus('');
        },
      });
    },
    [showToast, stopVoiceCapture, ttsSupported]
  );

  const startVoiceAnswerRef = useRef<() => void>(() => undefined);

  const startVoiceAnswer = useCallback(() => {
    const SpeechRec = getSpeechRecCtor();
    if (!SpeechRec) {
      showToast('Voice input needs Chrome, Edge, or Safari. You can still type below.', 'warning');
      return;
    }
    stopSpeaking();
    setVoiceSpeaking(false);
    voiceManualStopRef.current = false;
    transcriptRef.current = '';

    try {
      recRef.current?.abort?.();
    } catch {
      // Ignore
    }

    const prefs = loadVoicePrefs();
    const rec = new SpeechRec();
    rec.lang = prefs.lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (ev) => {
      const { combined } = extractLatestTranscript(ev);
      if (combined) {
        transcriptRef.current = combined;
        if (!revealed) setDraftAnswer(combined);
        setVoiceStatus(`Heard: "${combined}"`);
      }
    };

    rec.onerror = (ev) => {
      const msg = describeSpeechError(ev.error);
      if (msg) showToast(msg, 'warning');
      setVoiceListening(false);
      setVoiceStatus('');
    };

    rec.onend = () => {
      recRef.current = null;
      setVoiceListening(false);
      const spoken = transcriptRef.current.trim();
      transcriptRef.current = '';
      if (!spoken || voiceManualStopRef.current || !currentItem) {
        setVoiceStatus('');
        return;
      }

      const cmd = spoken.toLowerCase().replace(/[.,!?]/g, '').trim();
      if (/\b(repeat|say again|read again)\b/.test(cmd)) {
        speakCurrentText(
          revealed ? `${currentItem.answer}` : `${currentItem.prompt}`,
          revealed ? 'Repeating answer…' : 'Repeating question…'
        );
        return;
      }
      if (!revealed) {
        if (/\b(reveal|show answer|check answer|skip)\b/.test(cmd)) {
          setRevealed(true);
          return;
        }
        setDraftAnswer(spoken);
        if (voiceMode) {
          setRevealed(true);
        } else {
          setVoiceStatus('Answer captured. Tap Reveal Answer to check.');
        }
      } else {
        if (/\b(got it|correct|nailed|right|next|pass)\b/.test(cmd)) {
          handleGrade(true);
        } else if (/\b(needs work|wrong|missed|retry|again|fail)\b/.test(cmd)) {
          handleGrade(false);
        } else {
          setVoiceStatus('Say "Got it" or "Needs work", or tap a button below.');
        }
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      setVoiceListening(true);
      setVoiceStatus(
        revealed
          ? 'Say "Got it", "Needs work", or "Repeat"…'
          : 'Listening for your answer… (or say "Repeat" / "Reveal")'
      );
    } catch {
      setVoiceListening(false);
      setVoiceStatus('');
    }
  }, [currentItem, handleGrade, revealed, showToast, speakCurrentText, voiceMode]);

  useEffect(() => {
    startVoiceAnswerRef.current = startVoiceAnswer;
  }, [startVoiceAnswer]);

  // Auto-speak question when a new card starts in Voice Viva mode
  useEffect(() => {
    if (!sessionActive || sessionFinished || !voiceMode || !currentItem || revealed || !ttsSupported) {
      return;
    }
    const timer = window.setTimeout(() => {
      speakCurrentText(currentItem.prompt, 'Reading question…', () => {
        if (recSupported && loadVoicePrefs().handsFree) {
          startVoiceAnswerRef.current();
        }
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [sessionActive, sessionFinished, voiceMode, index, currentItem, revealed, ttsSupported, recSupported, speakCurrentText]);

  // Auto-speak reference answer when revealed in Voice Viva mode
  useEffect(() => {
    if (!sessionActive || sessionFinished || !voiceMode || !currentItem || !revealed || !ttsSupported) {
      return;
    }
    const fullAnswer = currentItem.formulaCue
      ? `${currentItem.answer}. Cue: ${currentItem.formulaCue}`
      : currentItem.answer;
    const timer = window.setTimeout(() => {
      speakCurrentText(
        `Answer: ${fullAnswer}`,
        'Reading reference answer…',
        () => {
          if (recSupported && loadVoicePrefs().handsFree) {
            startVoiceAnswerRef.current();
          }
        }
      );
    }, 180);
    return () => window.clearTimeout(timer);
  }, [sessionActive, sessionFinished, voiceMode, currentItem, revealed, ttsSupported, recSupported, speakCurrentText]);

  // Keyboard shortcuts during active round (ignored when typing in inputs/textareas)
  useEffect(() => {
    if (!sessionActive || sessionFinished) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!revealed && (e.code === 'Space' || e.key === 'Enter')) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && e.key === '1') {
        handleGrade(false);
      } else if (revealed && e.key === '2') {
        handleGrade(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sessionActive, sessionFinished, revealed, handleGrade]);

  const startSession = (itemsToRun?: ActiveItem[], enableVoice?: boolean) => {
    const pool = itemsToRun ?? shuffle(availablePool).slice(0, 8);
    if (pool.length === 0) {
      showToast('No cards match this filter. Add a custom card or switch mode.', 'warning');
      return;
    }
    stopAllVoice();
    if (typeof enableVoice === 'boolean') setVoiceMode(enableVoice);
    setQueue(pool);
    setIndex(0);
    setDraftAnswer('');
    setRevealed(false);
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
    <div className="space-y-4 animate-soft-in">
      <section className="flex flex-col gap-3 border-l-2 border-primary pl-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-primary">
            Active Recall · {ws.errorLogTitle} · Timed Drills
          </p>
          <h1 className="pr-heading text-xl font-bold text-ink sm:text-2xl">
            {ws.grillTitle}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => {
            resetCardForm();
            setShowAddCard((v) => !v);
          }}
          className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:border-line-strong hover:bg-surface-muted whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Custom Card
        </button>
      </section>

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
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoResolveError}
                  onChange={(e) => setAutoResolveError(e.target.checked)}
                  className="h-3.5 w-3.5 accent-primary"
                />
                Auto-resolve {ws.errorLogTitle} items when nailed
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeBuiltinBank}
                  onChange={(e) => setIncludeBuiltinBank(e.target.checked)}
                  className="h-3.5 w-3.5 accent-primary"
                />
                Include built-in Class 12 / JEE bank
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={availablePool.length === 0}
                onClick={() => startSession(undefined, true)}
                className="pr-btn-radius inline-flex items-center gap-2 border border-line-strong bg-surface px-4 py-2.5 text-xs font-semibold text-ink hover:border-primary hover:bg-primary-soft disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <AudioLines className="h-4 w-4 text-primary" aria-hidden="true" />
                Voice Viva ({Math.min(8, availablePool.length)})
              </button>
              <button
                type="button"
                disabled={availablePool.length === 0}
                onClick={() => startSession(undefined, false)}
                className="hud-glow-btn pr-btn-radius inline-flex items-center gap-2 bg-primary px-5 py-2.5 text-xs font-bold text-primary-ink transition-colors hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <Flame className="h-4 w-4" aria-hidden="true" />
                Start Round ({Math.min(8, availablePool.length)})
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Active Drill Card */}
      {sessionActive && !sessionFinished && currentItem && (
        <section className="pr-panel p-5 space-y-5 sm:p-6">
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

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const next = !voiceMode;
                  setVoiceMode(next);
                  if (!next) stopAllVoice();
                  else showToast('Voice Viva ON — questions & answers read aloud.', 'info');
                }}
                aria-pressed={voiceMode}
                className={`pr-pill inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                  voiceMode
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                }`}
              >
                {voiceMode ? (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{voiceMode ? 'Voice On' : 'Voice Off'}</span>
              </button>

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
                onClick={() => {
                  stopAllVoice();
                  setSessionActive(false);
                }}
                className="text-xs text-ink-muted hover:text-ink cursor-pointer"
              >
                Exit Round
              </button>
            </div>
          </div>

          {(voiceListening || voiceSpeaking || voiceStatus) && (
            <div
              aria-live="polite"
              className={`pr-card flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs ${
                voiceListening
                  ? 'border-alert/50 bg-alert-soft text-alert'
                  : 'border-primary/40 bg-primary-soft/50 text-ink'
              }`}
            >
              <span className="inline-flex items-center gap-2 font-medium">
                {voiceListening ? (
                  <Mic className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                )}
                <span>{voiceStatus || (voiceListening ? 'Listening…' : 'Speaking…')}</span>
              </span>
              <button
                type="button"
                onClick={stopAllVoice}
                className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-ink cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" /> Stop
              </button>
            </div>
          )}

          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="pr-heading text-lg leading-snug text-ink sm:text-2xl">
                {currentItem.prompt}
              </h2>
              {ttsSupported && (
                <button
                  type="button"
                  onClick={() =>
                    voiceSpeaking
                      ? stopAllVoice()
                      : speakCurrentText(currentItem.prompt, 'Reading question…')
                  }
                  aria-label={voiceSpeaking ? 'Stop reading question' : 'Read question aloud'}
                  title={voiceSpeaking ? 'Stop reading' : 'Read question aloud'}
                  className="pr-btn-radius inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line bg-canvas text-ink-secondary hover:border-primary hover:text-primary cursor-pointer"
                >
                  {voiceSpeaking ? (
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>

            {!revealed ? (
              <div className="space-y-3">
                <textarea
                  rows={3}
                  aria-label="Your answer"
                  value={draftAnswer}
                  onChange={(e) => setDraftAnswer(e.target.value)}
                  placeholder="Write or speak your answer, step, or key idea before revealing..."
                  className="pr-control w-full px-4 py-3 text-sm placeholder:text-ink-muted"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-ink-muted">
                    {voiceMode
                      ? 'Say your answer, or say "Repeat" / "Reveal"'
                      : 'Tip: press Space (outside textbox) to reveal'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {recSupported && (
                      <button
                        type="button"
                        onClick={() =>
                          voiceListening ? stopVoiceCapture() : startVoiceAnswer()
                        }
                        className={`pr-btn-radius inline-flex items-center gap-1.5 border px-4 py-2.5 text-xs font-semibold cursor-pointer ${
                          voiceListening
                            ? 'border-alert bg-alert text-alert-ink'
                            : 'border-line-strong bg-surface text-ink hover:border-primary hover:bg-primary-soft'
                        }`}
                      >
                        {voiceListening ? (
                          <>
                            <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Stop Mic</span>
                          </>
                        ) : (
                          <>
                            <Mic className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            <span>Speak Answer</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRevealed(true)}
                      className="pr-btn-radius bg-primary px-5 py-2.5 text-xs font-bold text-primary-ink hover:bg-primary-hover cursor-pointer"
                    >
                      Reveal Answer & Check
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {draftAnswer.trim() && (
                  <div className="pr-card bg-canvas/70 px-4 py-3 text-xs text-ink-secondary">
                    <span className="font-semibold text-ink">Your recall:</span> {draftAnswer}
                  </div>
                )}

                <div className="pr-card border-primary/40 bg-primary-soft/45 px-4 py-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-primary">Reference Answer</p>
                    {ttsSupported && (
                      <button
                        type="button"
                        onClick={() =>
                          voiceSpeaking
                            ? stopAllVoice()
                            : speakCurrentText(
                                currentItem.formulaCue
                                  ? `${currentItem.answer}. Cue: ${currentItem.formulaCue}`
                                  : currentItem.answer,
                                'Reading answer…'
                              )
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{voiceSpeaking ? 'Stop' : 'Read Answer'}</span>
                      </button>
                    )}
                  </div>
                  <p className="text-sm leading-relaxed text-ink">{currentItem.answer}</p>
                  {currentItem.formulaCue && (
                    <p className="font-mono text-xs text-ink-secondary pt-1">
                      Cue: {currentItem.formulaCue}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <span className="font-mono text-[11px] text-ink-muted">
                    {voiceMode
                      ? 'Say "Got it" or "Needs work" · Keys: [1] · [2]'
                      : 'Shortcuts: [1] Needs Work · [2] Got It'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {recSupported && (
                      <button
                        type="button"
                        onClick={() =>
                          voiceListening ? stopVoiceCapture() : startVoiceAnswer()
                        }
                        aria-label={voiceListening ? 'Stop voice grading' : 'Grade by voice'}
                        className={`pr-btn-radius inline-flex items-center gap-1 border px-3 py-2 text-xs font-medium cursor-pointer ${
                          voiceListening
                            ? 'border-alert bg-alert text-alert-ink'
                            : 'border-line bg-surface text-ink-secondary hover:border-primary hover:text-ink'
                        }`}
                      >
                        <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{voiceListening ? 'Listening…' : 'Say Grade'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleGrade(false)}
                      className="pr-btn-radius border border-alert/40 bg-alert-soft px-4 py-2 text-xs font-semibold text-alert hover:opacity-90 cursor-pointer"
                    >
                      Needs Work (1)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGrade(true)}
                      className="pr-btn-radius inline-flex items-center gap-1.5 bg-primary px-4 py-2 text-xs font-bold text-primary-ink hover:bg-primary-hover cursor-pointer"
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
        <section className="pr-panel p-5 space-y-5 sm:p-6">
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
                        <p className="text-sm font-medium text-ink">{item.prompt}</p>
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
              className="pr-btn-radius border border-line bg-canvas px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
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
              placeholder="Topic / area"
              value={newChapter}
              onChange={(e) => setNewChapter(e.target.value)}
              className="pr-control px-3 py-2 text-xs"
            />
            <input
              list="grill-level-suggestions"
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
              placeholder="Question, scenario, or prompt..."
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              className="pr-control px-3 py-2 text-xs sm:col-span-3"
            />
            <textarea
              required
              rows={2}
              placeholder="Reference answer / key steps..."
              value={newAnswer}
              onChange={(e) => setNewAnswer(e.target.value)}
              className="pr-control px-3 py-2 text-xs sm:col-span-3"
            />
            <input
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
                    {card.subject} · {card.chapter} · {card.level}
                  </p>
                  <p className="text-sm font-medium text-ink">{card.question}</p>
                  <p className="text-xs text-ink-secondary">{card.answer}</p>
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
                    aria-label="Edit custom card"
                    className="pr-btn-radius p-1.5 text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteGrillCard(card.id)}
                    aria-label="Delete custom card"
                    className="pr-btn-radius p-1.5 text-ink-muted hover:text-alert cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
