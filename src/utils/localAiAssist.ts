import { CustomGrillCard, StudyOSState } from '../types/study';
import { GEMINI_HELIUM_LABEL, sendGeminiHeliumChat } from './geminiHelium';
import { loadLocalCustomNotes } from './notebookEngine';
import { loadOpenJarvisConfig, sendOpenJarvisChat } from './openJarvis';
import { getPrivacyPrefs } from './privacyCrypto';
import { getBlockLog, getExecutionBlocks } from './storage';
import { getWebEdgeSnapshot, streamWebEdgeChat } from './webEdgeAI';

export interface LocalAiTextResult {
  text: string;
  engineLabel: string;
}

export interface TodayFocusSuggestion {
  headline: string;
  bullets: string[];
  suggestedTask?: {
    slot: string;
    title: string;
    hours: number;
  };
  engineLabel: string;
}

export interface RoadmapFocusSuggestion {
  headline: string;
  bullets: string[];
  topSubject?: string;
  engineLabel: string;
}

export interface ErrorPatternInsight {
  headline: string;
  bullets: string[];
  cards: Array<Omit<CustomGrillCard, 'id'>>;
  engineLabel: string;
}

export interface GeneratedCardsResult {
  cards: Array<Omit<CustomGrillCard, 'id'>>;
  summary: string;
  engineLabel: string;
}

function tryExtractJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first === -1 || last <= first) return null;
  try {
    const parsed = JSON.parse(candidate.slice(first, last + 1));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function runActiveLocalModel(
  systemPrompt: string,
  userPrompt: string,
  options?: { cloudAllowed?: boolean }
): Promise<LocalAiTextResult | null> {
  const cfg = loadOpenJarvisConfig();
  const privacy = getPrivacyPrefs();
  // Private mode / Strict Offline Shield block cloud and LAN routes;
  // the on-device model may still run (nothing leaves the device).
  const networkBlocked = privacy.strictOffline || privacy.mode === 'private';

  if (cfg.provider === 'gemini') {
    if (networkBlocked || options?.cloudAllowed === false) return null;
    try {
      const res = await sendGeminiHeliumChat({
        message: [
          'Follow these formatting rules strictly and do NOT call any workspace tools:',
          systemPrompt,
          '',
          'Input data:',
          userPrompt,
        ].join('\n'),
        history: [],
        workspaceContext: { mode: 'structured_assist' },
        assistantMode: 'general',
        dryRun: true,
      });
      return {
        text: res.reply,
        engineLabel: `${GEMINI_HELIUM_LABEL} · System AI`,
      };
    } catch {
      return null;
    }
  }

  if (cfg.provider === 'browser-edge') {
    const snap = getWebEdgeSnapshot();
    if (snap.status === 'ready') {
      try {
        const res = await streamWebEdgeChat({
          systemPrompt,
          history: [],
          prompt: userPrompt,
        });
        return {
          text: res.reply,
          engineLabel: `${res.modelUsed} · On-device`,
        };
      } catch {
        return null;
      }
    }
    return null;
  }

  if (cfg.provider === 'openjarvis') {
    if (networkBlocked) return null;
    try {
      const res = await sendOpenJarvisChat({
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      });
      return {
        text: res.reply,
        engineLabel: `${res.modelUsed} · Local Server`,
      };
    } catch {
      return null;
    }
  }

  return null;
}

export async function suggestTodayFocus(
  state: StudyOSState,
  selectedDate: string
): Promise<TodayFocusSuggestion> {
  const blocks = getExecutionBlocks(state.settings).filter((b) => !b.isRecovery);
  const dayLog = state.dailyLogs[selectedDate];
  const incompleteBlocks = blocks.filter((b) => !dayLog || !getBlockLog(dayLog, b.id).completed);
  const dayTasks = (state.scheduledTasks ?? []).filter((t) => t.date === selectedDate && !t.done && !t.isRest);
  const pendingTopics = state.chapters
    .filter((c) => c.status !== 'Done')
    .sort((a, b) => {
      const rank = (s: string) => (s === 'Priority Pending' ? 0 : s === 'Needs Practice' ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      if (rDiff !== 0) return rDiff;
      return Number(Boolean(b.highRoi)) - Number(Boolean(a.highRoi));
    });
  const openErrors = state.errorLog.filter((e) => e.status === 'Revisit');
  const pendingDailyGoals = (state.goals ?? []).filter((g) => g.horizon === 'daily' && !g.done);

  const fallbackBullets: string[] = [];
  if (incompleteBlocks.length > 0) {
    const next = incompleteBlocks[0];
    const logged = dayLog ? getBlockLog(dayLog, next.id).minutesLogged : 0;
    const rem = Math.max(0, Math.round(next.targetHours * 60 - logged));
    fallbackBullets.push(`Start with "${next.title}" (${rem > 0 ? `${rem}m left` : 'ready to wrap up'}).`);
  }
  if (dayTasks.length > 0) {
    fallbackBullets.push(`Clear your next dated task: "${dayTasks[0].title}" (${dayTasks[0].slot}).`);
  } else if (pendingTopics.length > 0) {
    fallbackBullets.push(`Move "${pendingTopics[0].title}" (${pendingTopics[0].subject}) one step closer to done.`);
  }
  if (pendingDailyGoals.length > 0) {
    fallbackBullets.push(`Finish daily goal: "${pendingDailyGoals[0].title}".`);
  } else if (openErrors.length > 0) {
    fallbackBullets.push(`Spend 10 minutes reviewing ${openErrors.length} open item${openErrors.length === 1 ? '' : 's'} in ${state.settings.workspace.errorLogTitle}.`);
  }
  if (fallbackBullets.length === 0) {
    fallbackBullets.push('Add 1–2 small priorities for today and start a single focused block.');
  }

  const suggestedTask =
    pendingTopics.length > 0 && !dayTasks.some((t) => t.title.includes(pendingTopics[0].title))
      ? {
          slot: 'Morning',
          title: `Focus: ${pendingTopics[0].title}`,
          hours: 1,
        }
      : undefined;

  const fallback: TodayFocusSuggestion = {
    headline:
      incompleteBlocks.length === 0 && blocks.length > 0
        ? 'Your main blocks are done — great work keeping momentum.'
        : pendingTopics.length > 0
          ? `Best next step: focus on ${pendingTopics[0].title}.`
          : 'Keep today simple with one clear block at a time.',
    bullets: fallbackBullets.slice(0, 3),
    suggestedTask,
    engineLabel: 'Local Coach · On-device',
  };

  const flags = getPrivacyPrefs().aiContextFlags;
  const modelOut = await runActiveLocalModel(
    'Respond ONLY with valid JSON: {"headline":"short calm sentence","bullets":["2-3 short concrete actions"]}. Do not include markdown fences.',
    JSON.stringify({
      date: selectedDate,
      incompleteBlocks: incompleteBlocks.slice(0, 3).map((b) => b.title),
      openTasks: dayTasks.slice(0, 3).map((t) => t.title),
      // Roadmap titles / mistake counts only when those categories are on.
      topPendingTopics: flags.roadmap
        ? pendingTopics.slice(0, 3).map((c) => `${c.title} (${c.subject})`)
        : [],
      openReviewItems: flags.errors ? openErrors.length : 0,
    })
  );

  if (!modelOut) return fallback;
  const parsed = tryExtractJson(modelOut.text);
  if (!parsed) {
    return {
      ...fallback,
      headline: modelOut.text.slice(0, 180).trim() || fallback.headline,
      engineLabel: modelOut.engineLabel,
    };
  }
  const bullets = Array.isArray(parsed.bullets)
    ? parsed.bullets.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3)
    : fallback.bullets;
  return {
    headline: typeof parsed.headline === 'string' && parsed.headline.trim() ? parsed.headline.trim() : fallback.headline,
    bullets: bullets.length > 0 ? bullets : fallback.bullets,
    suggestedTask,
    engineLabel: modelOut.engineLabel,
  };
}

export async function suggestRoadmapNext(state: StudyOSState): Promise<RoadmapFocusSuggestion> {
  const pending = state.chapters
    .filter((c) => c.status !== 'Done')
    .sort((a, b) => {
      const rank = (s: string) => (s === 'Priority Pending' ? 0 : s === 'Needs Practice' ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      if (rDiff !== 0) return rDiff;
      const hDiff = Number(Boolean(b.highRoi)) - Number(Boolean(a.highRoi));
      if (hDiff !== 0) return hDiff;
      return Number(Boolean(b.isBridge)) - Number(Boolean(a.isBridge));
    });

  if (pending.length === 0) {
    return {
      headline: state.chapters.length === 0
        ? 'Your roadmap is clean and ready for your first topic.'
        : 'Everything on your roadmap is marked done!',
      bullets: state.chapters.length === 0
        ? ['Add a topic below or click Import with AI to load your plan in seconds.']
        : ['Review your mistake log or run a quick recall round to lock everything in.'],
      engineLabel: 'Local Coach · On-device',
    };
  }

  const top3 = pending.slice(0, 3);
  const bullets = top3.map((c) => {
    const tag = c.highRoi ? ' · high impact' : c.isBridge ? ' · foundation' : '';
    const statusLabel = state.settings.workspace.statusLabels[c.status] || c.status;
    return `${c.title} (${c.subject}) — ${statusLabel}${tag}`;
  });

  const fallback: RoadmapFocusSuggestion = {
    headline: `Start with ${top3[0].title} (${top3[0].subject}).`,
    bullets,
    topSubject: top3[0].subject,
    engineLabel: 'Local Coach · On-device',
  };

  // Roadmap titles go to an engine only when that category is enabled;
  // otherwise the deterministic local pick above stands.
  if (!getPrivacyPrefs().aiContextFlags.roadmap) return fallback;
  const modelOut = await runActiveLocalModel(
    'Respond ONLY with valid JSON: {"headline":"1 short recommendation","bullets":["up to 3 concise picks with reason"]}. No markdown.',
    JSON.stringify({
      pendingCount: pending.length,
      topCandidates: pending.slice(0, 6).map((c) => ({
        title: c.title,
        subject: c.subject,
        status: c.status,
        highImpact: c.highRoi,
        foundation: c.isBridge,
      })),
    })
  );

  if (!modelOut) return fallback;
  const parsed = tryExtractJson(modelOut.text);
  if (!parsed) {
    return { ...fallback, headline: modelOut.text.slice(0, 180).trim() || fallback.headline, engineLabel: modelOut.engineLabel };
  }
  const parsedBullets = Array.isArray(parsed.bullets)
    ? parsed.bullets.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3)
    : bullets;
  return {
    headline: typeof parsed.headline === 'string' && parsed.headline.trim() ? parsed.headline.trim() : fallback.headline,
    bullets: parsedBullets.length > 0 ? parsedBullets : bullets,
    topSubject: top3[0].subject,
    engineLabel: modelOut.engineLabel,
  };
}

export async function analyzeErrorPatterns(state: StudyOSState): Promise<ErrorPatternInsight> {
  const open = state.errorLog.filter((e) => e.status === 'Revisit');
  const all = state.errorLog;
  const ws = state.settings.workspace;

  if (all.length === 0) {
    return {
      headline: `No entries in ${ws.errorLogTitle} yet.`,
      bullets: ['Log a quick mistake or lesson learned after any practice test to uncover repeat patterns automatically.'],
      cards: [],
      engineLabel: 'Local Coach · On-device',
    };
  }

  const bySubject = new Map<string, number>();
  const byType = new Map<string, number>();
  for (const e of open.length > 0 ? open : all) {
    bySubject.set(e.subject, (bySubject.get(e.subject) ?? 0) + 1);
    byType.set(e.mistakeType, (byType.get(e.mistakeType) ?? 0) + 1);
  }
  const topSubject = Array.from(bySubject.entries()).sort((a, b) => b[1] - a[1])[0];
  const topType = Array.from(byType.entries()).sort((a, b) => b[1] - a[1])[0];

  const bullets: string[] = [];
  if (topSubject) {
    bullets.push(`Most frequent area: ${topSubject[0]} (${topSubject[1]} ${open.length > 0 ? 'open' : 'logged'} item${topSubject[1] === 1 ? '' : 's'}).`);
  }
  if (topType) {
    bullets.push(`Most common pattern: ${topType[0]} (${topType[1]} occurrence${topType[1] === 1 ? '' : 's'}).`);
  }
  const sample = (open.length > 0 ? open : all).slice(0, 3);
  if (sample[0]?.takeaway) {
    bullets.push(`Key reminder: "${sample[0].takeaway}".`);
  }

  const cards: Array<Omit<CustomGrillCard, 'id'>> = sample.map((e) => ({
    subject: e.subject,
    chapter: e.chapter,
    level: ws.grillLevels[0] || 'Core',
    question: `How do you avoid "${e.summary}" in ${e.chapter}?`,
    answer: e.takeaway || `Watch for ${e.mistakeType.toLowerCase()} mistakes on ${e.chapter}.`,
  }));

  const fallback: ErrorPatternInsight = {
    headline: open.length > 0
      ? `${open.length} open item${open.length === 1 ? '' : 's'} — ${topSubject ? `focus on ${topSubject[0]} first.` : 'a quick review will close the gap.'}`
      : 'Everything logged is reviewed — nice consistency.',
    bullets,
    cards,
    engineLabel: 'Local Coach · On-device',
  };

  // Mistake summaries go to cloud (or any engine) only when the errors
  // context category is enabled; otherwise stay deterministic/local.
  const flags = getPrivacyPrefs().aiContextFlags;
  const modelOut = flags.errors
    ? await runActiveLocalModel(
        'Respond ONLY with valid JSON: {"headline":"1 short insight","bullets":["up to 3 short pattern bullets & fixes"]}. No markdown.',
        JSON.stringify({
          openCount: open.length,
          entries: (open.length > 0 ? open : all).slice(0, 8).map((e) => ({
            subject: e.subject,
            chapter: e.chapter,
            type: e.mistakeType,
            summary: e.summary,
            takeaway: e.takeaway,
          })),
        }),
        { cloudAllowed: flags.errors }
      )
    : null;

  if (!modelOut) return fallback;
  const parsed = tryExtractJson(modelOut.text);
  if (!parsed) {
    return { ...fallback, headline: modelOut.text.slice(0, 180).trim() || fallback.headline, engineLabel: modelOut.engineLabel };
  }
  const parsedBullets = Array.isArray(parsed.bullets)
    ? parsed.bullets.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3)
    : bullets;
  return {
    headline: typeof parsed.headline === 'string' && parsed.headline.trim() ? parsed.headline.trim() : fallback.headline,
    bullets: parsedBullets.length > 0 ? parsedBullets : bullets,
    cards,
    engineLabel: modelOut.engineLabel,
  };
}

