import { AiProposedAction, NavTab, StudyOSState } from '../types/study';
import { ThemeId } from '../data/themes';
import { AssistantMode } from './aiChatStorage';
import {
  answerQuestionFromSources,
  buildFlashcards,
  buildStudyGuide,
  LocalCustomNote,
  NotebookSourceItem,
} from './notebookEngine';
import { secureRandomToken } from './secureRandom';

export interface LocalArtifact {
  id: string;
  title: string;
  kind: 'plan' | 'quiz' | 'audit' | 'notes';
  markdown: string;
}

export interface LocalUiAction {
  id: string;
  kind: 'startTimer' | 'setTheme' | 'toggleDiscreet' | 'lockApp' | 'navigate';
  label: string;
  tab?: NavTab;
  theme?: ThemeId;
  slotId?: string;
}

export interface LocalCoachResponse {
  reply: string;
  actions: AiProposedAction[];
  uiActions?: LocalUiAction[];
  artifact?: LocalArtifact;
}

function makeActionId(prefix: string): string {
  return `lc-${prefix}-${Date.now().toString(36)}-${secureRandomToken(5)}`;
}

function addDaysToIso(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateKey;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function resolveDateMention(text: string, fallbackDate: string): string {
  const lower = text.toLowerCase();
  const isoMatch = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];
  if (/\btomorrow\b/.test(lower)) return addDaysToIso(fallbackDate, 1);
  if (/\bnext week\b/.test(lower)) return addDaysToIso(fallbackDate, 7);
  return fallbackDate;
}

