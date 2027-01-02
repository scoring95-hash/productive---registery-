import { NavTab, StudyOSState } from '../types/study';
import { getDailyPlanCounts } from './planCounts';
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
  | 'all-done'
  | 'plan';

export interface NextBestAction {
  kind: NextActionKind;
  /**
   * Id of the exact entity this action refers to (task/test/chapter/block
   * id, or a stable sentinel for plan/all-done). Titles are not unique —
   * two tasks or topics can share one — so identity and de-duplication
   * must key on this, never on the title.
   */
  entityId: string;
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

interface Candidate {
  action: NextBestAction;
  /**
   * Within-kind tie-breaker (earlier due date / earlier plan or roadmap
   * position first). Scores are capped, so without this the most overdue
   * item could lose to an alphabetical accident.
   */
  tie: string;
}

const padIndex = (index: number) => String(index).padStart(6, '0');

/**
 * Rank everything competing for attention into one calm next step.
 * Deterministic and offline: no AI required, so Today always works
 * even without an API key.
 *
 * Only open, existing work is ever suggested: completed tasks, goals,
 * tests, chapters and resolved errors are excluded, and the fallback in
 * getNextBestAction names the real next unfinished block (or reports
 * all-done) instead of assuming a "Block 1" is waiting.
 */
export function rankNextActions(state: StudyOSState, dateKey: string): NextBestAction[] {
  const today = isDateKey(dateKey) ? dateKey : shiftDateKeyPure(dateKey, 0);
  const candidates: Candidate[] = [];
  const push = (action: NextBestAction, tie = '') => candidates.push({ action, tie });

  // Scheduled tasks: overdue first, then today's unfinished work.
  (state.scheduledTasks ?? []).forEach((task, index) => {
    if (task.done || task.isRest || !isDateKey(task.date)) return;
    const diff = daysBetweenKeys(today, task.date) ?? 0;
    if (diff < 0) {
      push(
        {
          kind: 'overdue-task',
          entityId: task.id,
          title: task.title,
          detail: `${task.slot || 'Scheduled'} · ${Math.abs(diff)}d overdue`,
          reason: 'This was planned earlier and is still open, so clearing it unblocks the rest of your plan.',
          tab: 'today',
          ctaLabel: 'Start focus',
          assistantPrompt: `Help me finish or reschedule this overdue task: "${task.title}" (was due ${task.date}). Suggest the smallest useful next step.`,
          score: 100 + Math.min(10, Math.abs(diff)),
        },
        `${task.date}:${padIndex(index)}`
      );
    } else if (diff === 0) {
      push(
        {
          kind: 'scheduled-task',
          entityId: task.id,
          title: task.title,
          detail: `${task.slot || 'Today'}${task.hours ? ` · ${task.hours}h planned` : ''}`,
          reason: 'This is on today’s plan and not done yet.',
          tab: 'today',
          ctaLabel: 'Start focus',
          assistantPrompt: `Help me start this task from today's plan: "${task.title}". Break it into a first 25-minute step.`,
          score: 85,
        },
        // Plan order, not alphabetical: the first task listed for today
        // is the one the plan intends first.
        padIndex(index)
      );
    }
  });

  // Upcoming tests/checkpoints.
  state.tests.forEach((test, index) => {
    if (test.status !== 'Upcoming' || !isDateKey(test.scheduledDate)) return;
    const diff = daysBetweenKeys(today, test.scheduledDate) ?? 999;
    if (diff < 0 || diff > 7) return;
    push(
      {
        kind: 'test',
        entityId: test.id,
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
      },
      `${test.scheduledDate}:${padIndex(index)}`
    );
  });

  // Spaced reviews that are due, most overdue first.
  const dueErrors = state.errorLog
    .filter((e) => e.status === 'Revisit' && isReviewDue(e, today))
    .sort((a, b) => (a.reviewDueDate ?? '').localeCompare(b.reviewDueDate ?? ''));
  if (dueErrors.length > 0) {
    const first = dueErrors[0];
    const overdueBy = Math.max(0, daysBetweenKeys(first.reviewDueDate ?? today, today) ?? 0);
    push({
      kind: 'error-review',
      entityId: first.id,
      title: `Review: ${first.chapter || first.summary}`,
      detail: `${first.subject} · ${first.mistakeType}${dueErrors.length > 1 ? ` · ${dueErrors.length} reviews due` : ''}`,
      reason: 'A short spaced review now is what turns a past mistake into a lasting fix.',
      tab: 'tests',
      ctaLabel: 'Review now',
      assistantPrompt: `Quiz me on this past mistake so I can fix it for good. Subject: ${first.subject}, topic: ${first.chapter}, mistake: "${first.summary}", takeaway: "${first.takeaway}". Ask one question at a time.`,
      score: 90 + Math.min(6, overdueBy),
    });
  }

  const dueCards = (state.customGrillCards ?? [])
    .filter((c) => isReviewDue(c, today))
    .sort((a, b) => (a.reviewDueDate ?? '').localeCompare(b.reviewDueDate ?? ''));
  if (dueCards.length > 0) {
    const first = dueCards[0];
    push({
      kind: 'card-review',
      entityId: first.id,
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
  (state.goals ?? []).forEach((goal, index) => {
    if (goal.done || !isDateKey(goal.dueDate)) return;
    const diff = daysBetweenKeys(today, goal.dueDate!) ?? 999;
    if (diff > 1) return;
    push(
      {
        kind: 'goal',
        entityId: goal.id,
        title: goal.title,
        detail: `${goal.horizon} goal · ${diff < 0 ? `${Math.abs(diff)}d overdue` : diff === 0 ? 'due today' : 'due tomorrow'}`,
        reason: 'This goal is due now, so one concrete step keeps it alive.',
        tab: 'overview',
        ctaLabel: 'View goal',
        assistantPrompt: `Help me make progress on this goal due ${goal.dueDate}: "${goal.title}". Suggest one concrete step I can do today.`,
        score: diff < 0 ? 88 : diff === 0 ? 83 : 66,
      },
      `${goal.dueDate}:${padIndex(index)}`
    );
  });

  // Roadmap chapters: overdue time-boxes, then priority/high-ROI work.
  // The single best remaining (non-priority) chapter is also a candidate
  // at a low score, so an open topic is named instead of a generic block
  // when nothing more urgent exists. Done chapters are never suggested.
  let remainingChapter: Candidate | null = null;
  state.chapters.forEach((chapter, index) => {
    if (chapter.status === 'Done') return;
    const end = chapterTimeBoxEnd(chapter);
    const endDiff = end ? daysBetweenKeys(today, end) : null;
    if (endDiff !== null && endDiff < 0) {
      push(
        {
          kind: 'chapter',
          entityId: chapter.id,
          title: chapter.title,
          detail: `${chapter.subject} · time-box ended ${Math.abs(endDiff)}d ago`,
          reason: 'This topic ran past its planned window; finishing or re-planning it stops quiet backlog growth.',
          tab: 'syllabus',
          ctaLabel: 'Open roadmap',
          assistantPrompt: `Help me finish or re-plan "${chapter.title}" (${chapter.subject}). It is past its planned time-box. Suggest a realistic catch-up plan.`,
          score: 92 + Math.min(5, Math.abs(endDiff)),
        },
        `${end}:${padIndex(index)}`
      );
      return;
    }
    if (chapter.status === 'Priority Pending') {
      push(
        {
          kind: 'chapter',
          entityId: chapter.id,
          title: chapter.title,
          detail: `${chapter.subject} · priority${chapter.highRoi ? ' · high impact' : ''}`,
          reason: 'This is marked priority on your roadmap, so it moves the needle most.',
          tab: 'syllabus',
          ctaLabel: 'Open roadmap',
          assistantPrompt: `Help me study "${chapter.title}" (${chapter.subject}). Give me a focused session plan with practice and a quick self-check.`,
          score: chapter.highRoi ? 78 : 72,
        },
        padIndex(index)
      );
      return;
    }
    if (chapter.status === 'Needs Practice' && chapter.highRoi) {
      push(
        {
          kind: 'chapter',
          entityId: chapter.id,
          title: chapter.title,
          detail: `${chapter.subject} · needs practice · high impact`,
          reason: 'High-impact topic that needs practice — ideal for one focused block.',
          tab: 'syllabus',
          ctaLabel: 'Open roadmap',
          assistantPrompt: `Give me a practice session for "${chapter.title}" (${chapter.subject}), focused on the parts people usually get wrong.`,
          score: 70,
        },
        padIndex(index)
      );
      return;
    }
    // Needs Practice (not high-ROI) or Backlog: keep only the best one
    // (needs-practice before backlog, high-ROI first, roadmap order
    // within a tier) so alternatives are not flooded with chapters.
    const score =
      chapter.status === 'Needs Practice' ? 54 : chapter.highRoi ? 52 : 50;
    if (!remainingChapter || score > remainingChapter.action.score) {
      remainingChapter = {
        action: {
          kind: 'chapter',
          entityId: chapter.id,
          title: chapter.title,
          detail: `${chapter.subject} · ${chapter.status === 'Needs Practice' ? 'needs practice' : 'backlog'}${chapter.highRoi ? ' · high impact' : ''}`,
          reason: 'Nothing urgent is due, so this open topic is the clearest next step on your roadmap.',
          tab: 'syllabus',
          ctaLabel: 'Open roadmap',
          assistantPrompt: `Help me study "${chapter.title}" (${chapter.subject}). Give me a focused session plan with practice and a quick self-check.`,
          score,
        },
        tie: padIndex(index),
      };
    }
  });
  if (remainingChapter) candidates.push(remainingChapter);

  // Stable sort: score first, then the within-kind tie-breaker. Equal
  // scores across kinds keep the order above (tasks before tests before
  // reviews …), never an alphabetical accident.
  candidates.sort((a, b) => {
    if (b.action.score !== a.action.score) return b.action.score - a.action.score;
    if (a.action.kind === b.action.kind) return a.tie.localeCompare(b.tie);
    return 0;
  });
  // De-duplicate by entity identity, not title: distinct tasks/topics
  // that happen to share a title must both stay selectable.
  const seen = new Set<string>();
  return candidates
    .map((c) => c.action)
    .filter((c) => {
      const key = `${c.kind}:${c.entityId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

interface UpcomingItem {
  date: string;
  label: string;
}

/** Nearest future open item, for an honest all-done detail line. */
function nextUpcoming(state: StudyOSState, today: string): UpcomingItem | null {
  const items: UpcomingItem[] = [];
  for (const task of state.scheduledTasks ?? []) {
    if (!task.done && !task.isRest && isDateKey(task.date) && task.date > today) {
      items.push({ date: task.date, label: `"${task.title}"` });
    }
  }
  for (const test of state.tests) {
    if (test.status === 'Upcoming' && isDateKey(test.scheduledDate) && test.scheduledDate > today) {
      items.push({ date: test.scheduledDate, label: `"${test.title}" (${test.type})` });
    }
  }
  for (const goal of state.goals ?? []) {
    if (!goal.done && isDateKey(goal.dueDate) && goal.dueDate! > today) {
      items.push({ date: goal.dueDate!, label: `goal "${goal.title}"` });
    }
  }
  for (const entry of state.errorLog) {
    if (entry.status === 'Revisit' && isDateKey(entry.reviewDueDate) && entry.reviewDueDate! > today) {
      items.push({ date: entry.reviewDueDate!, label: `review of ${entry.chapter || entry.summary}` });
    }
  }
  for (const card of state.customGrillCards ?? []) {
    if (isDateKey(card.reviewDueDate) && card.reviewDueDate! > today) {
      items.push({ date: card.reviewDueDate!, label: `recall on ${card.chapter || card.subject}` });
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date));
  return items[0] ?? null;
}

export function getNextBestAction(state: StudyOSState, dateKey: string): NextActionSummary {
  const today = isDateKey(dateKey) ? dateKey : shiftDateKeyPure(dateKey, 0);
  const ranked = rankNextActions(state, today);
  // Shared plan-count source, so these numbers cannot contradict the
  // Today's Plan header, Overview, or the Next Best Action card.
  const counts = getDailyPlanCounts(state, today);
  const summary = {
    alternatives: ranked.slice(1, 4),
    dueReviews:
      state.errorLog.filter((e) => e.status === 'Revisit' && isReviewDue(e, today)).length +
      (state.customGrillCards ?? []).filter((c) => isReviewDue(c, today)).length,
    openErrors: state.errorLog.filter((e) => e.status === 'Revisit').length,
    tasksToday: counts.tasksTotal,
    tasksDoneToday: counts.tasksDone,
  };

  if (ranked.length > 0) return { action: ranked[0], ...summary };

  const hasAnyPlan =
    // The built-in starter day is a real plan: Today/Overview already show
    // its focus blocks and target, so never claim no plan exists beside it.
    counts.focusTotal > 0 ||
    counts.targetMin > 0 ||
    state.chapters.length > 0 ||
    (state.scheduledTasks ?? []).length > 0 ||
    (state.goals ?? []).length > 0 ||
    state.tests.length > 0 ||
    state.errorLog.length > 0 ||
    Boolean(state.onboardingTemplateId) ||
    Boolean(state.settings.workspace.profileTag) ||
    (state.settings.customBlocks?.length ?? 0) > 0;
  if (!hasAnyPlan) {
    return {
      action: {
        kind: 'plan',
        entityId: 'template-chooser',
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

  const isRechargeDay = (state.rechargeDates ?? []).includes(today);
  const nextBlock = counts.nextFocusBlock;
  if (nextBlock && !isRechargeDay) {
    // Name the real next unfinished block — Block 1 may already be done,
    // renamed, or not exist in a custom layout at all.
    const shortTitle = nextBlock.title.split('·')[0]?.trim() || nextBlock.title;
    return {
      action: {
        kind: 'focus-block',
        entityId: nextBlock.id,
        title: `Start ${shortTitle}`,
        detail: `${nextBlock.title}${nextBlock.targetHours ? ` · ${nextBlock.targetHours}h planned` : ''}`,
        reason: 'Nothing urgent is due, so your next open block is the clear next step.',
        tab: 'today',
        ctaLabel: `Start ${shortTitle}`,
        assistantPrompt: `Nothing urgent is due. Help me plan ${nextBlock.title}: what should I work on first, and how should I log it when I finish?`,
        score: 10,
      },
      ...summary,
    };
  }

  // All-done: every focus block for this day is complete (or the layout
  // has none), it is a recharge day, and no open task/topic/review is
  // due. Say so plainly and point at planning ahead — never invent a
  // block or re-suggest finished work.
  const upcoming = nextUpcoming(state, today);
  const doneParts: string[] = [];
  // On a recharge day unfinished blocks are intentional, not a score.
  if (!isRechargeDay && counts.focusTotal > 0) {
    doneParts.push(`${counts.focusDone}/${counts.focusTotal} focus blocks done`);
  }
  if (!isRechargeDay && counts.tasksTotal > 0) {
    doneParts.push(`${counts.tasksDone}/${counts.tasksTotal} tasks done`);
  }
  if (upcoming) {
    const diff = daysBetweenKeys(today, upcoming.date) ?? 0;
    doneParts.push(
      `next up ${diff === 1 ? 'tomorrow' : `in ${diff} days`}: ${upcoming.label}`
    );
  }
  return {
    action: {
      kind: 'all-done',
      entityId: 'all-done',
      title: isRechargeDay
        ? 'Recharge day — nothing due'
        : counts.focusTotal > 0 || counts.tasksTotal > 0
          ? 'All done for this day'
          : 'Nothing open right now',
      detail: doneParts.length > 0 ? doneParts.join(' · ') : 'No open tasks, topics, or reviews',
      reason: isRechargeDay
        ? 'This day is set aside to recharge and nothing is due, so rest is the plan — planning ahead is optional.'
        : upcoming
          ? 'Everything planned here is complete. Use the win to plan ahead instead of redoing finished work.'
          : 'Everything planned here is complete, so the next step is choosing what comes next.',
      tab: 'overview',
      ctaLabel: 'Plan what’s next',
      assistantPrompt: isRechargeDay
        ? `Today (${today}) is a recharge day and nothing is due.${upcoming ? ` My next upcoming item is ${upcoming.label} on ${upcoming.date}.` : ''} Help me plan lightly for what comes next without turning rest into work.`
        : upcoming
          ? `I have finished everything planned for ${today}. My next upcoming item is ${upcoming.label} on ${upcoming.date}. Help me plan ahead for it without redoing work I already completed.`
          : `I have finished everything planned for ${today} and nothing else is scheduled. Help me choose and plan the next meaningful step.`,
      score: 10,
    },
    ...summary,
  };
}
