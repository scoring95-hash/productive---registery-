import { AiProposedAction, StudyOSState } from '../types/study';
import { AssistantMode } from './aiChatStorage';
import {
  answerQuestionFromSources,
  LocalCustomNote,
  NotebookSourceItem,
} from './notebookEngine';

export interface LocalArtifact {
  id: string;
  title: string;
  kind: 'plan' | 'quiz' | 'audit' | 'notes';
  markdown: string;
}

export interface LocalCoachResponse {
  reply: string;
  actions: AiProposedAction[];
  artifact?: LocalArtifact;
}

function makeActionId(prefix: string): string {
  return `lc-${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
}

/**
 * Deterministic, zero-API-key local assistant ("Local Coach").
 * Generates structured Markdown artifacts and real confirmable workspace actions
 * directly from local state without making network calls or pretending to be an LLM.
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

  // 1. Parse explicit workspace logging intents (e.g. "log 60m physics session", "add task ...", "enable mvd")
  const logMatch = ql.match(/\blog\s+(?:a\s+|my\s+)?(\d{1,3})\s*(?:m|min|mins|minutes?)\b/);
  if (logMatch) {
    const mins = Math.max(5, Math.min(480, Number(logMatch[1])));
    const detectedSub =
      subjects.find((s) => ql.includes(s.toLowerCase())) || subjects[0];
    const notesRevised = /\bnotes?\b/.test(ql);
    const dppSolved = /\b(dpp|practice|questions?|quiz|exercise)\b/.test(ql);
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
      summary: `Log ${mins}m ${detectedSub} session (${notesRevised ? 'notes revised' : 'focus block'})`,
      status: 'pending',
    };
    return {
      reply: `I prepared a **${mins}-minute ${detectedSub}** session card using **Local Coach (Zero API Key)**. Click **Confirm** below to log it on **${selectedDate}**.`,
      actions: [action],
    };
  }

  if (/\b(enable|turn on|activate)\s+mvd\b/.test(ql) || /\bminimum viable day\b/.test(ql)) {
    return {
      reply: 'Prepared a **Minimum Viable Day (MVD)** toggle so you can protect consistency on a busy or low-energy day.',
      actions: [
        {
          id: makeActionId('mvd'),
          name: 'setMvdMode',
          args: { enabled: true },
          summary: 'Enable Minimum Viable Day (MVD) mode',
          status: 'pending',
        },
      ],
    };
  }

  if (/\b(add|create)\s+(?:a\s+)?(?:chapter|task|topic|item)\b[:\s]+(.+)/i.test(q)) {
    const titleMatch = q.match(/\b(?:add|create)\s+(?:a\s+)?(?:chapter|task|topic|item)\b[:\s]+(.+)/i);
    const title = (titleMatch?.[1] || '').trim().slice(0, 80);
    if (title) {
      const detectedSub =
        subjects.find((s) => ql.includes(s.toLowerCase())) || subjects[0];
      return {
        reply: `Ready to add **"${title}"** to your **${detectedSub}** roadmap. Review and click **Confirm**.`,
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
  }

  // 2. Active-recall Quiz Mode
  if (mode === 'quiz' || /\b(quiz|test me|flashcard|active recall|grill)\b/.test(ql)) {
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
      reply: `Built a **${generatedCards.length}-question recall set** directly from your open errors and pending roadmap (**Local Coach · Zero API Key**). Open the **Artifact** panel to read full prompts & answers, or save them straight into **${ws.navLabels.grill}**.`,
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
    /\b(plan|briefing|schedule|today|block|priorit|routine|focus|what should i do)\b/.test(ql)
  ) {
    const b1 = priority[0] || needsPractice[0] || pending[0];
    const b2 = priority[1] || needsPractice[0] || pending[1];
    const b3Err = openErrors[0];
    const b3Vid = unwatched[0];
    const nextTest = upcomingTests[0];
    const loggedMins = activeLog.pwLectures.reduce((acc, l) => acc + l.durationMin, 0);

    const lines = [
      `# ${ws.appName} — Daily Focus Blueprint`,
      `Date: **${selectedDate}** · Logged today: **${loggedMins} min** · MVD: **${activeLog.mvdActive ? 'Active' : 'Off'}**`,
      '',
      '## Block 1 · Deep Priority Work',
      b1
        ? `- Focus on **${b1.subject} — ${b1.title}** (${b1.status}${b1.highRoi ? ' · High ROI' : ''}).\n- Target: Complete 1 core concept pass + 1 active practice round.`
        : `- No pending roadmap items yet. Add your top priority goal in **${ws.navLabels.syllabus}**.`,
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
        ? `- Watch unwatched YouTube source: **${b3Vid.title}** (${b3Vid.subject}) and add \`[timestamp]\` notes.`
        : videos.length > 0
          ? `- All ${videos.length} saved YouTube videos marked watched! Export your pack to NotebookLM or OpenJarvis.`
          : '- Save 1 high-signal lecture in the **YouTube** tab to pair with NotebookLM notes.',
      '',
      '## Next Checkpoint & Quick Win',
      nextTest
        ? `- Upcoming: **${nextTest.title}** on **${nextTest.scheduledDate}** (${nextTest.scope || 'Full scope'}).`
        : `- No upcoming ${ws.milestoneLabel.toLowerCase()} scheduled — stay steady with daily blocks.`,
      `- **5-Min Quick Win:** Open **NotebookLM → Audio Overview** and listen to a 2-host recap of your checked sources.`,
    ];

    const summary = [
      `Here is your grounded **3-Block Daily Briefing** for **${selectedDate}** (generated offline by **Local Coach · Zero API Key**):`,
      '',
      `1. **Block 1:** ${b1 ? `${b1.subject} — ${b1.title}` : 'Pick 1 primary goal'}`,
      `2. **Block 2:** ${b2 && b2.id !== b1?.id ? `${b2.subject} — ${b2.title}` : 'Active recall / practice sprint'}`,
      `3. **Block 3:** ${b3Err ? `Fix error in ${b3Err.chapter}` : b3Vid ? `Watch "${b3Vid.title}"` : 'Review notes & protect sleep'}`,
      '',
      `Open the **Artifact** preview to copy or download this plan as Markdown.`,
    ].join('\n');

    return {
      reply: summary,
      actions: [],
      artifact: {
        id: makeActionId('art'),
        title: `Daily Briefing · ${selectedDate}`,
        kind: 'plan',
        markdown: lines.join('\n'),
      },
    };
  }

  // 4. Weak-spot / Audit / Explain Simply
  if (mode === 'simple' || /\b(weak|error|mistake|audit|explain|stuck|simple)\b/.test(ql)) {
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
        ? `**Simple version:** Don't try to finish all ${pending.length} pending items today. Start with **${topTarget.subject} — ${topTarget.title}** for 25 focused minutes, summarize it in 2 plain sentences, and fix **${openErrors[0]?.chapter || 'one small gap'}** afterward.\n\n*(Generated offline by Local Coach — switch to **On-Device AI** or **Local Server** for open-ended reasoning.)*`
        : `Your workspace looks clear! Add a roadmap goal or YouTube video notes so I can build a focused breakdown. *(Local Coach · Zero API Key)*`,
      actions: [],
      artifact: {
        id: makeActionId('art'),
        title: 'Priority & Weak-Spot Audit',
        kind: 'audit',
        markdown: auditMd,
      },
    };
  }

  // 5. Grounded Search Across All YouTube + NotebookLM + Roadmap Sources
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
      reply: `${grounded.text}\n\n*(Grounded offline match via **Local Coach · Zero API Key**. Connect **OpenJarvis** for full free local LLM chat.)*`,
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
      `I am running in **Local Coach (Zero API Key)** mode, which works 100% offline for:`,
      `- **Daily plans:** *"Plan a calm 3-block day from my backlog"*`,
      `- **Quick logging:** *"Log 60m ${subjects[0]} session with notes"*`,
      `- **Roadmap items:** *"Add task: Revise optics formulas"*`,
      `- **Recall quizzes:** *"Quiz me on weak ${subjects[0]} topics"*`,
      `- **Grounded search:** Ask keywords from your **YouTube notes**, **NotebookLM notes**, or **${ws.errorLogTitle}**`,
      '',
      `For open-ended Claude-style conversations free of cost, connect **OpenJarvis** in the **OpenJarvis** tab (uses local Ollama models on your own PC).`,
    ].join('\n'),
    actions: [],
  };
}
