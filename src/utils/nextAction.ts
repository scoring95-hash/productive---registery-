import { NavTab, StudyOSState } from '../types/study';
import { daysBetweenKeys, isDateKey, isReviewDue, shiftDateKeyPure } from './reviewSchedule';

export type NextActionKind =
  | 'overdue-task'
  | 'test'
  | 'error-review'
  | 'card-review'
  | 'scheduled-task'
  | 'goal'
  | 'chapter'
  | 'focus-block'
  | 'plan';

export interface NextBestAction {
  kind: NextActionKind;
  title: string;
  detail: string;
  /** Why this, why now — one calm sentence. */
  reason: string;
  tab: NavTab;
  ctaLabel: string;
  /** Prefilled prompt for the Personal Assistant. */
  assistantPrompt: string;
  score: number;
}

export interface NextActionSummary {
  action: NextBestAction;
  alternatives: NextBestAction[];
  dueReviews: number;
  openErrors: number;
  tasksToday: number;
  tasksDoneToday: number;
}

function chapterTimeBoxEnd(chapter: StudyOSState['chapters'][number]): string | null {
  if (!chapter.timeBox || !isDateKey(chapter.timeBox.startDate)) return null;
  const days = Number.isFinite(chapter.timeBox.daysBudget)
    ? Math.max(0, Math.floor(chapter.timeBox.daysBudget))
    : 0;
  return shiftDateKeyPure(chapter.timeBox.startDate, days);
}

/**
 * Rank everything competing for attention into one calm next step.
 * Deterministic and offline: no AI required, so Today always works
 * even without an API key.
 */
