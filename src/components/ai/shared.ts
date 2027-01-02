import { useMemo } from 'react';
import { useStudy } from '../../context/StudyContext';
import { redactCredentialText } from '../../utils/privacy';
import { getPrivacyPrefs } from '../../utils/privacyCrypto';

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
  // Android/iOS WebViews expose unreliable or permission-blocked speech APIs;
  // hide voice entry points there instead of showing a broken control.
  if (document.documentElement.dataset.nativePlatform) return null;
  // Some browsers process Web Speech recognition on vendor servers rather
  // than on-device. Private Mode / Strict Offline Shield promise that
  // network AI is blocked, so voice capture must not bypass that boundary.
  const privacy = getPrivacyPrefs();
  if (privacy.mode === 'private' || privacy.strictOffline) return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { return document.execCommand('copy'); }
    catch { return false; }
    finally { area.remove(); }
  }
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown') {
  // Subject-derived names can contain path separators or characters that
  // are illegal in filenames on some platforms; keep the download a plain
  // file in the chosen folder, never a nested path.
  const safeFilename =
    filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim() || 'export.md';
  const file = new File([content], safeFilename, { type: `${mime};charset=utf-8` });
  const native = Boolean(document.documentElement.dataset.nativePlatform);
  // Native WebViews often ignore blob downloads. Prefer the system share
  // sheet there (Save to Files / Drive / WhatsApp), with clipboard fallback.
  if (native && navigator.canShare?.({ files: [file] })) {
    void navigator.share({ files: [file], title: safeFilename }).catch((err: unknown) => {
      // A user cancelling the share sheet must not silently copy the
      // (potentially private) pack to the clipboard instead.
      if (err instanceof Error && err.name === 'AbortError') return;
      void copyTextWithFallback(content);
    });
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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

    const pendingGoals = (state.goals ?? [])
      .filter((g) => !g.done)
      .slice(0, 12)
      .map((g) => ({ h: g.horizon, t: g.title, s: g.subject, d: g.dueDate }));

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
      pendingGoals,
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
    state.goals,
    state.tests,
    ws.appName,
    ws.subjects,
    youtubeSources,
  ]);
}

