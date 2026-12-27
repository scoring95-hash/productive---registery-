import { useMemo } from 'react';
import { useStudy } from '../../context/StudyContext';

export interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Compact, token-efficient workspace snapshot shared across AI Chat & Quick Modal.
 */
export function useCompactAiContext() {
  const { state, selectedDate, activeLog } = useStudy();
  const ws = state.settings.workspace;
  const youtubeSources = state.youtubeSources ?? [];

  return useMemo(() => {
    const pendingChapters = state.chapters
      .filter((c) => c.status !== 'Done')
      .slice(0, 12)
      .map((c) => ({ t: c.title, s: c.subject, st: c.status, hi: c.highRoi }));
    const openErrors = state.errorLog
      .filter((e) => e.status === 'Revisit')
      .slice(0, 6)
      .map((e) => ({ s: e.subject, ch: e.chapter, sum: e.summary }));
    const upcomingTests = state.tests
      .filter((t) => t.status === 'Upcoming')
      .slice(0, 4)
      .map((t) => ({ t: t.title, d: t.scheduledDate }));

    return {
      app: ws.appName,
      date: selectedDate,
      subjects: ws.subjects,
      mvd: activeLog.mvdActive,
      techMin: activeLog.techMinutesUsed,
      sessions: activeLog.pwLectures.slice(0, 5).map((l) => ({
        s: l.subject,
        ch: l.chapter,
        m: l.durationMin,
      })),
      pendingChapters,
      openErrors,
      upcomingTests,
      videos: youtubeSources.slice(0, 6).map((v) => ({
        t: v.title,
        s: v.subject,
        w: v.watched,
      })),
    };
  }, [
    activeLog,
    selectedDate,
    state.chapters,
    state.errorLog,
    state.tests,
    ws.appName,
    ws.subjects,
    youtubeSources,
  ]);
}