function stripDateTokens(text: string): string {
  return text
    .replace(/\b(on|for|by)\s+(\d{4}-\d{2}-\d{2}|tomorrow|today|next week)\b/gi, '')
    .replace(/\b(tomorrow|today)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseMinutesMention(ql: string): number | null {
  const hm = ql.match(/\b(\d{1,2})\s*(?:h|hr|hrs|hours?)\s*(?:(\d{1,2})\s*(?:m|min|mins|minutes?)?)?\b/);
  if (hm) {
    const hrs = Number(hm[1]) || 0;
    const mins = Number(hm[2]) || 0;
    const total = hrs * 60 + mins;
    if (total >= 5 && total <= 600) return total;
  }
  const mOnly = ql.match(/\b(\d{1,3})\s*(?:m|min|mins|minutes?)\b/);
  if (mOnly) {
    const total = Number(mOnly[1]);
    if (total >= 5 && total <= 600) return total;
  }
  return null;
}

function detectSlotMention(ql: string): string {
  if (/\bmorning|\bam\b/.test(ql)) return 'Morning';
  if (/\bafternoon|\bnoon|\bpm\b/.test(ql)) return 'Afternoon';
  if (/\bevening|\bnight|\beve\b/.test(ql)) return 'Evening';
  return 'Anytime';
}

/**
 * Deterministic, private, zero-API-key local assistant ("Local Coach").
 * Parses everyday natural-language commands across every module, generates
 * structured Markdown artifacts, and proposes confirmable actions without
 * making network calls or pretending to be an LLM.
 */
export function runLocalCoach(params: {
  prompt: string;
  mode: AssistantMode;
  state: StudyOSState;
  selectedDate: string;
  localNotes: LocalCustomNote[];
}): LocalCoachResponse {
  const { prompt, mode, state, selectedDate, localNotes } = params;
  const q = prompt.trim();
  const ql = q.toLowerCase();
  const ws = state.settings.workspace;
  const aiName = ws.navLabels.ai || 'AI';
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const activeLog = state.dailyLogs[selectedDate] || {
    mvdActive: false,
    techMinutesUsed: 0,
    pwLectures: [],
    blocks: {
      block1: { completed: false, minutesLogged: 0, subject: '', note: '' },
      block2: { completed: false, minutesLogged: 0, subject: '', note: '' },
      gym: { completed: false, minutesLogged: 0, subject: '', note: '' },
      block3: { completed: false, minutesLogged: 0, subject: '', note: '' },
    },
  };

  const pending = state.chapters.filter((c) => c.status !== 'Done');
  const priority = pending.filter((c) => c.status === 'Priority Pending');
  const needsPractice = pending.filter((c) => c.status === 'Needs Practice');
  const openErrors = state.errorLog.filter((e) => e.status === 'Revisit');
  const upcomingTests = state.tests
    .filter((t) => t.status === 'Upcoming')
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  const videos = state.youtubeSources ?? [];
  const unwatched = videos.filter((v) => !v.watched);
  const firstPendingSub = (text: string) =>
    subjects.find((s) => text.toLowerCase().includes(s.toLowerCase())) || subjects[0];

  // 0. Instant UI controls (all 6 luxury themes, discreet mode, lock, timer, navigation)
  if (/\b(porcelain sky|sky theme|atlantic navy|blue theme)\b/.test(ql)) {
    return {
      reply: 'Ready to switch to **Porcelain Sky** light mode.',
      actions: [],
      uiActions: [
        { id: makeActionId('ui'), kind: 'setTheme', theme: 'cyan', label: 'Switch to Porcelain Sky' },
      ],
    };
  }
  if (/\b(warm ivory|ivory theme|oxford navy)\b/.test(ql)) {
    return {
      reply: 'Ready to switch to **Warm Ivory** light mode.',
      actions: [],
      uiActions: [
        { id: makeActionId('ui'), kind: 'setTheme', theme: 'paper', label: 'Switch to Warm Ivory' },
      ],
    };
  }
  if (/\b(cashmere rose|bordeaux|rose theme|burgundy)\b/.test(ql)) {
    return {
      reply: 'Ready to switch to **Cashmere Rose** light mode.',
      actions: [],
      uiActions: [
        { id: makeActionId('ui'), kind: 'setTheme', theme: 'magenta', label: 'Switch to Cashmere Rose' },
      ],
    };
  }
  if (/\b(eucalyptus stone|eucalyptus|cypress|stone theme)\b/.test(ql)) {
    return {
      reply: 'Ready to switch to **Eucalyptus Stone** light mode.',
      actions: [],
      uiActions: [
        { id: makeActionId('ui'), kind: 'setTheme', theme: 'lime', label: 'Switch to Eucalyptus Stone' },
      ],
    };
  }
  if (/\b(dark mode|night mode|obsidian gold|obsidian|soft charcoal)\b/.test(ql)) {
    return {
      reply: 'Ready to switch to **Obsidian Gold** dark mode.',
      actions: [],
      uiActions: [
        { id: makeActionId('ui'), kind: 'setTheme', theme: 'night', label: 'Switch to Obsidian Gold' },
      ],
    };
  }
  if (/\b(light mode|day mode|gallery pearl|minimal studio)\b/.test(ql)) {
    return {
      reply: 'Ready to switch back to **Gallery Pearl** light mode.',
      actions: [],
      uiActions: [
        { id: makeActionId('ui'), kind: 'setTheme', theme: 'calm', label: 'Switch to Minimal Studio' },
      ],
    };
  }
  if (/\b(discreet|blur screen|privacy mode|hide screen)\b/.test(ql)) {
    return {
      reply: 'Use **Discreet Mode** (`Alt+P`) to softly blur cards across the app on shared screens.',
      actions: [],
      uiActions: [
        { id: makeActionId('ui'), kind: 'toggleDiscreet', label: 'Toggle Discreet Mode' },
      ],
    };
  }
  if (/\block (the )?(app|workspace|screen)\b/.test(ql)) {
    return {
      reply: 'Ready to lock your workspace right now.',
      actions: [],
      uiActions: [{ id: makeActionId('ui'), kind: 'lockApp', label: 'Lock Workspace Now' }],
    };
  }
  if (/\b(start|begin|resume)\s+(focus|timer|block|pomodoro)\b/.test(ql)) {
    const blocks = state.settings.customBlocks ?? [];
    const nextSlot = blocks.find((b) => !b.isRecovery)?.id || 'block1';
    return {
      reply: 'Ready to launch your live focus timer and jump to **Today**.',
      actions: [],
      uiActions: [
        { id: makeActionId('ui'), kind: 'startTimer', slotId: nextSlot, label: 'Start Focus Timer' },
      ],
    };
  }
  const navMatch = ql.match(/^(?:open|go to|show|jump to)\s+(overview|home|today|roadmap|syllabus|tests?|errors?|milestones?|grill|cards?|ai|notes?|youtube|customize|settings|privacy)\b/);
  if (navMatch) {
    const target = navMatch[1];
    const tabMap: Record<string, { tab: NavTab; label: string }> = {
      overview: { tab: 'overview', label: ws.navLabels.overview || 'Overview' },
      home: { tab: 'overview', label: ws.navLabels.overview || 'Overview' },
      today: { tab: 'today', label: ws.navLabels.today },
      roadmap: { tab: 'syllabus', label: ws.navLabels.syllabus },
      syllabus: { tab: 'syllabus', label: ws.navLabels.syllabus },
      test: { tab: 'tests', label: ws.navLabels.tests },
      tests: { tab: 'tests', label: ws.navLabels.tests },
      error: { tab: 'tests', label: ws.navLabels.tests },
      errors: { tab: 'tests', label: ws.navLabels.tests },
      milestone: { tab: 'tests', label: ws.navLabels.tests },
      milestones: { tab: 'tests', label: ws.navLabels.tests },
      grill: { tab: 'grill', label: ws.navLabels.grill },
      card: { tab: 'grill', label: ws.navLabels.grill },
      cards: { tab: 'grill', label: ws.navLabels.grill },
      ai: { tab: 'ai', label: aiName },
      notes: { tab: 'ai', label: `${aiName} · Notes` },
      note: { tab: 'ai', label: `${aiName} · Notes` },
      youtube: { tab: 'ai', label: `${aiName} · YouTube` },
      customize: { tab: 'customize', label: ws.navLabels.customize },
      settings: { tab: 'customize', label: ws.navLabels.customize },
      privacy: { tab: 'customize', label: `${ws.navLabels.customize} · Privacy` },
    };
    const dest = tabMap[target];
    if (dest) {
      return {
        reply: `Opening **${dest.label}**.`,
        actions: [],
        uiActions: [{ id: makeActionId('nav'), kind: 'navigate', tab: dest.tab, label: `Open ${dest.label}` }],
      };
    }
  }

  // 1a. Light Day / MVD Mode (on or off)
  if (/\b(disable|turn off|exit|end)\s+(mvd|light day|minimum viable day)\b/.test(ql)) {
    return {
      reply: 'Ready to switch back to your regular daily plan.',
      actions: [
        {
          id: makeActionId('mvd'),
          name: 'setMvdMode',
          args: { enabled: false },
          summary: 'Turn off Light Day (MVD) mode',
          status: 'pending',
        },
      ],
    };
  }
  if (/\b(enable|turn on|activate|use)\s+(mvd|light day|minimum viable day)\b/.test(ql) || /\blight day\b/.test(ql)) {
    return {
      reply: 'Prepared a **Light Day (MVD)** toggle so you can protect consistency on a busy or low-energy day.',
      actions: [
        {
          id: makeActionId('mvd'),
          name: 'setMvdMode',
          args: { enabled: true },
          summary: 'Turn on Light Day (MVD) mode',
          status: 'pending',
        },
      ],
    };
  }

  // 1b. Screen / Tech Minutes logging
  const techMatch = ql.match(/\b(?:log|add|used)\s+(\d{1,3})\s*(?:m|min|mins|minutes?)?\s+(?:of\s+)?(?:screen|tech|leisure|phone|youtube|scroll)\b/);
  if (techMatch) {
    const mins = Math.max(5, Math.min(480, Number(techMatch[1])));
    return {
      reply: `Prepared a **+${mins} min** update to your daily leisure/tech budget.`,
      actions: [
        {
          id: makeActionId('tech'),
          name: 'logTechMinutes',
          args: { minutes: mins, mode: 'add' },
          summary: `Add ${mins}m to daily screen/tech tracker`,
          status: 'pending',
        },
      ],
    };
  }

  // 1c. Study / Work Session logging ("log 60m physics notes", "studied math for 1h 30m")
  if (/\b(log|studied|worked|practiced|spent)\b/.test(ql) && !/\b(mistake|error)\b/.test(ql)) {
    const mins = parseMinutesMention(ql);
    if (mins) {
      const detectedSub = firstPendingSub(q);
      const notesRevised = /\bnotes?\b/.test(ql);
      const dppSolved = /\b(dpp|practice|questions?|quiz|exercise|problems?|mcqs?)\b/.test(ql);
      const action: AiProposedAction = {
        id: makeActionId('log'),
        name: 'logStudySession',
        args: {
          subject: detectedSub,
          chapter: priority[0]?.title || `${detectedSub} Focus`,
          topic: q.slice(0, 70),
          durationMin: mins,
          notesRevised,
          dppSolved,
        },
        summary: `Log ${mins}m ${detectedSub} session${notesRevised ? ' (notes revised)' : dppSolved ? ' (practice done)' : ''}`,
        status: 'pending',
      };
      return {
        reply: `Prepared a **${mins}-minute ${detectedSub}** session card. Click **Apply** to log it on **${selectedDate}**.`,
        actions: [action],
      };
    }
  }

  // 1d. Error / Mistake Log ("log mistake: sign error in integration")
  const errMatch = q.match(/\b(?:log|add|record)\s+(?:a\s+)?(?:mistake|error|review item)\b[:\s-]*(.+)/i);
  if (errMatch && errMatch[1].trim()) {
    const summaryText = errMatch[1].trim().slice(0, 140);
    const detectedSub = firstPendingSub(summaryText);
    return {
      reply: `Prepared a **${ws.errorLogTitle}** entry so you won't repeat this mistake.`,
      actions: [
        {
          id: makeActionId('err'),
          name: 'addErrorLogEntry',
          args: {
            subject: detectedSub,
            chapter: priority[0]?.title || 'General',
            summary: summaryText,
            mistakeType: ws.mistakeTypes[0] || 'Conceptual',
            takeaway: 'Re-solve carefully and note the exact check before moving on.',
          },
          summary: `Log ${detectedSub} review item: "${summaryText.slice(0, 52)}${summaryText.length > 52 ? '…' : ''}"`,
          status: 'pending',
        },
      ],
    };
  }

  // 1e. Scheduled Test / Milestone ("add test Physics Mock on 2027-01-12" / "schedule exam ...")
  const testMatch = q.match(/\b(?:add|schedule|create)\s+(?:a\s+)?(?:mock|test|exam|checkpoint|milestone)\b[:\s-]*(.+)/i);
  if (testMatch && testMatch[1].trim()) {
    const rawTitle = testMatch[1].trim();
    const targetDate = resolveDateMention(rawTitle, addDaysToIso(selectedDate, 1));
    const cleanTitle = stripDateTokens(rawTitle).slice(0, 80) || 'Checkpoint Test';
    return {
      reply: `Ready to schedule **"${cleanTitle}"** for **${targetDate}**.`,
      actions: [
        {
          id: makeActionId('test'),
          name: 'addScheduledTest',
          args: {
            title: cleanTitle,
            scheduledDate: targetDate,
            type: ws.testTypes[0] || 'Mock',
            scope: firstPendingSub(cleanTitle),
          },
          summary: `Schedule "${cleanTitle}" on ${targetDate}`,
          status: 'pending',
        },
      ],
    };
  }

  // 1f. Goals ("add weekly goal: 25 focused hours" / "add goal: finish optics tomorrow")
  const goalMatch = q.match(/\b(?:add|set|create)\s+(?:a\s+)?(?:(daily|weekly|monthly)\s+)?goal\b[:\s-]*(.+)/i);
  if (goalMatch && goalMatch[2].trim()) {
    const horizonRaw = (goalMatch[1] || 'daily').toLowerCase();
    const horizon = horizonRaw === 'weekly' || horizonRaw === 'monthly' ? horizonRaw : 'daily';
    const rawBody = goalMatch[2].trim();
    const dueDate = /\b(\d{4}-\d{2}-\d{2}|tomorrow|today|next week)\b/i.test(rawBody)
      ? resolveDateMention(rawBody, selectedDate)
      : undefined;
    const title = stripDateTokens(rawBody).slice(0, 90) || rawBody.slice(0, 90);
    return {
      reply: `Ready to add your **${horizon} goal**: **"${title}"**.`,
      actions: [
        {
          id: makeActionId('goal'),
          name: 'addGoalItem',
          args: {
            horizon,
            title,
            subject: subjects.find((s) => rawBody.toLowerCase().includes(s.toLowerCase())),
            dueDate,
          },
          summary: `Add ${horizon} goal: "${title}"${dueDate ? ` (due ${dueDate})` : ''}`,
          status: 'pending',
        },
      ],
    };
  }

  // 1g. Scheduled Day Task ("add task: solve 20 MCQs tomorrow morning")
  const taskMatch = q.match(/\b(?:add|schedule|create)\s+(?:a\s+)?(?:daily\s+)?task\b[:\s-]*(.+)/i);
  if (taskMatch && taskMatch[1].trim()) {
    const rawBody = taskMatch[1].trim();
    const targetDate = resolveDateMention(rawBody, selectedDate);
    const slot = detectSlotMention(rawBody.toLowerCase());
    const mins = parseMinutesMention(rawBody.toLowerCase());
    const cleanTitle = stripDateTokens(rawBody).slice(0, 90) || rawBody.slice(0, 90);
    return {
      reply: `Ready to add task **"${cleanTitle}"** on **${targetDate}** (${slot}).`,
      actions: [
        {
          id: makeActionId('task'),
          name: 'addScheduledTask',
          args: {
            title: cleanTitle,
            date: targetDate,
            slot,
            hours: mins ? Number((mins / 60).toFixed(2)) : undefined,
          },
          summary: `Add task "${cleanTitle}" (${targetDate} · ${slot})`,
          status: 'pending',
        },
      ],
    };
  }

  // 1h. Roadmap / Chapter Item ("add chapter: Electrostatics")
  const chapMatch = q.match(/\b(?:add|create)\s+(?:a\s+)?(?:chapter|topic|module|item)\b[:\s-]*(.+)/i);
  if (chapMatch && chapMatch[1].trim()) {
    const title = chapMatch[1].trim().slice(0, 80);
    const detectedSub = firstPendingSub(title);
    return {
      reply: `Ready to add **"${title}"** to your **${detectedSub}** roadmap.`,
      actions: [
        {
          id: makeActionId('chap'),
          name: 'addChapterItem',
          args: {
            title,
            subject: detectedSub,
            status: 'Priority Pending',
            highRoi: true,
          },
          summary: `Add roadmap item "${title}" (${detectedSub} · Priority Pending)`,
          status: 'pending',
        },
      ],
    };
  }

  // 1i. Explicit Flashcard Creation ("add card: Q ... | A ...")
  const cardMatch = q.match(/\b(?:add|create)\s+(?:a\s+)?(?:flash)?card\b[:\s-]*(.+)/i);
  if (cardMatch && cardMatch[1].includes('|')) {
    const [rawQ, rawA] = cardMatch[1].split('|').map((s) => s.trim());
    if (rawQ && rawA) {
      const detectedSub = firstPendingSub(rawQ);
      return {
        reply: `Prepared a new **${ws.navLabels.grill}** card in **${detectedSub}**.`,
        actions: [
          {
            id: makeActionId('fc'),
            name: 'addGrillCard',
            args: {
              subject: detectedSub,
              chapter: priority[0]?.title || 'General',
              level: ws.grillLevels[0] || 'Core',
              question: rawQ.slice(0, 220),
              answer: rawA.slice(0, 320),
            },
            summary: `Add recall card: "${rawQ.slice(0, 48)}${rawQ.length > 48 ? '…' : ''}"`,
            status: 'pending',
          },
        ],
      };
    }
  }

  // 1b. Summarize & quiz pasted video/lecture notes (from YouTube "Ask AI")
  const videoNoteMatch = q.match(
    /(?:summarize|quiz me|key ideas).*?(?:from|for)\s+"([^"]+)"\s*:\s*([\s\S]+)/i
  );
  if (videoNoteMatch) {
    const vidTitle = videoNoteMatch[1].trim();
    const rawSnippet = videoNoteMatch[2].trim();
    const detectedSub = firstPendingSub(`${vidTitle} ${rawSnippet}`);
    const src: NotebookSourceItem = {
      id: 'yt-ask-ai',
      title: vidTitle,
      kind: 'youtube',
      content: rawSnippet,
      subject: detectedSub,
    };
    const guide = buildStudyGuide(vidTitle, [src]);
    const cards = buildFlashcards([src]).slice(0, 3);
    const takeaways = guide.takeaways.slice(0, 3).map((t) => `- ${t.text}`);
    const replyLines = [
      `Here is a quick breakdown of **${vidTitle}** from your notes:`,
      takeaways.length > 0 ? takeaways.join('\n') : `- ${rawSnippet.slice(0, 180)}`,
      cards.length > 0
        ? `\nCreated **${cards.length} recall card${cards.length === 1 ? '' : 's'}** below — tap **Apply all** to save them to **${ws.navLabels.grill}**.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      reply: replyLines,
      actions: cards.map((c) => ({
        id: makeActionId('fc'),
        name: 'addGrillCard',
        args: {
          subject: detectedSub,
          chapter: vidTitle,
          level: ws.grillLevels[0] || 'Core',
          question: c.question,
          answer: c.answer,
        },
        summary: `Save recall card from "${vidTitle}"`,
        status: 'pending',
      })),
      artifact: {
        id: makeActionId('art'),
        title: `Notes · ${vidTitle}`,
        kind: 'notes',
        markdown: guide.markdown || `# ${vidTitle}\n\n${rawSnippet}`,
      },
    };
  }

  // 2. Active-recall Quiz Mode
  if (mode === 'quiz' || /\b(quiz|test me|flashcards?|active recall|grill|recall cards?)\b/.test(ql)) {
    const subjectFilter = subjects.find((s) => ql.includes(s.toLowerCase()));
    const poolErrors = subjectFilter
      ? openErrors.filter((e) => e.subject.toLowerCase() === subjectFilter.toLowerCase())
      : openErrors;
    const poolItems = subjectFilter
      ? pending.filter((c) => c.subject.toLowerCase() === subjectFilter.toLowerCase())
      : pending;

    const generatedCards: Array<{
      subject: string;
      chapter: string;
      question: string;
      answer: string;
    }> = [];

    for (const err of poolErrors.slice(0, 2)) {
      generatedCards.push({
        subject: err.subject,
        chapter: err.chapter,
        question: `Avoid repeating this ${err.mistakeType} trap in ${err.chapter}: ${err.summary.slice(0, 90)}`,
        answer: err.takeaway || 'Review the derivation/rule step by step and re-solve cleanly.',
      });
    }

    for (const item of poolItems.slice(0, 3 - generatedCards.length)) {
      generatedCards.push({
        subject: item.subject,
        chapter: item.title,
        question: `Explain the core rule, workflow, or 3 key steps of "${item.title}" without looking at notes.`,
        answer:
          item.notes?.trim() ||
          `Write down the core definitions, one worked example, and one common mistake for ${item.title}.`,
      });
    }

    if (generatedCards.length === 0) {
      generatedCards.push({
        subject: subjectFilter || subjects[0],
        chapter: 'Recall Check',
        question: 'What is the single most valuable idea you studied or built today?',
        answer: 'Summarize it in 2 plain sentences and connect it to tomorrow’s first block.',
      });
    }

    const quizMd = [
      `# Active-Recall Quiz Set (${subjectFilter || 'All Subjects'})`,
      '',
      ...generatedCards.map(
        (c, i) => `### Q${i + 1} · ${c.subject} (${c.chapter})\n**Prompt:** ${c.question}\n\n> **Check Answer:** ${c.answer}`
      ),
    ].join('\n\n');

    const actions: AiProposedAction[] = generatedCards.slice(0, 3).map((c) => ({
      id: makeActionId('fc'),
      name: 'addGrillCard',
      args: {
        subject: c.subject,
        chapter: c.chapter,
        level: ws.grillLevels[0] || 'Core',
        question: c.question,
        answer: c.answer,
      },
      summary: `Create ${ws.navLabels.grill} card: ${c.subject} · ${c.chapter}`,
      status: 'pending',
    }));

    return {
      reply: `Built a **${generatedCards.length}-question recall set** from your open errors and pending roadmap. Review below or tap **Apply all** to save them straight into **${ws.navLabels.grill}**.`,
      actions,
      artifact: {
        id: makeActionId('art'),
        title: `Recall Quiz (${subjectFilter || 'All'})`,
        kind: 'quiz',
        markdown: quizMd,
      },
    };
  }

  // 3. Daily Plan / Briefing / Coach Mode
  if (
    mode === 'coach' ||
    /\b(plan|briefing|schedule|today|block|priorit|routine|focus|pacing|what should i do|remaining|next)\b/.test(ql)
  ) {
    const b1 = priority[0] || needsPractice[0] || pending[0];
    const b2 = priority[1] || needsPractice[0] || pending[1];
    const b3Err = openErrors[0];
    const b3Vid = unwatched[0];
    const nextTest = upcomingTests[0];
    const loggedMins = activeLog.pwLectures.reduce((acc, l) => acc + l.durationMin, 0);

    const lines = [
      `# ${ws.appName} — Daily Focus Blueprint`,
      `Date: **${selectedDate}** · Logged today: **${loggedMins} min** · Light Day: **${activeLog.mvdActive ? 'Active' : 'Off'}**`,
      '',
      '## Block 1 · Deep Priority Work',
      b1
        ? `- Focus on **${b1.subject} — ${b1.title}** (${b1.status}${b1.highRoi ? ' · High ROI' : ''}).\n- Target: Complete 1 core concept pass + 1 active practice round.`
        : `- No pending roadmap items yet. Add your top priority in **${ws.navLabels.syllabus}**.`,
      '',
      '## Block 2 · Build Momentum',
      b2 && b2.id !== b1?.id
        ? `- Move **${b2.subject} — ${b2.title}** forward (${state.settings.block2Hours}h block).\n- Close the session by writing a 2-line takeaway note.`
        : `- Revisit **${needsPractice[0]?.title || subjects[0]}** drills or run a 10-minute **${ws.navLabels.grill}** recall sprint.`,
      '',
      '## Block 3 · Close Loops & Review',
      b3Err
        ? `- Resolve open **${ws.errorLogTitle}** item: **${b3Err.subject} · ${b3Err.chapter}** — ${b3Err.summary}`
        : '- Zero unresolved error items — keep the loop clean!',
      b3Vid
        ? `- Watch unwatched video: **${b3Vid.title}** (${b3Vid.subject}) and add \`[timestamp]\` notes.`
        : videos.length > 0
          ? `- All ${videos.length} saved videos marked watched! Export notes or run an audio recap.`
          : '- Save 1 high-signal lecture in **YouTube** inside the AI tab to pair with your notes.',
      '',
      '## Next Checkpoint & Quick Win',
      nextTest
        ? `- Upcoming: **${nextTest.title}** on **${nextTest.scheduledDate}** (${nextTest.scope || 'Full scope'}).`
        : `- No upcoming ${ws.milestoneLabel.toLowerCase()} scheduled — stay steady with daily blocks.`,
      `- **5-Min Quick Win:** Open **${aiName} → Notes** to turn saved notes into flashcards or a spoken recap.`,
    ];

    const summary = [
      `Here is your grounded **3-Block Daily Briefing** for **${selectedDate}**:`,
      '',
      `1. **Block 1:** ${b1 ? `${b1.subject} — ${b1.title}` : 'Pick 1 primary goal'}`,
      `2. **Block 2:** ${b2 && b2.id !== b1?.id ? `${b2.subject} — ${b2.title}` : 'Active recall / practice sprint'}`,
      `3. **Block 3:** ${b3Err ? `Fix error in ${b3Err.chapter}` : b3Vid ? `Watch "${b3Vid.title}"` : 'Review notes & protect sleep'}`,
    ].join('\n');

    const proposed: AiProposedAction[] = b1
      ? [
          {
            id: makeActionId('task'),
            name: 'addScheduledTask',
            args: {
              title: `Focus: ${b1.title}`,
              date: selectedDate,
              slot: 'Morning',
              hours: 1,
            },
            summary: `Add "${b1.title}" to Today's Morning slot (1h)`,
            status: 'pending',
          },
        ]
      : [];

    return {
      reply: summary,
      actions: proposed,
      uiActions: [
        {
          id: makeActionId('ui'),
          kind: 'startTimer',
          slotId: state.settings.customBlocks?.find((b) => !b.isRecovery)?.id || 'block1',
          label: 'Start Focus Timer',
        },
      ],
      artifact: {
        id: makeActionId('art'),
        title: `Daily Briefing · ${selectedDate}`,
        kind: 'plan',
        markdown: lines.join('\n'),
      },
    };
  }

  // 4. Weak-spot / Audit / Explain Simply
  if (mode === 'simple' || /\b(weak|error|mistake|audit|explain|stuck|simple|pattern|backlog)\b/.test(ql)) {
    const topTarget = priority[0] || needsPractice[0] || pending[0];
    const auditMd = [
      `# ${ws.appName} — Plain-Language Priority Audit`,
      '',
      `**Status snapshot:** ${pending.length} pending items · ${priority.length} priority · ${openErrors.length} open errors · ${unwatched.length} unwatched videos`,
      '',
      topTarget
        ? `## Focus On One Thing First: ${topTarget.title}\n- **Area:** ${topTarget.subject}\n- **Simple 3-step approach:**\n  1. Break it into a 25-minute starter slice.\n  2. Teach the main idea back in 2 plain sentences (no jargon).\n  3. Write down 1 mistake to avoid next time.`
        : '## Clean Slate\nAdd 1–3 chapters or work milestones in your Roadmap to unlock sharper daily audits.',
      '',
      ...(openErrors.length > 0
        ? [
            `## Top Open ${ws.errorLogTitle} Items`,
            ...openErrors
              .slice(0, 5)
              .map((e) => `- **${e.subject} · ${e.chapter}** (${e.mistakeType}): ${e.summary} → *Fix:* ${e.takeaway}`),
          ]
        : ['## Errors\nNo open items to revisit right now.']),
    ].join('\n');

    return {
      reply: topTarget
        ? `**Simple plan:** Don't try to finish all ${pending.length} pending items at once. Start with **${topTarget.subject} — ${topTarget.title}** for 25 focused minutes, explain it in 2 plain sentences, and revisit **${openErrors[0]?.chapter || 'one small gap'}** afterward.`
        : `Your workspace looks clear! Add a roadmap goal or saved note so I can build a focused breakdown.`,
      actions: [],
      artifact: {
        id: makeActionId('art'),
        title: 'Priority & Weak-Spot Audit',
        kind: 'audit',
        markdown: auditMd,
      },
    };
  }

  // 5. Grounded Search Across All YouTube + Notes + Roadmap Sources
  const sources: NotebookSourceItem[] = [];
  videos.forEach((v) => {
    const content = [v.summary, ...(v.keyConcepts || []), v.notebookNotes, v.userNotes]
      .filter(Boolean)
      .join('\n');
    if (content.trim()) {
      sources.push({
        id: v.id,
        title: v.title,
        kind: 'youtube',
        content,
        meta: v.subject,
      });
    }
  });
  localNotes.forEach((n) => {
    if (n.content.trim()) {
      sources.push({ id: n.id, title: n.title, kind: 'note', content: n.content, meta: n.subject });
    }
  });
  if (openErrors.length > 0) {
    sources.push({
      id: 'ws-errors',
      title: ws.errorLogTitle,
      kind: 'workspace',
      content: openErrors
        .map((e) => `${e.subject} ${e.chapter}: ${e.summary}. Takeaway: ${e.takeaway}.`)
        .join('\n'),
    });
  }
  if (pending.length > 0) {
    sources.push({
      id: 'ws-roadmap',
      title: ws.navLabels.syllabus,
      kind: 'workspace',
      content: pending
        .map((c) => `${c.subject} ${c.title} is ${c.status}. ${c.notes || ''}`)
        .join('\n'),
    });
  }

  const grounded = answerQuestionFromSources(q, sources);
  if (grounded.matched) {
    const citeLines = grounded.citations
      .map((c) => `- **[${c.index}] ${c.sourceTitle}:** ${c.excerpt}`)
      .join('\n');
    return {
      reply: grounded.text,
      actions: [],
      artifact: {
        id: makeActionId('art'),
        title: `Source Match: ${q.slice(0, 32)}`,
        kind: 'notes',
        markdown: `# Grounded Search Result\n\n**Query:** ${q}\n\n## Citations\n${citeLines}`,
      },
    };
  }

  return {
    reply: [
      `Try any quick command — I work **100% locally & offline**:`,
      `- *"Plan my day"* or *"Check weak spots"*`,
      `- *"Log 45m ${subjects[0]} notes"* or *"Add task: practice 20 questions tomorrow"*`,
      `- *"Add weekly goal: 25 focused hours"* or *"Schedule test Mock 1 on 2027-01-12"*`,
      `- *"Log mistake: sign flip in integration"* or *"Quiz me on ${subjects[0]}"*`,
      `- *"Start focus timer"*, *"Dark mode"*, *"Discreet mode"*, or *"Open roadmap"*`,
      '',
      `For open-ended chat, enable an on-device or local-server model in **${aiName} → Local AI**.`,
    ].join('\n'),
    actions: [],
  };
}
