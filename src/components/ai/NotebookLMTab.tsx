import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  Youtube,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { loadLastNotebookExport, markNotebookExportedNow } from '../../utils/aiChatStorage';
import { downloadTextFile } from './shared';

interface ParsedNotebookResult {
  takeaways: string[];
  flashcards: Array<{
    subject?: string;
    chapter?: string;
    level?: string;
    question: string;
    answer: string;
    formulaCue?: string;
  }>;
  tasks: Array<{
    title: string;
    subject: string;
    status?: 'Needs Practice' | 'Priority Pending' | 'Backlog';
  }>;
}

const NOTEBOOKLM_PROMPTS = [
  {
    title: 'Audio Overview (Podcast)',
    text: 'Create a calm, two-host podcast discussion summarizing the key ideas from my sources. Spend extra time on my Error Log mistakes and Priority Pending topics, using everyday analogies.',
  },
  {
    title: 'Active Recall Study Guide',
    text: 'Build a structured study guide organized by topic: (1) core definitions and formulas, (2) common exam traps from my mistake log, and (3) 10 short-answer self-test questions with answers at the end.',
  },
  {
    title: 'Weak-Spot Action Plan',
    text: 'Look across my YouTube lecture notes and pending roadmap items. Recommend the 3 highest-impact topics to finish first this week and explain what each session should produce.',
  },
];

function formatExportDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function NotebookLMTab() {
  const { state, selectedDate, activeLog, showToast, addGrillCard, addChapter } = useStudy();
  const ws = state.settings.workspace;
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeSources = state.youtubeSources ?? [];

  const nbFileInputRef = useRef<HTMLInputElement | null>(null);
  const [nbSubjectFilter, setNbSubjectFilter] = useState<string>('all');
  const [includeSyllabus, setIncludeSyllabus] = useState(true);
  const [includeErrors, setIncludeErrors] = useState(true);
  const [includeYouTube, setIncludeYouTube] = useState(true);
  const [includeSessions, setIncludeSessions] = useState(true);
  const [lastExportIso, setLastExportIso] = useState<string | null>(() => loadLastNotebookExport());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [nbPasteText, setNbPasteText] = useState('');
  const [nbSubject, setNbSubject] = useState(subjects[0]);
  const [nbChapter, setNbChapter] = useState('NotebookLM Import');
  const [nbParsing, setNbParsing] = useState(false);
  const [nbError, setNbError] = useState<string | null>(null);
  const [nbResult, setNbResult] = useState<ParsedNotebookResult | null>(null);
  const [nbCardsImported, setNbCardsImported] = useState(false);
  const [nbTasksImported, setNbTasksImported] = useState(false);

  const matchesSubject = (sub: string) =>
    nbSubjectFilter === 'all' || sub.toLowerCase() === nbSubjectFilter.toLowerCase();

  const filteredYouTube = useMemo(
    () => youtubeSources.filter((v) => matchesSubject(v.subject)),
    [youtubeSources, nbSubjectFilter]
  );

  const notebookYouTubeUrls = useMemo(
    () => filteredYouTube.map((v) => v.url).join('\n'),
    [filteredYouTube]
  );

  const packMarkdown = useMemo(() => {
    const scopeLabel = nbSubjectFilter === 'all' ? 'All Subjects' : nbSubjectFilter;
    const sections: string[] = [
      `# ${ws.appName} — Study Source Pack for NotebookLM`,
      `Scope: ${scopeLabel}`,
      `Generated on: ${selectedDate}`,
      `Profile: ${ws.profileTag || 'Independent Learner'}`,
      '',
    ];

    if (includeSyllabus) {
      sections.push('## 1. Syllabus & Roadmap');
      const filtered = state.chapters.filter((c) => matchesSubject(c.subject));
      if (filtered.length === 0) {
        sections.push('_No roadmap items in this filter yet._');
      } else {
        const groups = ['Priority Pending', 'Needs Practice', 'Backlog', 'Done'] as const;
        for (const st of groups) {
          const items = filtered.filter((c) => c.status === st);
          if (items.length > 0) {
            sections.push(`\n### ${ws.statusLabels[st] || st}`);
            for (const item of items) {
              sections.push(
                `- **${item.subject}**: ${item.title}${item.highRoi ? ' (High Priority)' : ''}${
                  item.notes ? ` — ${item.notes}` : ''
                }`
              );
            }
          }
        }
      }
      sections.push('');
    }

    if (includeErrors) {
      sections.push(`## 2. ${ws.errorLogTitle}`);
      const filtered = state.errorLog.filter((e) => matchesSubject(e.subject));
      if (filtered.length === 0) {
        sections.push('_No errors logged in this filter yet._');
      } else {
        for (const err of filtered.slice(0, 40)) {
          sections.push(
            `- [${err.status}] **${err.subject} · ${err.chapter}** (${err.mistakeType}): ${err.summary} → *Takeaway:* ${err.takeaway}`
          );
        }
      }
      sections.push('');
    }

    if (includeYouTube) {
      sections.push('## 3. YouTube Lecture Library & AI Notes');
      if (filteredYouTube.length === 0) {
        sections.push('_No YouTube sources in this filter yet._');
      } else {
        for (const vid of filteredYouTube) {
          sections.push(`\n### ${vid.title}`);
          sections.push(`- Channel: ${vid.author}`);
          sections.push(`- Link: ${vid.url}`);
          sections.push(`- Subject / Chapter: ${vid.subject} · ${vid.chapter}`);
          sections.push(`- Watched: ${vid.watched ? 'Yes' : 'Not yet'}`);
          if (vid.summary) sections.push(`\n**Summary:** ${vid.summary}`);
          if (vid.keyConcepts.length > 0) {
            sections.push('\n**Key Concepts:**');
            vid.keyConcepts.forEach((k) => sections.push(`- ${k}`));
          }
          if (vid.notebookNotes) {
            sections.push(`\n**Detailed Notes:**\n${vid.notebookNotes}`);
          } else if (vid.userNotes) {
            sections.push(`\n**My Notes:**\n${vid.userNotes.slice(0, 1500)}`);
          }
        }
      }
      sections.push('');
    }

    if (includeSessions) {
      sections.push(`## 4. Recent ${ws.sessionPlural} (${selectedDate})`);
      const filtered = activeLog.pwLectures.filter((l) => matchesSubject(l.subject));
      if (filtered.length === 0) {
        sections.push(`_No ${ws.sessionPlural.toLowerCase()} logged in this filter for ${selectedDate}._`);
      } else {
        for (const s of filtered) {
          sections.push(
            `- **${s.subject} · ${s.chapter}**: ${s.topic} (${s.durationMin}m) — ${ws.pairCheck1Label}: ${
              s.notesRevised ? 'Yes' : 'No'
            }, ${ws.pairCheck2Label}: ${s.dppSolved ? 'Yes' : 'No'}`
          );
        }
      }
      sections.push('');
    }

    return sections.join('\n').trim();
  }, [
    activeLog.pwLectures,
    filteredYouTube,
    includeErrors,
    includeSessions,
    includeSyllabus,
    includeYouTube,
    nbSubjectFilter,
    selectedDate,
    state.chapters,
    state.errorLog,
    ws,
  ]);

  const packWordCount = useMemo(
    () => packMarkdown.split(/\s+/).filter(Boolean).length,
    [packMarkdown]
  );
  const packReadMin = Math.max(1, Math.round(packWordCount / 220));
  const lastExportLabel = formatExportDate(lastExportIso);

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      showToast('Copy failed.', 'warning');
    }
  };

  const handleExportPack = (kind: 'copy' | 'md' | 'txt') => {
    const slug = nbSubjectFilter === 'all' ? 'all' : nbSubjectFilter.toLowerCase().replace(/\s+/g, '-');
    if (kind === 'copy') void copyText('nb-pack', packMarkdown, 'Source Pack copied.');
    else if (kind === 'md') {
      downloadTextFile(`notebooklm-${slug}-${selectedDate}.md`, packMarkdown, 'text/markdown');
      showToast('Downloaded Markdown source pack.', 'success');
    } else {
      downloadTextFile(`notebooklm-${slug}-${selectedDate}.txt`, packMarkdown, 'text/plain');
      showToast('Downloaded text source pack.', 'success');
    }
    setLastExportIso(markNotebookExportedNow());
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setNbPasteText((await file.text()).slice(0, 24000));
      setNbError(null);
      showToast(`Loaded "${file.name}".`, 'success');
    } catch {
      setNbError('Could not read file. Use a .txt or .md file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleParse = async () => {
    setNbError(null);
    setNbCardsImported(false);
    setNbTasksImported(false);
    setNbParsing(true);
    try {
      const resp = await fetch('/api/notebooklm/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: nbPasteText,
          defaultSubject: nbSubject,
          defaultChapter: nbChapter.trim() || 'NotebookLM Import',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Could not parse notes.');
      setNbResult({
        takeaways: Array.isArray(data.takeaways) ? data.takeaways : [],
        flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
        tasks: Array.isArray(data.tasks) ? data.tasks : [],
      });
      showToast('NotebookLM content organized for review.', 'success');
    } catch (err) {
      setNbError(err instanceof Error ? err.message : 'Failed to parse notes.');
    } finally {
      setNbParsing(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="pr-panel p-4 grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
        {[
          { step: '1', title: 'Export Source Pack', body: 'Filter by subject and copy or download your Markdown pack & YouTube URLs.' },
          { step: '2', title: 'Open in NotebookLM', body: 'Upload the file or paste YouTube links as sources inside Google NotebookLM.' },
          { step: '3', title: 'Import Notes Back', body: 'Paste or upload NotebookLM’s study guide to turn it into flashcards & tasks.' },
        ].map((s) => (
          <div key={s.step} className="flex items-start gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[11px] font-bold text-primary">
              {s.step}
            </span>
            <div>
              <p className="font-semibold text-ink">{s.title}</p>
              <p className="mt-0.5 text-ink-secondary">{s.body}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="pr-panel p-4 space-y-4 lg:col-span-7 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="pr-heading-sm text-sm font-bold text-ink">1. Build Source Pack</h2>
              <p className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-muted">
                <span className="inline-flex items-center gap-1">
                  <FileText className="h-3 w-3" /> {packWordCount} words (~{packReadMin} min read)
                </span>
                {lastExportLabel && <span>· Exported {lastExportLabel}</span>}
              </p>
            </div>
            <a
              href="https://notebooklm.google.com/"
              target="_blank"
              rel="noreferrer"
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink"
            >
              <span>Open NotebookLM</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {['all', ...subjects].map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => setNbSubjectFilter(sub)}
                className={`pr-pill border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  nbSubjectFilter === sub
                    ? 'border-primary bg-primary text-primary-ink'
                    : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                }`}
              >
                {sub === 'all' ? 'All Subjects' : sub}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
            {[
              { label: 'Syllabus & Backlog', val: includeSyllabus, set: setIncludeSyllabus },
              { label: ws.errorLogTitle, val: includeErrors, set: setIncludeErrors },
              { label: `YouTube (${filteredYouTube.length})`, val: includeYouTube, set: setIncludeYouTube },
              { label: 'Today Sessions', val: includeSessions, set: setIncludeSessions },
            ].map((opt) => (
              <label
                key={opt.label}
                className={`pr-card flex items-center gap-2 px-3 py-2 cursor-pointer ${
                  opt.val ? 'border-primary bg-primary-soft/40 text-ink' : 'bg-canvas text-ink-secondary'
                }`}
              >
                <input
                  type="checkbox"
                  checked={opt.val}
                  onChange={(e) => opt.set(e.target.checked)}
                  className="accent-[var(--accent-primary)]"
                />
                <span className="truncate">{opt.label}</span>
              </label>
            ))}
          </div>

          <pre className="pr-control max-h-72 overflow-y-auto whitespace-pre-wrap p-3 font-sans text-xs leading-relaxed text-ink-secondary">
            {packMarkdown}
          </pre>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportPack('copy')}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary-soft px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copiedKey === 'nb-pack' ? 'Copied' : 'Copy Pack'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportPack('md')}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Download .md
            </button>
            <button
              type="button"
              onClick={() => handleExportPack('txt')}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Download .txt
            </button>
            {filteredYouTube.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'nb-yt-urls',
                    notebookYouTubeUrls,
                    `Copied ${filteredYouTube.length} YouTube URL${filteredYouTube.length === 1 ? '' : 's'}.`
                  )
                }
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
              >
                <Youtube className="h-3.5 w-3.5" />
                <span>
                  {copiedKey === 'nb-yt-urls'
                    ? 'URLs Copied'
                    : `Copy URLs (${filteredYouTube.length})`}
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="pr-panel p-4 space-y-3 lg:col-span-5 sm:p-5">
          <h2 className="pr-heading-sm text-sm font-bold text-ink">Prompts for NotebookLM</h2>
          <p className="text-xs text-ink-secondary">
            Google NotebookLM has no public sync API yet, so copy any prompt below right after uploading your pack:
          </p>
          <div className="space-y-2.5">
            {NOTEBOOKLM_PROMPTS.map((tpl, i) => (
              <div key={tpl.title} className="pr-card bg-canvas p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">{tpl.title}</p>
                  <button
                    type="button"
                    onClick={() => void copyText(`tpl-${i}`, tpl.text, 'Prompt copied.')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedKey === `tpl-${i}` ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-ink-secondary">{tpl.text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="pr-panel p-4 space-y-3 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              2. Import Back from NotebookLM
            </h2>
            <p className="text-xs text-ink-secondary">
              Paste notes or load a <code className="font-mono">.md</code> / <code className="font-mono">.txt</code> file. AI will extract flashcards and roadmap tasks for review.
            </p>
          </div>
          <div>
            <input
              ref={nbFileInputRef}
              type="file"
              accept=".txt,.md,text/plain,text/markdown"
              className="hidden"
              onChange={(e) => void handleFileUpload(e)}
            />
            <button
              type="button"
              onClick={() => nbFileInputRef.current?.click()}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" /> Load .md / .txt
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-ink-secondary">
            <span>Default Subject</span>
            <select
              value={nbSubject}
              onChange={(e) => setNbSubject(e.target.value)}
              className="pr-control w-full px-3 py-2 text-xs"
            >
              {subjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-ink-secondary">
            <span>Default Chapter / Tag</span>
            <input
              value={nbChapter}
              onChange={(e) => setNbChapter(e.target.value)}
              className="pr-control w-full px-3 py-2 text-xs"
            />
          </label>
        </div>

        <textarea
          rows={5}
          value={nbPasteText}
          onChange={(e) => setNbPasteText(e.target.value)}
          placeholder="Paste your NotebookLM study guide, quiz questions, or briefing doc here…"
          className="pr-control w-full px-3 py-2 text-sm"
        />

        {nbError && (
          <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
            {nbError}
          </p>
        )}

        <button
          type="button"
          onClick={() => void handleParse()}
          disabled={nbParsing || nbPasteText.trim().length < 20}
          className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
        >
          {nbParsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          <span>{nbParsing ? 'Extracting…' : 'Extract Flashcards & Tasks'}</span>
        </button>

        {nbResult && (
          <div className="pr-card bg-canvas p-4 space-y-4">
            {nbResult.takeaways.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-ink">Key Takeaways</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-ink-secondary">
                  {nbResult.takeaways.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            {nbResult.flashcards.length > 0 && (
              <div className="space-y-2 border-t border-line pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    Flashcards ({nbResult.flashcards.length})
                  </p>
                  <button
                    type="button"
                    disabled={nbCardsImported}
                    onClick={() => {
                      nbResult.flashcards.forEach((fc) =>
                        addGrillCard({
                          subject: fc.subject || nbSubject,
                          chapter: fc.chapter || nbChapter || 'NotebookLM Import',
                          level: fc.level || ws.grillLevels[0] || 'Core',
                          question: fc.question,
                          answer: fc.answer,
                          formulaCue: fc.formulaCue || undefined,
                        })
                      );
                      setNbCardsImported(true);
                      showToast(`Imported ${nbResult.flashcards.length} cards to ${ws.navLabels.grill}.`, 'success');
                    }}
                    className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
                  >
                    {nbCardsImported ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" /> Imported to {ws.navLabels.grill}
                      </>
                    ) : (
                      <>
                        <Plus className="h-3 w-3" /> Import All to {ws.navLabels.grill}
                      </>
                    )}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {nbResult.flashcards.map((fc, i) => (
                    <div key={i} className="pr-control p-2.5 text-xs space-y-1">
                      <p className="font-medium text-ink">Q: {fc.question}</p>
                      <p className="text-ink-secondary">A: {fc.answer}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {nbResult.tasks.length > 0 && (
              <div className="space-y-2 border-t border-line pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    Follow-up Tasks ({nbResult.tasks.length})
                  </p>
                  <button
                    type="button"
                    disabled={nbTasksImported}
                    onClick={() => {
                      nbResult.tasks.forEach((task) =>
                        addChapter({
                          title: task.title,
                          subject: task.subject || nbSubject,
                          classLevel: 12,
                          status: task.status || 'Needs Practice',
                          isBridge: false,
                          highRoi: true,
                        })
                      );
                      setNbTasksImported(true);
                      showToast(`Added ${nbResult.tasks.length} tasks to roadmap.`, 'success');
                    }}
                    className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
                  >
                    {nbTasksImported ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" /> Added to {ws.navLabels.syllabus}
                      </>
                    ) : (
                      <>
                        <Plus className="h-3 w-3" /> Add All to {ws.navLabels.syllabus}
                      </>
                    )}
                  </button>
                </div>
                <ul className="space-y-1 text-xs text-ink-secondary">
                  {nbResult.tasks.map((task, i) => (
                    <li key={i}>
                      • <strong className="text-ink">{task.title}</strong> ({task.subject})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