export function buildUnifiedContextMarkdown(params: {
  appName: string;
  profileTag?: string;
  selectedDate: string;
  scopeLabel?: string;
  chapters: Array<{ subject: string; title: string; status: string; highRoi?: boolean; notes?: string }>;
  errorLog: Array<{ subject: string; chapter: string; mistakeType: string; summary: string; takeaway: string; status: string }>;
  errorLogTitle: string;
  statusLabels: {
    Done?: string;
    'Needs Practice'?: string;
    'Priority Pending'?: string;
    Backlog?: string;
  };
  youtubeSources: Array<{
    title: string;
    author: string;
    url: string;
    subject: string;
    chapter: string;
    watched: boolean;
    summary?: string;
    keyConcepts?: string[];
    notebookNotes?: string;
    userNotes?: string;
  }>;
  sessions: Array<{ subject: string; chapter: string; topic: string; durationMin: number; notesRevised: boolean; dppSolved: boolean }>;
  sessionPlural: string;
  pairCheck1Label: string;
  pairCheck2Label: string;
  localNotes?: Array<{ title: string; subject: string; content: string }>;
  includeSyllabus?: boolean;
  includeErrors?: boolean;
  includeYouTube?: boolean;
  includeSessions?: boolean;
  includeLocalNotes?: boolean;
  heading?: string;
}): string {
  const {
    appName,
    profileTag,
    selectedDate,
    scopeLabel = 'All Subjects',
    chapters,
    errorLog,
    errorLogTitle,
    statusLabels,
    youtubeSources,
    sessions,
    sessionPlural,
    pairCheck1Label,
    pairCheck2Label,
    localNotes = [],
    includeSyllabus = true,
    includeErrors = true,
    includeYouTube = true,
    includeSessions = false,
    includeLocalNotes = true,
    heading = 'Study Source Pack',
  } = params;

  const sections: string[] = [
    // Callers may already prefix the heading with the app name; don't
    // emit "# App — App — Pack".
    heading.startsWith(appName) ? `# ${heading}` : `# ${appName} — ${heading}`,
    `Scope: ${scopeLabel}`,
    `Generated on: ${selectedDate}`,
    `Profile: ${profileTag || 'Independent Learner'}`,
    '',
  ];

  if (includeSyllabus) {
    sections.push('## 1. Syllabus & Roadmap');
    if (chapters.length === 0) {
      sections.push('_No roadmap items in this filter yet._');
    } else {
      const groups = ['Priority Pending', 'Needs Practice', 'Backlog', 'Done'] as const;
      const grouped = new Set<string>(groups);
      const renderItems = (items: typeof chapters) => {
        for (const item of items) {
          sections.push(
            `- **${item.subject}**: ${item.title}${item.highRoi ? ' (High Priority)' : ''}${
              item.notes ? ` — ${item.notes}` : ''
            }`
          );
        }
      };
      for (const st of groups) {
        const items = chapters.filter((c) => c.status === st);
        if (items.length > 0) {
          sections.push(`\n### ${statusLabels[st] || st}`);
          renderItems(items);
        }
      }
      // Unknown/future statuses must not silently vanish from the pack
      // while the export readiness count still includes them.
      const other = chapters.filter((c) => !grouped.has(c.status));
      if (other.length > 0) {
        sections.push('\n### Other');
        renderItems(other);
      }
    }
    sections.push('');
  }

  if (includeErrors) {
    sections.push(`## 2. ${errorLogTitle}`);
    if (errorLog.length === 0) {
      sections.push('_No errors logged in this filter yet._');
    } else {
      for (const err of errorLog.slice(0, 40)) {
        sections.push(
          `- [${err.status}] **${err.subject} · ${err.chapter}** (${err.mistakeType}): ${err.summary} → *Takeaway:* ${err.takeaway}`
        );
      }
      if (errorLog.length > 40) {
        sections.push(
          `_Showing the first 40 of ${errorLog.length} entries in this scope; ${errorLog.length - 40} more were not included in this pack._`
        );
      }
    }
    sections.push('');
  }

  if (includeYouTube) {
    sections.push('## 3. YouTube Video Library & Notes');
    if (youtubeSources.length === 0) {
      sections.push('_No YouTube sources in this filter yet._');
    } else {
      for (const vid of youtubeSources) {
        sections.push(`\n### ${vid.title}`);
        sections.push(`- Channel: ${vid.author}`);
        sections.push(`- Link: ${vid.url}`);
        sections.push(`- Subject / Chapter: ${vid.subject} · ${vid.chapter}`);
        sections.push(`- Watched: ${vid.watched ? 'Yes' : 'Not yet'}`);
        if (vid.summary) sections.push(`\n**Summary:** ${vid.summary}`);
        if (vid.keyConcepts && vid.keyConcepts.length > 0) {
          sections.push('\n**Key Concepts:**');
          vid.keyConcepts.forEach((k) => sections.push(`- ${k}`));
        }
        if (vid.notebookNotes) {
          sections.push(`\n**Detailed Notes:**\n${vid.notebookNotes}`);
        } else if (vid.userNotes) {
          sections.push(`\n**My Notes:**\n${vid.userNotes.slice(0, 1500)}`);
          if (vid.userNotes.length > 1500) {
            sections.push('_My Notes truncated at 1,500 characters in this pack._');
          }
        }
      }
    }
    sections.push('');
  }

  if (includeSessions) {
    sections.push(`## 4. Recent ${sessionPlural} (${selectedDate})`);
    if (sessions.length === 0) {
      sections.push(`_No ${sessionPlural.toLowerCase()} logged in this filter for ${selectedDate}._`);
    } else {
      for (const s of sessions) {
        sections.push(
          `- **${s.subject} · ${s.chapter}**: ${s.topic} (${s.durationMin}m) — ${pairCheck1Label}: ${
            s.notesRevised ? 'Yes' : 'No'
          }, ${pairCheck2Label}: ${s.dppSolved ? 'Yes' : 'No'}`
        );
      }
    }
    sections.push('');
  }

  if (includeLocalNotes) {
    sections.push('## 5. Custom Notebook Notes');
    if (localNotes.length === 0) {
      sections.push('_No custom notes in this filter yet._');
    } else {
      for (const note of localNotes) {
        sections.push(`\n### ${note.title} (${note.subject})`);
        sections.push(note.content.slice(0, 3000));
        if (note.content.length > 3000) {
          sections.push('_Note truncated at 3,000 characters in this pack._');
        }
      }
    }
    sections.push('');
  }

  // The pack is built to be pasted/uploaded into an external tool
  // (NotebookLM), so credential-shaped text pasted into notes, errors or
  // chapter notes must not ride along. Ordinary contact details stay.
  return redactCredentialText(sections.join('\n').trim());
}