export async function generateCardsWithLocalAi(
  state: StudyOSState,
  topicHint?: string
): Promise<GeneratedCardsResult> {
  const ws = state.settings.workspace;
  const level = ws.grillLevels[0] || 'Core';
  const defaultSubject = ws.subjects[0] || 'General';
  const hintLower = (topicHint || '').trim().toLowerCase();

  const cards: Array<Omit<CustomGrillCard, 'id'>> = [];

  // Pull from open error log entries first
  const matchingErrors = state.errorLog
    .filter((e) => !hintLower || `${e.subject} ${e.chapter} ${e.summary}`.toLowerCase().includes(hintLower))
    .slice(0, 3);
  for (const e of matchingErrors) {
    cards.push({
      subject: e.subject,
      chapter: e.chapter,
      level,
      question: `In ${e.chapter}, what mistake should you watch out for? (${e.mistakeType})`,
      answer: `${e.summary}${e.takeaway ? ` — Fix: ${e.takeaway}` : ''}`,
    });
  }

  // Pull from pending roadmap topics with notes or high priority
  const matchingChapters = state.chapters
    .filter((c) => c.status !== 'Done' && (!hintLower || `${c.subject} ${c.title} ${c.notes || ''}`.toLowerCase().includes(hintLower)))
    .slice(0, 3);
  for (const c of matchingChapters) {
    cards.push({
      subject: c.subject,
      chapter: c.title,
      level,
      question: `Explain the core idea of ${c.title} in 2 sentences and list one common trap.`,
      answer: c.notes?.trim() || `Review key definitions, worked examples, and one practice problem for ${c.title}.`,
    });
  }

  // Pull from saved local notes
  const localNotes = loadLocalCustomNotes();
  const matchingNotes = localNotes
    .filter((n) => !hintLower || `${n.subject} ${n.title} ${n.content}`.toLowerCase().includes(hintLower))
    .slice(0, 2);
  for (const n of matchingNotes) {
    const firstSentence = n.content.split(/(?<=[.!?])\s+/)[0]?.trim() || n.content.slice(0, 140);
    cards.push({
      subject: n.subject || defaultSubject,
      chapter: n.title,
      level,
      question: `What is the main takeaway from "${n.title}"?`,
      answer: firstSentence.slice(0, 220),
    });
  }

  // Ask active local LLM if connected for richer cards. Roadmap titles
  // and mistake summaries are included only when those categories are on;
  // the deterministic cards above are built locally either way.
  const flags = getPrivacyPrefs().aiContextFlags;
  const modelOut = await runActiveLocalModel(
    'Generate 3 concise active-recall flashcards as ONLY valid JSON: {"cards":[{"subject":"short","chapter":"short","question":"clear prompt","answer":"concise answer"}]}. No markdown.',
    JSON.stringify({
      topic: topicHint || 'priority weak areas',
      subjects: ws.subjects.slice(0, 4),
      pendingTopics: flags.roadmap
        ? state.chapters.filter((c) => c.status !== 'Done').slice(0, 5).map((c) => c.title)
        : [],
      mistakes: flags.errors
        ? state.errorLog
            .filter((e) => e.status === 'Revisit')
            .slice(0, 4)
            .map((e) => `${e.chapter}: ${e.takeaway || e.summary}`)
        : [],
    })
  );

  if (modelOut) {
    const parsed = tryExtractJson(modelOut.text);
    const rawCards = parsed && Array.isArray(parsed.cards) ? parsed.cards : [];
    const llmCards = rawCards
      .map((item) => {
        const obj = item as Record<string, unknown>;
        const q = String(obj.question || '').trim();
        const a = String(obj.answer || '').trim();
        if (!q || !a) return null;
        return {
          subject: String(obj.subject || defaultSubject).trim(),
          chapter: String(obj.chapter || topicHint || 'Recall').trim(),
          level,
          question: q,
          answer: a,
        };
      })
      .filter((x): x is Omit<CustomGrillCard, 'id'> => Boolean(x))
      .slice(0, 5);

    if (llmCards.length > 0) {
      return {
        cards: llmCards,
        summary: `Created ${llmCards.length} flashcard${llmCards.length === 1 ? '' : 's'} with ${modelOut.engineLabel}.`,
        engineLabel: modelOut.engineLabel,
      };
    }
  }

  const trimmed = cards.slice(0, 5);
  return {
    cards: trimmed,
    summary:
      trimmed.length > 0
        ? `Built ${trimmed.length} card${trimmed.length === 1 ? '' : 's'} from your workspace locally.`
        : 'Add a topic to your roadmap, an entry to your review log, or a note first so Local Coach has material to turn into cards.',
    engineLabel: 'Local Coach · On-device',
  };
}
