import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { MistakeType, Subject, TrackCategory } from '../types/study';
import { useStudy } from '../context/StudyContext';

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
  } = useStudy();

  const ws = state.settings.workspace;
  const subjects = ws.subjects;
  const mistakeTypes = ws.mistakeTypes;

  const [mode, setMode] = useState<'lecture' | 'error'>(quickLogMode);

  // Session / Lecture form
  const [lecSubject, setLecSubject] = useState<Subject>(subjects[0] || 'General');
  const [lecChapter, setLecChapter] = useState('');
  const [lecTopic, setLecTopic] = useState('');
  const [lecDuration, setLecDuration] = useState(90);
  const [lecTrack, setLecTrack] = useState<TrackCategory>('main12');
  const [overrideGate, setOverrideGate] = useState(false);

  // Error Log form
  const [errSubject, setErrSubject] = useState<Subject>(subjects[0] || 'General');
  const [errChapter, setErrChapter] = useState('');
  const [errSummary, setErrSummary] = useState('');
  const [errType, setErrType] = useState<MistakeType>(mistakeTypes[0] || 'Conceptual');
  const [errTakeaway, setErrTakeaway] = useState('');

  useEffect(() => {
    if (quickLogOpen) {
      setMode(quickLogMode);
      setOverrideGate(false);
      if (!subjects.includes(lecSubject) && subjects[0]) setLecSubject(subjects[0]);
      if (!subjects.includes(errSubject) && subjects[0]) setErrSubject(subjects[0]);
      if (!mistakeTypes.includes(errType) && mistakeTypes[0]) setErrType(mistakeTypes[0]);
    }
  }, [quickLogOpen, quickLogMode, subjects, mistakeTypes]);

  if (!quickLogOpen) return null;

  const unfinishedDppLectures = activeLog.pwLectures.filter((l) => !l.dppSolved);
  const overSoftCap = activeLog.pwLectures.length >= state.settings.pwLectureCap;
  const showDppWarning =
    mode === 'lecture' && overSoftCap && unfinishedDppLectures.length > 0;

  const chapterSuggestions = state.chapters
    .filter((c) => c.subject === (mode === 'lecture' ? lecSubject : errSubject))
    .map((c) => c.title);

  const handleLectureSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lecChapter.trim()) return;
    if (showDppWarning && !overrideGate) {
      setOverrideGate(true);
      return;
    }
    addPwLecture(selectedDate, {
      subject: lecSubject,
      chapter: lecChapter.trim(),
      topic: lecTopic.trim() || 'PW Lecture',
      durationMin: Math.max(15, Number(lecDuration) || 90),
      track:
        lecSubject === 'English' || lecSubject === 'Physical Education'
          ? 'langPe'
          : lecTrack,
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
      takeaway: errTakeaway.trim() || 'Review concept & re-attempt similar PYQ.',
      status: 'Revisit',
    });
    setErrChapter('');
    setErrSummary('');
    setErrTakeaway('');
    setQuickLogOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Log"
      onClick={() => setQuickLogOpen(false)}
    >
      <div
        className="animate-soft-in w-full max-w-lg rounded-xl border border-line bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-1 rounded-lg bg-surface-muted p-1">
            <button
              type="button"
              onClick={() => {
                setMode('lecture');
                setOverrideGate(false);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === 'lecture'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {ws.sessionSingular}
            </button>
            <button
              type="button"
              onClick={() => setMode('error')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === 'error'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {ws.errorLogTitle}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setQuickLogOpen(false)}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
            aria-label="Close quick log"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === 'lecture' ? (
          <form onSubmit={handleLectureSubmit} className="space-y-4 p-5">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>
                Logging for <span className="font-mono text-ink">{selectedDate}</span>
              </span>
              <span className="font-mono tabular-nums">
                {activeLog.pwLectures.length} / {state.settings.pwLectureCap} lecture cap
              </span>
            </div>

            {showDppWarning && (
              <div className="space-y-2.5 rounded-lg border border-boards/40 bg-boards-soft p-3.5 text-xs text-ink">
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-boards"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-boards">
                      Same-Day DPP Gate — earlier DPP still pending
                    </p>
                    <p className="mt-0.5 text-ink-secondary">
                      You have already logged {activeLog.pwLectures.length} lectures today (cap:{' '}
                      {state.settings.pwLectureCap}). Finish the DPP below before stacking another
                      lecture to prevent backlog buildup.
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
                        Mark DPP done: <strong>{l.chapter}</strong> ({l.subject})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-ink-secondary">
                <span>Subject</span>
                <select
                  value={lecSubject}
                  onChange={(e) => setLecSubject(e.target.value as Subject)}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                >
                  {subjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-medium text-ink-secondary">
                <span>Duration (minutes)</span>
                <input
                  type="number"
                  min={15}
                  max={240}
                  step={5}
                  value={lecDuration}
                  onChange={(e) => setLecDuration(Number(e.target.value))}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-sm tabular-nums text-ink"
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
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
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
                placeholder="e.g. Lec 04 or feature milestone"
                value={lecTopic}
                onChange={(e) => setLecTopic(e.target.value)}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              />
            </label>

            <div className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Split Track Classification</span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setLecTrack('main12')}
                  className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    lecTrack === 'main12'
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                  }`}
                >
                  {ws.primaryTrackLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setLecTrack('bridgeOrBacklog')}
                  className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    lecTrack === 'bridgeOrBacklog'
                      ? 'border-jee bg-jee-soft text-jee'
                      : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                  }`}
                >
                  {ws.secondaryTrackLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setLecTrack('langPe')}
                  className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    lecTrack === 'langPe'
                      ? 'border-boards bg-boards-soft text-boards'
                      : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                  }`}
                >
                  {ws.bonusTrackLabel}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuickLogOpen(false)}
                className="rounded-lg border border-line px-4 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  showDppWarning && overrideGate
                    ? 'bg-boards text-white hover:opacity-90'
                    : 'bg-primary text-primary-ink hover:bg-primary-hover'
                }`}
              >
                {showDppWarning
                  ? overrideGate
                    ? 'Confirm Log Anyway'
                    : 'Log Lecture Anyway'
                  : 'Save Lecture'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleErrorSubmit} className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-ink-secondary">
                <span>Subject</span>
                <select
                  value={errSubject}
                  onChange={(e) => setErrSubject(e.target.value as Subject)}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                >
                  {subjects.map((s) => (
                    <option key={s} value={s}>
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
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                >
                  {mistakeTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs font-medium text-ink-secondary">
              <span>Chapter</span>
              <input
                list="quick-err-chapter-suggestions"
                placeholder="e.g. GOC"
                value={errChapter}
                onChange={(e) => setErrChapter(e.target.value)}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              />
              <datalist id="quick-err-chapter-suggestions">
                {chapterSuggestions.map((title) => (
                  <option key={title} value={title} />
                ))}
              </datalist>
            </label>

            <label className="block space-y-1 text-xs font-medium text-ink-secondary">
              <span>What went wrong / skipped question</span>
              <textarea
                required
                rows={2}
                placeholder="Briefly describe the question or error..."
                value={errSummary}
                onChange={(e) => setErrSummary(e.target.value)}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-ink-secondary">
              <span>Fix / Key takeaway</span>
              <input
                placeholder="e.g. Check hyperconjugation count before inductive effect"
                value={errTakeaway}
                onChange={(e) => setErrTakeaway(e.target.value)}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuickLogOpen(false)}
                className="rounded-lg border border-line px-4 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
              >
                Add to Error Log
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
