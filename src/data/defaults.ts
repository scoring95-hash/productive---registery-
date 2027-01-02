import { StudyOSState } from '../types/study';

export const STATE_VERSION = 3;
export const STORAGE_KEY = 'productive_registry_state_v2';
export const LEGACY_STORAGE_KEY = 'productive_registry_state_v1';
export const OLD_LEGACY_STORAGE_KEY = 'sthira_desk_state_v1';
export const TIMER_STORAGE_KEY = 'productive_registry_timer_v2';

function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysFromToday(offset: number): string {
  const dt = new Date();
  dt.setHours(12, 0, 0, 0);
  dt.setDate(dt.getDate() + offset);
  return formatLocalDate(dt);
}

export function createDefaultState(): StudyOSState {
  const today = formatLocalDate(new Date());

  return {
    version: STATE_VERSION,
    settings: {
      studentName: 'Independent Learner',
      theme: 'calm',
      designPreset: 'simple-mono-v7',
      sleepHours: 8,
      gymWindow: 'evening',
      gymTimeLabel: '4:30–6:00 PM',
      gymHours: 1.5,
      techWeekdayCapMin: 60,
      techSundayCapMin: 120,
      block1Hours: 2.5,
      block2Hours: 2.5,
      block3Hours: 1.5,
      pwLectureCap: 2,
      main12SplitPct: 75,
      weeklyLangPeTargetHrs: 2,
      defaultTimeBoxDays: 6,
      testLockIntervalDays: 14,
      maxPostponeDays: 7,
      mvdFloorHours: 2,
      streakMinStudyMin: 90,
      mvdTasks: [
        { id: 'mvd-1', label: 'Complete one focused core session', minutes: 60 },
        { id: 'mvd-2', label: 'Review notes or key takeaways', minutes: 30 },
        { id: 'mvd-3', label: 'Revisit 1–2 open items in your review log', minutes: 30 },
      ],
      examDates: {
        halfYearly: addDaysFromToday(30),
        jeeMain: '2027-01-20',
        cbseBoards: '2027-02-16',
      },
      examRevision: {
        enabled: true,
        exams: [
          { id: 'jeeMain', name: 'JEE Main', date: '2027-01-20' },
          { id: 'cbseBoards', name: 'CBSE Boards', date: '2027-02-16' },
        ],
        dailyRevisionMinutes: 90,
        dailyChapterTarget: 2,
        errorReviewEnabled: true,
        dailyErrorReviewCount: 5,
        errorReviewDueOnly: true,
      },
      phaseCards: [
        {
          phase: 1,
          eyebrow: 'Stage 1',
          title: 'Foundation',
          description:
            'Clear essential prerequisites and establish a repeatable daily focus rhythm.',
          accent: 'primary',
        },
        {
          phase: 2,
          eyebrow: 'Stage 2',
          title: 'Main Build',
          description:
            'Consistent deep-work blocks balanced with practice, review, and protected rest.',
          accent: 'primary',
        },
        {
          phase: 3,
          eyebrow: 'Stage 3',
          title: 'Review & Mastery',
          description:
            'Synthesize key lessons, run timed checkpoints, and close remaining gaps.',
          accent: 'boards',
        },
      ],
      examCards: [
        {
          id: 'halfYearly',
          label: 'Checkpoint 1',
          note: 'Short-term milestone',
          accent: 'primary',
        },
        {
          id: 'cbseBoards',
          label: 'CBSE Boards',
          note: 'Starts 16 Feb 2027 · editable',
          accent: 'boards',
        },
        {
          id: 'jeeMain',
          label: 'JEE Main',
          note: 'Starts 20 Jan 2027 · editable',
          accent: 'jee',
        },
      ],
      workspace: {
        appName: 'Productive Registry',
        subtitle: 'Personal Focus & Execution OS',
        profileTag: '',
        primaryTrackLabel: 'Primary Focus',
        secondaryTrackLabel: 'Support / Review',
        bonusTrackLabel: 'Bonus / Growth',
        groupALabel: 'Track A',
        groupBLabel: 'Track B',
        bridgeTagLabel: 'Foundation',
        highRoiTagLabel: 'High-Priority',
        succeedLabel: 'Succeed',
        sessionSingular: 'Session',
        sessionPlural: 'Sessions',
        defaultSessionDurationMin: 60,
        pairCheck1Label: 'Notes Reviewed',
        pairCheck2Label: 'Practice Completed',
        techLabel: 'Screen & Leisure Budget',
        itemPlural: 'items',
        milestoneLabel: 'Milestone',
        errorLogTitle: 'Review & Error Log',
        grillTitle: 'Active Recall',
        grillSubtitle: 'Self-testing flashcards · Review log drills · Timed practice',
        grillLevels: ['Core', 'Advanced'],
        navLabels: {
          overview: 'Overview',
          today: 'Today',
          syllabus: 'Roadmap',
          tests: 'Tests & Log',
          grill: 'Recall',
          ai: 'Assistant',
          customize: 'Customize',
        },
        statusLabels: {
          Done: 'Done',
          'Needs Practice': 'In Progress',
          'Priority Pending': 'Priority',
          Backlog: 'Later',
        },
        features: {
          showPeosStrip: true,
          showBudgetBar: true,
          showRecoverySlot: true,
          showSessionDesk: true,
          showTechBudget: true,
          showWeeklyTargets: true,
          showSundayReset: true,
          enableSessionCapGate: true,
        },
        blockTracks: {
          block1: 'main12',
          block2: 'main12',
          block3: 'bridgeOrBacklog',
        },
        subjects: ['Core', 'Practice', 'Review', 'Reading', 'Wellness'],
        mistakeTypes: ['Concept', 'Method', 'Careless', 'Time Pressure'],
        testTypes: ['Checkpoint', 'Mock', 'Review'],
        blocks: {
          block1: {
            title: 'Block 1 · Morning Focus',
            subtitle: 'Deep work on your highest-priority topic',
            peosLabel: 'Prepare',
          },
          block2: {
            title: 'Block 2 · Afternoon Practice',
            subtitle: 'Active application, exercises, or output',
            peosLabel: 'Evaluate',
          },
          gym: {
            title: 'Movement & Recovery',
            subtitle: 'Exercise, walk, or deliberate decompression',
            peosLabel: 'Sustain',
          },
          block3: {
            title: 'Block 3 · Evening Review',
            subtitle: 'Notes, spaced recall, and closing loose ends',
            peosLabel: 'Overcome',
          },
        },
        sundayTitle: 'Weekly Reset',
        sundaySubtitle:
          'Review progress, clear open items, protect rest, and set priorities for next week.',
        sundayTasks: {
          milestoneTest: {
            title: 'Run a weekly check-in or self-test',
            meta: 'Measure real progress',
          },
          errorLogReview: {
            title: 'Revisit Review & Error Log',
            meta: 'Close recurring gaps',
          },
          englishPe: {
            title: 'Bonus / Growth session',
            meta: 'Optional weekly habit',
          },
          weeklyBuffer: {
            title: 'Buffer & plan next week',
            meta: 'Keep your schedule realistic',
          },
        },
      },
      activePhase: 1,
    },
    chapters: [],
    dailyLogs: {
      [today]: {
        date: today,
        blocks: {
          block1: {
            completed: false,
            minutesLogged: 0,
            subject: '',
            note: '',
          },
          block2: {
            completed: false,
            minutesLogged: 0,
            subject: '',
            note: '',
          },
          gym: {
            completed: false,
            minutesLogged: 0,
            subject: '',
            note: '',
          },
          block3: {
            completed: false,
            minutesLogged: 0,
            subject: '',
            note: '',
          },
        },
        mvdActive: false,
        mvdChecks: {},
        sundayChecks: {
          milestoneTest: false,
          errorLogReview: false,
          englishPe: false,
          weeklyBuffer: false,
        },
        techMinutesUsed: 0,
        pwLectures: [],
        extraStudyMinutes: {
          main12: 0,
          bridgeOrBacklog: 0,
          langPe: 0,
        },
      },
    },
    tests: [],
    errorLog: [],
    phase3Milestones: [],
    customGrillCards: [],
    youtubeSources: [],
    goals: [],
    rechargeDates: [],
    habits: [],
    habitLogs: {},
    weeklyPlans: [],
    scheduledTasks: [],
  };
}
