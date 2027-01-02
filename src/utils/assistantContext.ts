import type { NavTab } from '../types/study';

/**
 * One coherent Personal Assistant pattern for every screen.
 *
 * Each page offers the same shape — one primary grounded action, at most
 * one secondary action, and the same trust copy — so the assistant feels
 * like one companion woven through the app instead of scattered AI buttons
 * with inconsistent labels. Prompts are built from real local facts passed
 * in by the page; nothing here invents data or claims a capability the app
 * lacks. The visible label is also the label shown in Quick Assistant, so
 * internal instructions never masquerade as the user's own message.
 */

export const ASSISTANT_TRUST_COPY = 'Changes preview first. You confirm.';

/** Manager scope line used where the trust copy would otherwise repeat. */
export const ASSISTANT_SCOPE_COPY = 'Plan · log · review · quiz · rebalance';

export type ProposedActionGroup =
  | 'Today & plan'
  | 'Roadmap & goals'
  | 'Tests & mistakes'
  | 'Recall'
  | 'Habits & recovery'
  | 'App settings';

export const PROPOSED_ACTION_GROUP_ORDER: ProposedActionGroup[] = [
  'Today & plan',
  'Roadmap & goals',
  'Tests & mistakes',
  'Recall',
  'Habits & recovery',
  'App settings',
];

/** Destination grouping so a long proposal list scans by where it lands. */
export function getProposedActionGroup(actionName: string): ProposedActionGroup {
  switch (actionName) {
    case 'addChapterItem':
    case 'updateChapterStatus':
    case 'addGoalItem':
    case 'completeGoal':
      return 'Roadmap & goals';
    case 'addErrorLogEntry':
    case 'addScheduledTest':
      return 'Tests & mistakes';
    case 'addGrillCard':
    case 'generateErrorFlashcards':
      return 'Recall';
    case 'markHabitDone':
    case 'addRechargeDate':
    case 'removeRechargeDate':
    case 'setMvdMode':
    case 'logTechMinutes':
      return 'Habits & recovery';
    case 'navigateToTab':
    case 'setAppTheme':
    case 'setDepthMode':
      return 'App settings';
    default:
      return 'Today & plan';
  }
}

export function groupProposedActions<T extends { name: string }>(
  actions: T[]
): Array<{ group: ProposedActionGroup; actions: T[] }> {
  return PROPOSED_ACTION_GROUP_ORDER.map((group) => ({
    group,
    actions: actions.filter((action) => getProposedActionGroup(action.name) === group),
  })).filter((entry) => entry.actions.length > 0);
}

export const ASSISTANT_PREVIEW_INSTRUCTION =
  'Preview any changes before applying them, and keep my visible targets and accountability intact.';

export interface AssistantAction {
  label: string;
  prompt: string;
}

export interface AssistantPageContext {
  tab: NavTab;
  eyebrow: string;
  title: string;
  description: string;
  primary: AssistantAction;
  secondary?: AssistantAction;
}

export interface AssistantContextFacts {
  subject?: string;
  nextTitle?: string;
  openErrors?: number;
  dueReviews?: number;
  overdueTasks?: number;
  pendingRoadmap?: number;
  needsPractice?: number;
  dueCards?: number;
  upcomingTestTitle?: string;
  upcomingTestDate?: string;
  remainingBlocks?: number;
  /** Customize section id, so the bar matches what the user is looking at. */
  customizeSection?: string;
}

