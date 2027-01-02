import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Mic, X } from 'lucide-react';
import { MistakeType, Subject, TrackCategory } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { parseVoiceQuickLog } from '../utils/momentum';
import { getSpeechRecognitionCtor, SpeechRecognitionInstance } from './ai/shared';
import { NumberInput } from './NumberInput';

export function QuickLogModal() {
  const {
    quickLogOpen,
    setQuickLogOpen,
    quickLogMode,
    selectedDate,
    activeLog,
    state,
    addPwLecture,
    togglePwLectureCheck,
    addErrorLog,
    showToast,
  } = useStudy();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const ws = state.settings.workspace;
  const subjects = ws.subjects;
  const mistakeTypes = ws.mistakeTypes;

  const [mode, setMode] = useState<'lecture' | 'error'>(quickLogMode);

  // Session form
  const [lecSubject, setLecSubject] = useState<Subject>(subjects[0] || 'General');
  const [lecChapter, setLecChapter] = useState('');
  const [lecTopic, setLecTopic] = useState('');
  const [lecDuration, setLecDuration] = useState(ws.defaultSessionDurationMin || 60);
  const [lecTrack, setLecTrack] = useState<TrackCategory>('main12');
  const [overrideGate, setOverrideGate] = useState(false);

  // Error / Lessons form
  const [errSubject, setErrSubject] = useState<Subject>(subjects[0] || 'General');
  const [errChapter, setErrChapter] = useState('');
  const [errSummary, setErrSummary] = useState('');
  const [errType, setErrType] = useState<MistakeType>(mistakeTypes[0] || 'Lesson');
  const [errTakeaway, setErrTakeaway] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const recentLectures = useMemo(
    () =>
      Object.values(state.dailyLogs)
        .flatMap((log) => log.pwLectures ?? [])
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .filter(
          (lecture, index, all) =>
            all.findIndex(
              (candidate) =>
                candidate.subject === lecture.subject &&
                candidate.chapter === lecture.chapter &&
                candidate.track === lecture.track
            ) === index
        )
        .slice(0, 3),
    [state.dailyLogs]
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (quickLogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!quickLogOpen && dialog.open) {
      dialog.close();
    }
  }, [quickLogOpen]);

  // Initialize exactly once per open (or per explicit mode switch while
  // open). Dependency changes while the sheet is open — logging a session,
  // toggling a gate checkbox, editing subjects — must never reset fields
  // the user is typing.
  const initKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!quickLogOpen) {
      initKeyRef.current = null;
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore restricted speech APIs.
      }
      setListening(false);
      return;
    }
    const initKey = `open:${quickLogMode}`;
    if (initKeyRef.current === initKey) return;
    initKeyRef.current = initKey;

    setMode(quickLogMode);
    setOverrideGate(false);
    const recent = recentLectures[0];
    if (recent) {
      setLecSubject(
        subjects.includes(recent.subject) ? recent.subject : subjects[0] || 'General'
      );
      setLecChapter(recent.chapter);
      setLecTopic(recent.topic === ws.sessionSingular ? '' : recent.topic);
      setLecDuration(recent.durationMin || ws.defaultSessionDurationMin || 60);
      setLecTrack(recent.track);
    } else {
      setLecSubject(subjects[0] || 'General');
      setLecChapter('');
      setLecTopic('');
      setLecDuration(ws.defaultSessionDurationMin || 60);
      setLecTrack('main12');
    }
    setErrSubject(subjects[0] || 'General');
    setErrChapter('');
    setErrSummary('');
    setErrType(mistakeTypes[0] || 'Lesson');
    setErrTakeaway('');
    // Values are read at open time only; the init-key guard above makes
    // later dependency changes no-ops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickLogOpen, quickLogMode, subjects, mistakeTypes, ws.defaultSessionDurationMin, ws.sessionSingular, recentLectures]);

  useEffect(
    () => () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore restricted speech APIs.
      }
    },
    []
  );

  const startVoiceLog = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showToast('Voice logging is not supported in this browser. Type it instead.', 'info');
      return;
    }
    try {
      const recognition = new Ctor();
      recognitionRef.current = recognition;
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript ?? '';
        const draft = parseVoiceQuickLog(transcript, subjects);
        if (draft.subject && subjects.includes(draft.subject)) {
          setLecSubject(draft.subject);
        }
        if (draft.chapter) setLecChapter(draft.chapter);
        if (draft.durationMin) setLecDuration(draft.durationMin);
        showToast(
          transcript
            ? `Heard: “${transcript}”. Check it, then save.`
            : 'I could not hear that clearly. Try again or type it.',
          transcript ? 'success' : 'info'
        );
      };
      recognition.onerror = () => {
        setListening(false);
        showToast('Voice logging stopped. You can type the session instead.', 'info');
      };
      recognition.onend = () => setListening(false);
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      showToast('Voice logging could not start in this browser.', 'info');
    }
  };

  if (!quickLogOpen) return null;

  const unfinishedDppLectures = activeLog.pwLectures.filter((l) => !l.dppSolved);
  const overSoftCap = activeLog.pwLectures.length >= state.settings.pwLectureCap;
  const showGateWarning =
    ws.features.enableSessionCapGate &&
    mode === 'lecture' &&
    overSoftCap &&
    unfinishedDppLectures.length > 0;

  const chapterSuggestions = state.chapters
    .filter((c) => c.subject === (mode === 'lecture' ? lecSubject : errSubject))
    .map((c) => c.title);

  const handleLectureSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lecChapter.trim()) return;
    if (showGateWarning && !overrideGate) {
      setOverrideGate(true);
      return;
    }
    addPwLecture(selectedDate, {
      subject: lecSubject,
      chapter: lecChapter.trim(),
      topic: lecTopic.trim() || ws.sessionSingular,
      durationMin: Math.max(5, Number(lecDuration) || ws.defaultSessionDurationMin || 60),
      track: lecTrack,
      notesRevised: false,
      dppSolved: false,
    });
    setLecChapter('');
    setLecTopic('');
    setOverrideGate(false);
    setQuickLogOpen(false);
  };

  const handleErrorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!errSummary.trim()) return;
    addErrorLog({
      date: selectedDate,
      subject: errSubject,
      chapter: errChapter.trim() || 'General',
      summary: errSummary.trim(),
      mistakeType: errType,
      takeaway: errTakeaway.trim() || 'Review key point and apply next time.',
      status: 'Revisit',
    });
    setErrChapter('');
    setErrSummary('');
    setErrTakeaway('');
    setQuickLogOpen(false);
  };

  return (
    <dialog
      ref={dialogRef}
      className="pr-ios-sheet-dialog pr-dialog"
      aria-label="Quick Log"
      onCancel={(e) => {
        e.preventDefault();
        setQuickLogOpen(false);
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          setQuickLogOpen(false);
        }
      }}
    >
      <div className="pr-ios-sheet pr-panel pr-modal-panel animate-soft-in shadow-xl overflow-hidden">
        <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="pr-modal-header flex items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5 sm:py-3.5">
          <div role="group" aria-label="Quick log type" className="pr-ios-sheet-segmented pr-segmented flex items-center gap-1 bg-surface-muted p-1">
            <button
              type="button"
              aria-pressed={mode === 'lecture'}
              onClick={() => {
                setMode('lecture');
                setOverrideGate(false);
              }}
              className={`pr-btn-radius min-h-[44px] px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'lecture'
                  ? 'bg-primary text-primary-ink'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {ws.sessionSingular}
            </button>
            <button
              type="button"
              aria-pressed={mode === 'error'}
              onClick={() => setMode('error')}
              className={`pr-btn-radius min-h-[44px] px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'error'
                  ? 'bg-primary text-primary-ink'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {ws.errorLogTitle}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setQuickLogOpen(false)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer sm:h-8 sm:w-8"
            aria-label="Close quick log"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === 'lecture' ? (
          <form onSubmit={handleLectureSubmit} className="pr-modal-scroll space-y-4 p-5">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>
                Logging for <span className="font-mono text-ink">{selectedDate}</span>
              </span>
              {ws.features.enableSessionCapGate && (
                <span className="font-mono tabular-nums">
                  {activeLog.pwLectures.length} / {state.settings.pwLectureCap}{' '}
                  {ws.sessionPlural}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {getSpeechRecognitionCtor() && (
              <button
                type="button"
                onClick={startVoiceLog}
                disabled={listening}
                className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink-secondary transition-colors hover:border-line-strong hover:text-ink disabled:opacity-60 cursor-pointer"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                {listening ? 'Listening…' : 'Say it: “Physics, 40 minutes”'}
              </button>
              )}
              {recentLectures.map((lecture) => (
                <button
                  key={lecture.id}
                  type="button"
                  onClick={() => {
                    if (subjects.includes(lecture.subject)) setLecSubject(lecture.subject);
                    setLecChapter(lecture.chapter);
                    setLecTopic(lecture.topic === ws.sessionSingular ? '' : lecture.topic);
                    setLecDuration(lecture.durationMin);
                    setLecTrack(lecture.track);
                  }}
                  className="pr-pill inline-flex min-h-[44px] max-w-full items-center px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <span className="truncate">
                    Recent: {lecture.subject} · {lecture.chapter} · {lecture.durationMin}m
                  </span>
                </button>
              ))}
            </div>

            {showGateWarning && (
              <div className="pr-card space-y-2.5 border-boards/45 bg-boards-soft p-3.5 text-xs text-ink">
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-boards"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-boards">
                      {ws.pairCheck2Label} Gate — earlier {ws.sessionSingular} pending
                    </p>
                    <p className="mt-0.5 text-ink-secondary">
                      You have already logged {activeLog.pwLectures.length}{' '}
                      {ws.sessionPlural} today (cap: {state.settings.pwLectureCap}).
                      Complete the pending check below before stacking another.
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5 pl-6">
                  {unfinishedDppLectures.map((l) => (
                    <label
                      key={l.id}
                      className="flex items-center gap-2 text-xs text-ink cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={l.dppSolved}
                        onChange={() => togglePwLectureCheck(selectedDate, l.id, 'dppSolved')}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      <span>
                        Mark done: <strong>{l.chapter}</strong> ({l.subject})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-ink-secondary">
                <span>Category</span>
                <select
                  value={lecSubject}
                  onChange={(e) => setLecSubject(e.target.value as Subject)}
                  className="pr-control w-full px-3 py-2 text-sm"
                >
                  {subjects.map((s) => (
                    <option key={s} value={s} className="bg-surface text-ink">
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-medium text-ink-secondary">
                <span>Duration (minutes)</span>
                <NumberInput
                  min={5}
                  max={360}
                  step={5}
                  value={lecDuration}
                  fallback={ws.defaultSessionDurationMin || 60}
                  onCommit={setLecDuration}
                  className="pr-control w-full px-3 py-2 font-mono text-sm tabular-nums"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs font-medium text-ink-secondary">
              <span>Topic / Item</span>
              <input
                list="quick-chapter-suggestions"
                required
                placeholder="Select or type..."
                value={lecChapter}
                onChange={(e) => setLecChapter(e.target.value)}
                className="pr-control w-full px-3 py-2 text-sm placeholder:text-ink-muted"
              />
              <datalist id="quick-chapter-suggestions">
                {chapterSuggestions.map((title) => (
                  <option key={title} value={title} />
                ))}
              </datalist>
            </label>

            <label className="block space-y-1 text-xs font-medium text-ink-secondary">
              <span>Session detail / note</span>
              <input
                placeholder="e.g. Part 02, practice drill, or milestone"
                value={lecTopic}
                onChange={(e) => setLecTopic(e.target.value)}
                className="pr-control w-full px-3 py-2 text-sm placeholder:text-ink-muted"
              />
            </label>

            <div className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Track Bucket</span>
              <div role="group" aria-label="Track bucket" className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  aria-pressed={lecTrack === 'main12'}
                  onClick={() => setLecTrack('main12')}
                  className={`pr-btn-radius border px-2 py-2 text-[11px] font-medium leading-tight transition-colors cursor-pointer ${
                    lecTrack === 'main12'
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                  }`}
                >
                  {ws.primaryTrackLabel}
                </button>
                <button
                  type="button"
                  aria-pressed={lecTrack === 'bridgeOrBacklog'}
                  onClick={() => setLecTrack('bridgeOrBacklog')}
                  className={`pr-btn-radius border px-2 py-2 text-[11px] font-medium leading-tight transition-colors cursor-pointer ${
                    lecTrack === 'bridgeOrBacklog'
                      ? 'border-jee bg-jee-soft text-jee'
                      : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                  }`}
                >
                  {ws.secondaryTrackLabel}
                </button>
                <button
                  type="button"
                  aria-pressed={lecTrack === 'langPe'}
                  onClick={() => setLecTrack('langPe')}
                  className={`pr-btn-radius border px-2 py-2 text-[11px] font-medium leading-tight transition-colors cursor-pointer ${
                    lecTrack === 'langPe'
                      ? 'border-boards bg-boards-soft text-boards'
                      : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                  }`}
                >
                  {ws.bonusTrackLabel}
                </button>
              </div>
            </div>

            {showGateWarning && overrideGate && (
              <p role="alert" className="text-xs font-medium text-boards">
                Session cap reached for today. Press Confirm Log Anyway only if this session really happened.
              </p>
            )}
            <div className="pr-modal-actions flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuickLogOpen(false)}
                className="pr-btn-radius border border-line px-4 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`pr-btn-radius px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  showGateWarning && overrideGate
                    ? 'bg-boards text-boards-ink hover:opacity-90'
                    : 'bg-primary text-primary-ink hover:bg-primary-hover'
                }`}
              >
                {showGateWarning
                  ? overrideGate
                    ? `Confirm Log Anyway`
                    : `Log ${ws.sessionSingular} Anyway`
                  : `Save ${ws.sessionSingular}`}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleErrorSubmit} className="pr-modal-scroll space-y-4 p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-ink-secondary">
                <span>Category</span>
                <select
                  value={errSubject}
                  onChange={(e) => setErrSubject(e.target.value as Subject)}
                  className="pr-control w-full px-3 py-2 text-sm"
                >
                  {subjects.map((s) => (
                    <option key={s} value={s} className="bg-surface text-ink">
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-medium text-ink-secondary">
                <span>Issue Type</span>
                <select
                  value={errType}
                  onChange={(e) => setErrType(e.target.value as MistakeType)}
                  className="pr-control w-full px-3 py-2 text-sm"
                >
                  {mistakeTypes.map((t) => (
                    <option key={t} value={t} className="bg-surface text-ink">
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs font-medium text-ink-secondary">
              <span>Topic / Area</span>
              <input
                list="quick-err-chapter-suggestions"
                placeholder="e.g. Chapter, skill, or workflow"
                value={errChapter}
                onChange={(e) => setErrChapter(e.target.value)}
                className="pr-control w-full px-3 py-2 text-sm placeholder:text-ink-muted"
              />
              <datalist id="quick-err-chapter-suggestions">
                {chapterSuggestions.map((title) => (
                  <option key={title} value={title} />
                ))}
              </datalist>
            </label>

            <label className="block space-y-1 text-xs font-medium text-ink-secondary">
              <span>What went wrong / blocker / lesson?</span>
              <textarea
                required
                rows={2}
                placeholder="Describe briefly..."
                value={errSummary}
                onChange={(e) => setErrSummary(e.target.value)}
                className="pr-control w-full px-3 py-2 text-sm placeholder:text-ink-muted"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-ink-secondary">
              <span>Fix / Key takeaway</span>
              <input
                placeholder="What will you do differently next time?"
                value={errTakeaway}
                onChange={(e) => setErrTakeaway(e.target.value)}
                className="pr-control w-full px-3 py-2 text-sm placeholder:text-ink-muted"
              />
            </label>

            <div className="pr-modal-actions flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuickLogOpen(false)}
                className="pr-btn-radius border border-line px-4 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="pr-btn-radius bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
              >
                Add to {ws.errorLogTitle}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