export function rankNextActions(state: StudyOSState, dateKey: string): NextBestAction[] {
  const today = isDateKey(dateKey) ? dateKey : shiftDateKeyPure(dateKey, 0);
  const candidates: NextBestAction[] = [];
  const push = (a: NextBestAction) => candidates.push(a);

  // Scheduled tasks: overdue first, then today's unfinished work.
  for (const task of state.scheduledTasks ?? []) {
    if (task.done || task.isRest || !isDateKey(task.date)) continue;
    const diff = daysBetweenKeys(today, task.date) ?? 0;
    if (diff < 0) {
      push({
        kind: 'overdue-task',
        title: task.title,
        detail: `${task.slot || 'Scheduled'} · ${Math.abs(diff)}d overdue`,
        reason: 'This was planned earlier and is still open, so clearing it unblocks the rest of your plan.',
        tab: 'today',
        ctaLabel: 'Start focus',
        assistantPrompt: `Help me finish or reschedule this overdue task: "${task.title}" (was due ${task.date}). Suggest the smallest useful next step.`,
        score: 100 + Math.min(10, Math.abs(diff)),
      });
    } else if (diff === 0) {
      push({
        kind: 'scheduled-task',
        title: task.title,
        detail: `${task.slot || 'Today'}${task.hours ? ` · ${task.hours}h planned` : ''}`,
        reason: 'This is on today’s plan and not done yet.',
        tab: 'today',
        ctaLabel: 'Start focus',
        assistantPrompt: `Help me start this task from today's plan: "${task.title}". Break it into a first 25-minute step.`,
        score: 85,
      });
    }
  }

  // Upcoming tests/checkpoints.
  for (const test of state.tests) {
    if (test.status !== 'Upcoming' || !isDateKey(test.scheduledDate)) continue;
    const diff = daysBetweenKeys(today, test.scheduledDate) ?? 999;
    if (diff < 0 || diff > 7) continue;
    push({
      kind: 'test',
      title: test.title,
      detail: `${test.type} · ${diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : `in ${diff} days`}${test.scope ? ` · ${test.scope}` : ''}`,
      reason:
        diff <= 1
          ? 'This checkpoint is almost here, so a focused review now has the highest payoff.'
          : 'This checkpoint is coming up this week; preparing a little now beats cramming later.',
      tab: 'tests',
      ctaLabel: 'Prepare',
      assistantPrompt: `Help me prepare for "${test.title}" (${test.type}, ${diff === 0 ? 'today' : `in ${diff} day(s)`}, scope: ${test.scope || 'general'}). Make a short, realistic revision plan.`,
      score: diff === 0 ? 98 : diff === 1 ? 94 : diff <= 3 ? 84 : 68,
    });
  }

  // Spaced reviews that are due.
  const dueErrors = state.errorLog
    .filter((e) => e.status === 'Revisit' && isReviewDue(e, today))
    .sort((a, b) => (a.reviewDueDate ?? '').localeCompare(b.reviewDueDate ?? ''));
  if (dueErrors.length > 0) {
    const first = dueErrors[0];
    const overdueBy = Math.max(0, daysBetweenKeys(first.reviewDueDate ?? today, today) ?? 0);
    push({
      kind: 'error-review',
      title: `Review: ${first.chapter || first.summary}`,
      detail: `${first.subject} · ${first.mistakeType}${dueErrors.length > 1 ? ` · ${dueErrors.length} reviews due` : ''}`,
      reason: 'A short spaced review now is what turns a past mistake into a lasting fix.',
      tab: 'tests',
      ctaLabel: 'Review now',
      assistantPrompt: `Quiz me on this past mistake so I can fix it for good. Subject: ${first.subject}, topic: ${first.chapter}, mistake: "${first.summary}", takeaway: "${first.takeaway}". Ask one question at a time.`,
      score: 90 + Math.min(6, overdueBy),
    });
  }

  const dueCards = (state.customGrillCards ?? []).filter((c) => isReviewDue(c, today));
  if (dueCards.length > 0) {
    const first = dueCards[0];
    push({
      kind: 'card-review',
      title: `Recall: ${first.chapter || first.subject}`,
      detail: `${first.subject} · ${dueCards.length} card${dueCards.length === 1 ? '' : 's'} due`,
      reason: 'These recall cards are due today; a few minutes keeps them in long-term memory.',
      tab: 'grill',
      ctaLabel: 'Start recall',
      assistantPrompt: `Run a quick active-recall session with me on ${first.subject} (${first.chapter}). Start with: "${first.question}"`,
      score: 86,
    });
  }

  // Goals due soon.
  for (const goal of state.goals ?? []) {
    if (goal.done || !isDateKey(goal.dueDate)) continue;
    const diff = daysBetweenKeys(today, goal.dueDate!) ?? 999;
    if (diff > 1) continue;
    push({
      kind: 'goal',
      title: goal.title,
      detail: `${goal.horizon} goal · ${diff < 0 ? `${Math.abs(diff)}d overdue` : diff === 0 ? 'due today' : 'due tomorrow'}`,
      reason: 'This goal is due now, so one concrete step keeps it alive.',
      tab: 'overview',
      ctaLabel: 'View goal',
      assistantPrompt: `Help me make progress on this goal due ${goal.dueDate}: "${goal.title}". Suggest one concrete step I can do today.`,
      score: diff < 0 ? 88 : diff === 0 ? 83 : 66,
    });
  }

  // Roadmap chapters: overdue time-boxes, then priority/high-ROI work.
  for (const chapter of state.chapters) {
    if (chapter.status === 'Done') continue;
    const end = chapterTimeBoxEnd(chapter);
    const endDiff = end ? daysBetweenKeys(today, end) : null;
    if (endDiff !== null && endDiff < 0) {
      push({
        kind: 'chapter',
        title: chapter.title,
        detail: `${chapter.subject} · time-box ended ${Math.abs(endDiff)}d ago`,
        reason: 'This topic ran past its planned window; finishing or re-planning it stops quiet backlog growth.',
        tab: 'syllabus',
        ctaLabel: 'Open roadmap',
        assistantPrompt: `Help me finish or re-plan "${chapter.title}" (${chapter.subject}). It is past its planned time-box. Suggest a realistic catch-up plan.`,
        score: 92 + Math.min(5, Math.abs(endDiff)),
      });
      continue;
    }
    if (chapter.status === 'Priority Pending') {
      push({
        kind: 'chapter',
        title: chapter.title,
        detail: `${chapter.subject} · priority${chapter.highRoi ? ' · high impact' : ''}`,
        reason: 'This is marked priority on your roadmap, so it moves the needle most.',
        tab: 'syllabus',
        ctaLabel: 'Open roadmap',
        assistantPrompt: `Help me study "${chapter.title}" (${chapter.subject}). Give me a focused session plan with practice and a quick self-check.`,
        score: chapter.highRoi ? 78 : 72,
      });
    } else if (chapter.status === 'Needs Practice' && chapter.highRoi) {
      push({
        kind: 'chapter',
        title: chapter.title,
        detail: `${chapter.subject} · needs practice · high impact`,
        reason: 'High-impact topic that needs practice — ideal for one focused block.',
        tab: 'syllabus',
        ctaLabel: 'Open roadmap',
        assistantPrompt: `Give me a practice session for "${chapter.title}" (${chapter.subject}), focused on the parts people usually get wrong.`,
        score: 70,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  // De-duplicate near-identical entries (same kind + title).
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const key = `${c.kind}:${c.title.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getNextBestAction(state: StudyOSState, dateKey: string): NextActionSummary {
  const ranked = rankNextActions(state, dateKey);
  const tasksToday = (state.scheduledTasks ?? []).filter((t) => t.date === dateKey);
  const summary = {
    alternatives: ranked.slice(1, 4),
    dueReviews:
      state.errorLog.filter((e) => e.status === 'Revisit' && isReviewDue(e, dateKey)).length +
      (state.customGrillCards ?? []).filter((c) => isReviewDue(c, dateKey)).length,
    openErrors: state.errorLog.filter((e) => e.status === 'Revisit').length,
    tasksToday: tasksToday.filter((t) => !t.isRest).length,
    tasksDoneToday: tasksToday.filter((t) => t.done && !t.isRest).length,
  };

  if (ranked.length > 0) return { action: ranked[0], ...summary };

  const hasAnyPlan =
    state.chapters.length > 0 ||
    (state.scheduledTasks ?? []).length > 0 ||
    (state.goals ?? []).length > 0 ||
    state.tests.length > 0 ||
    state.errorLog.length > 0 ||
    Boolean(state.onboardingTemplateId) ||
    Boolean(state.settings.workspace.profileTag) ||
    (state.settings.customBlocks?.length ?? 0) > 0;
  return {
    action: hasAnyPlan
      ? {
          kind: 'focus-block',
          title: 'Start Block 1',
          detail: 'Your planned block is waiting',
          reason: 'You are clear of overdue work and due reviews, so your planned first block is the clear next step.',
          tab: 'today',
          ctaLabel: 'Start Block 1',
          assistantPrompt:
            'Nothing urgent is due. Help me plan my Block 1: what should I work on first, and how should I log it when I finish?',
          score: 10,
        }
      : {
          kind: 'plan',
          title: 'Set up your first plan',
          detail: 'Pick a template or add your first task',
          reason: 'A simple starting template gives you a clear day without configuring everything yourself.',
          tab: 'overview',
          ctaLabel: 'Choose a template',
          assistantPrompt:
            'Help me set up a simple, realistic plan. Ask me what I am working toward, then propose a first week I can actually follow.',
          score: 10,
        },
    ...summary,
  };
}