function count(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function formatContextDate(dateKey: string | undefined): string | undefined {
  if (!dateKey) return undefined;
  const parsed = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function customizeContext(
  subject: string,
  section: string | undefined
): Omit<AssistantPageContext, 'tab' | 'eyebrow'> {
  switch (section) {
    case 'privacy':
      return {
        title: 'Check what stays private',
        description:
          'I can explain your current privacy setup in plain language. I will not change any setting for you.',
        primary: {
          label: 'Check my privacy setup',
          prompt:
            'Explain, in plain language, what data stays on this device, what the built-in Personal Assistant can send, how linked AI through MCP stays separate, and which privacy controls I should check. Do not change any settings.',
        },
        secondary: {
          label: 'Make my routine calmer',
          prompt: `Suggest a calm, realistic daily routine and block setup for ${subject} based on my current targets. Explain each change briefly. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
      };
    case 'files':
    case 'data':
      return {
        title: 'Keep your data safe and tidy',
        description:
          'I can help you decide what to back up, archive, or clean up — without touching files or settings until you confirm.',
        primary: {
          label: 'Check my backup setup',
          prompt:
            'Explain what I should back up from Productive Registry, the difference between a protected backup and a plain export, and what I should check before restoring. Do not change or delete anything.',
        },
        secondary: {
          label: 'Simplify my workspace',
          prompt: `Suggest how to simplify my workspace labels and modules without hiding my targets or accountability. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
      };
    case 'themes':
    case 'labels':
      return {
        title: 'Make the workspace easier to read',
        description:
          'I can suggest calmer labels and modules while keeping targets and accountability visible.',
        primary: {
          label: 'Simplify my workspace',
          prompt: `Suggest how to simplify my workspace labels and modules without hiding my targets or accountability. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
        secondary: {
          label: 'Check my privacy setup',
          prompt:
            'Explain, in plain language, what data stays on this device, what the Personal Assistant can send, and which privacy controls I should check. Do not change any settings.',
        },
      };
    case 'profiles':
    case 'plan':
    case 'schedule':
    case 'all':
    default:
      return {
        title: 'Make the app fit your real routine',
        description:
          'I can suggest calmer blocks, targets, and labels based on how you actually work — you confirm every change before it applies.',
        primary: {
          label: 'Make my routine calmer',
          prompt: `Suggest a calm, realistic daily routine and block setup for ${subject} based on my current targets. Explain each change briefly. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
        secondary: {
          label: 'Check my privacy setup',
          prompt:
            'Explain, in plain language, what data stays on this device, what the Personal Assistant can send, and which privacy controls I should check. Do not change any settings.',
        },
      };
  }
}

export function getAssistantPageContext(
  tab: NavTab,
  facts: AssistantContextFacts = {}
): AssistantPageContext {
  const subject = facts.subject?.trim() || 'my current topics';
  const openErrors = count(facts.openErrors);
  const dueReviews = count(facts.dueReviews);
  const overdueTasks = count(facts.overdueTasks);
  const pendingRoadmap = count(facts.pendingRoadmap);
  const needsPractice = count(facts.needsPractice);
  const dueCards = count(facts.dueCards);
  const remainingBlocks = count(facts.remainingBlocks);
  const upcomingTestDate = formatContextDate(facts.upcomingTestDate);

  switch (tab) {
    case 'today':
      return {
        tab,
        eyebrow: 'Personal Assistant · Today',
        title:
          remainingBlocks > 0
            ? `${remainingBlocks} block${remainingBlocks === 1 ? '' : 's'} still open today`
            : 'Today is planned — want a calm check-in?',
        description:
          overdueTasks > 0
            ? `${overdueTasks} overdue task${overdueTasks === 1 ? '' : 's'} also need${overdueTasks === 1 ? 's' : ''} a realistic home. I can sequence what remains without overloading the day.`
            : 'I can sequence what remains, protect your target, and suggest the smallest useful next step.',
        primary: {
          label: 'Plan my day',
          prompt: `Plan my remaining blocks for today around ${facts.nextTitle || 'my next open block'}. Keep the target visible, sequence the work realistically, and give me one first step I can start in two minutes. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
        secondary: {
          label: 'Rebalance missed work',
          prompt: `Help me rebalance missed or overdue work into my off days without overloading any single day. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
      };
    case 'syllabus':
      return {
        tab,
        eyebrow: 'Personal Assistant · Roadmap',
        title:
          pendingRoadmap > 0
            ? `${pendingRoadmap} priority item${pendingRoadmap === 1 ? '' : 's'} waiting`
            : 'Your roadmap is clear — plan the next stage',
        description:
          needsPractice > 0
            ? `${needsPractice} topic${needsPractice === 1 ? '' : 's'} need${needsPractice === 1 ? 's' : ''} practice. I can pick the highest-value next topic and break it into a finishable step.`
            : 'I can pick the highest-value next topic and break it into a finishable step.',
        primary: {
          label: 'Pick my next topic',
          prompt: `Look at my roadmap and pick the single highest-value next topic in ${subject}. Explain why, break it into a first finishable step, and ${ASSISTANT_PREVIEW_INSTRUCTION.charAt(0).toLowerCase()}${ASSISTANT_PREVIEW_INSTRUCTION.slice(1)}`,
        },
        secondary: {
          label: 'Break down my backlog',
          prompt: `Break my roadmap backlog into a realistic sequence for this week, balancing subjects and keeping daily targets achievable. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
      };
    case 'tests':
      return {
        tab,
        eyebrow: 'Personal Assistant · Tests & Errors',
        title:
          dueReviews > 0
            ? `${dueReviews} mistake review${dueReviews === 1 ? '' : 's'} due`
            : openErrors > 0
              ? `${openErrors} open mistake${openErrors === 1 ? '' : 's'} to turn into fixes`
              : 'No open mistakes — prepare for the next check',
        description: facts.upcomingTestTitle
          ? `Next up: ${facts.upcomingTestTitle}${upcomingTestDate ? ` · ${upcomingTestDate}` : ''}. I can review mistakes one at a time or build a focused prep plan.`
          : 'I can review mistakes one at a time, spot repeat patterns, or build a focused prep plan.',
        primary: {
          label: openErrors > 0 ? 'Review mistakes' : 'Plan test prep',
          prompt:
            openErrors > 0
              ? 'Review my open mistakes with me one at a time. Quiz me on the takeaway before revealing it, and keep it encouraging.'
              : `Help me prepare for my next test in ${subject}: what to revise first, what to practise, and how to use my remaining blocks. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
        secondary: {
          label: 'Find mistake patterns',
          prompt:
            'Find patterns in my open mistakes — repeat causes, weak chapters, and the one fix that would help most before my next test.',
        },
      };
    case 'grill':
      return {
        tab,
        eyebrow: 'Personal Assistant · Recall',
        title:
          dueCards > 0
            ? `${dueCards} card${dueCards === 1 ? '' : 's'} due for recall`
            : 'Recall practice, one question at a time',
        description:
          'I can quiz you on weak topics or build new cards from your mistakes — you still do the remembering.',
        primary: {
          label: 'Quiz me',
          prompt: `Quiz me on my weakest areas in ${subject} with active recall, one question at a time. Wait for my answer before revealing the rule.`,
        },
        secondary: {
          label: 'Build cards from mistakes',
          prompt: `Build active-recall cards from my open mistakes. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
      };
    case 'customize':
      return {
        tab,
        eyebrow: 'Personal Assistant · Customize',
        ...customizeContext(subject, facts.customizeSection),
      };
    case 'ai':
      return {
        tab,
        eyebrow: 'Personal Assistant',
        title: 'One assistant for the whole app',
        description:
          'Plan, review, quiz, log, and rebalance from here. Suggested workflows start from your real next step, mistakes, and targets.',
        primary: {
          label: 'Plan my day',
          prompt: `Plan my day around ${facts.nextTitle || 'my next open block'}. Keep it realistic and show the first small step. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
        secondary: {
          label: 'Catch me up',
          prompt:
            'Catch me up: where am I, am I on pace, and what is the single most useful thing to do next?',
        },
      };
    case 'overview':
    default:
      return {
        tab: 'overview',
        eyebrow: 'Personal Assistant · Overview',
        title: facts.nextTitle
          ? `Next: ${facts.nextTitle}`
          : 'What shall we do first?',
        description:
          dueReviews > 0 || overdueTasks > 0
            ? `${dueReviews > 0 ? `${dueReviews} review${dueReviews === 1 ? '' : 's'} due` : ''}${dueReviews > 0 && overdueTasks > 0 ? ' · ' : ''}${overdueTasks > 0 ? `${overdueTasks} overdue task${overdueTasks === 1 ? '' : 's'}` : ''}. I can turn this into one clear plan.`
            : 'I can turn your targets, blocks, and reviews into one clear plan for today.',
        primary: {
          label: 'Plan my day',
          prompt: `Plan my day around ${facts.nextTitle || 'my next open block'}. Keep it realistic, protect my target, and show the first small step. ${ASSISTANT_PREVIEW_INSTRUCTION}`,
        },
        secondary: {
          label: 'Catch me up',
          prompt:
            'Catch me up: where am I, am I on pace, and what is the single most useful thing to do next?',
        },
      };
  }
}
