import { ThemeId } from '../data/themes';

export type Subject = string;

export type ChapterStatus =
  | 'Done'
  | 'Needs Practice'
  | 'Priority Pending'
  | 'Backlog';

export type ClassLevel = 11 | 12;

export type TrackCategory = 'main12' | 'bridgeOrBacklog' | 'langPe';

export type MistakeType = string;

export type ErrorStatus = 'Revisit' | 'Resolved';

export type TestType = string;

export type NavTab = 'overview' | 'today' | 'syllabus' | 'tests' | 'grill' | 'ai' | 'customize';

export type CardAccent = 'primary' | 'boards' | 'jee' | 'alert';

export interface PhaseCardConfig {
  phase: 1 | 2 | 3;
  eyebrow: string;
  title: string;
  description: string;
  accent: CardAccent;
}

export interface ExamCardConfig {
  id: 'halfYearly' | 'cbseBoards' | 'jeeMain';
  label: string;
  note: string;
  accent: CardAccent;
}

export interface CustomGrillCard {
  id: string;
  subject: Subject;
  chapter: string;
  level: string;
  question: string;
  answer: string;
  formulaCue?: string;
  /** Spaced-review schedule (optional for backward compatibility). */
  reviewStage?: number;
  reviewDueDate?: string; // YYYY-MM-DD
  lastReviewedAt?: string; // YYYY-MM-DD
  reviewCount?: number;
}

export type GymWindow = 'morning' | 'evening';

export type PeosPillar = 'Prepare' | 'Evaluate' | 'Overcome' | 'Succeed';

export interface ChapterTimeBox {
  daysBudget: number;
  startDate: string; // YYYY-MM-DD
}

export type ChapterPlanGroup = 'core' | 'recap' | 'oneshot' | 'deferred';

export interface ChapterItem {
  id: string;
  subject: Subject;
  classLevel: ClassLevel;
  title: string;
  status: ChapterStatus;
  isBridge: boolean;
  highRoi: boolean;
  notes?: string;
  timeBox?: ChapterTimeBox;
  planGroup?: ChapterPlanGroup;
  totalUnits?: number;
  completedUnits?: number;
  plannedHours?: number;
  weekTag?: string;
  targetWindow?: string;
}

export interface PWLectureLog {
  id: string;
  subject: Subject;
  chapter: string;
  topic: string;
  durationMin: number;
  track: TrackCategory;
  notesRevised: boolean;
  dppSolved: boolean;
  createdAt: string;
}

export interface BlockLog {
  completed: boolean;
  minutesLogged: number;
  subject: Subject | '';
  note: string;
}

export interface ExecutionBlockDef {
  id: string;
  title: string;
  subtitle: string;
  peosLabel: string;
  targetHours: number;
  track: TrackCategory;
  isRecovery?: boolean;
}

export interface DailyLog {
  date: string; // YYYY-MM-DD
  blocks: Record<string, BlockLog>;
  mvdActive: boolean;
  mvdChecks: Record<string, boolean>;
  sundayChecks: {
    milestoneTest: boolean;
    errorLogReview: boolean;
    englishPe: boolean;
    weeklyBuffer: boolean;
  };
  techMinutesUsed: number;
  trackerMinutes?: Record<string, number>;
  pwLectures: PWLectureLog[];
  extraStudyMinutes: {
    main12: number;
    bridgeOrBacklog: number;
    langPe: number;
  };
}

export interface ScheduledTest {
  id: string;
  title: string;
  type: TestType;
  scope: string;
  originalDate: string; // YYYY-MM-DD
  scheduledDate: string; // YYYY-MM-DD
  rescheduleCount: number;
  status: 'Upcoming' | 'Completed';
  score?: number;
  maxScore?: number;
  notes?: string;
}

export interface ErrorLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  subject: Subject;
  chapter: string;
  summary: string;
  mistakeType: MistakeType;
  takeaway: string;
  status: ErrorStatus;
  /** Spaced-review schedule (optional for backward compatibility). */
  reviewStage?: number;
  reviewDueDate?: string; // YYYY-MM-DD
  lastReviewedAt?: string; // YYYY-MM-DD
  reviewCount?: number;
}

export interface Phase3Milestone {
  id: string;
  label: string;
  group: string;
  done: boolean;
}

export interface MvdTaskItem {
  id: string;
  label: string;
  minutes: number;
}

export interface BlockTextConfig {
  title: string;
  subtitle: string;
  peosLabel: string;
}

export interface CustomBudgetTracker {
  id: string;
  label: string;
  weekdayCapMin: number;
  sundayCapMin: number;
  stepMin: number;
}

export interface NavTabLabels {
  overview?: string;
  today: string;
  syllabus: string;
  tests: string;
  grill: string;
  ai?: string;
  customize: string;
}

export interface StatusLabels {
  Done: string;
  'Needs Practice': string;
  'Priority Pending': string;
  Backlog: string;
}

export interface FeatureToggles {
  showPeosStrip: boolean;
  showBudgetBar: boolean;
  showRecoverySlot: boolean;
  showSessionDesk: boolean;
  showTechBudget: boolean;
  showWeeklyTargets: boolean;
  showSundayReset: boolean;
  enableSessionCapGate: boolean;
}

export interface WorkspaceConfig {
  appName: string;
  subtitle: string;
  profileTag?: string;
  primaryTrackLabel: string;
  secondaryTrackLabel: string;
  bonusTrackLabel: string;
  groupALabel: string;
  groupBLabel: string;
  bridgeTagLabel: string;
  highRoiTagLabel: string;
  succeedLabel: string;
  sessionSingular: string;
  sessionPlural: string;
  defaultSessionDurationMin: number;
  pairCheck1Label: string;
  pairCheck2Label: string;
  techLabel: string;
  itemPlural: string;
  milestoneLabel: string;
  errorLogTitle: string;
  grillTitle: string;
  grillSubtitle: string;
  grillLevels: string[];
  navLabels: NavTabLabels;
  statusLabels: StatusLabels;
  features: FeatureToggles;
  blockTracks: {
    block1: TrackCategory;
    block2: TrackCategory;
    block3: TrackCategory;
  };
  subjects: string[];
  mistakeTypes: string[];
  testTypes: string[];
  blocks: {
    block1: BlockTextConfig;
    block2: BlockTextConfig;
    gym: BlockTextConfig;
    block3: BlockTextConfig;
  };
  sundayTitle: string;
  sundaySubtitle: string;
  sundayTasks: {
    milestoneTest: { title: string; meta: string };
    errorLogReview: { title: string; meta: string };
    englishPe: { title: string; meta: string };
    weeklyBuffer: { title: string; meta: string };
  };
}

export interface ExamRevisionExam {
  id: 'jeeMain' | 'cbseBoards';
  name: string;
  date: string; // YYYY-MM-DD
}

export interface ExamRevisionSettings {
  enabled: boolean;
  exams: ExamRevisionExam[];
  dailyRevisionMinutes: number;
  dailyChapterTarget: number;
  errorReviewEnabled: boolean;
  dailyErrorReviewCount: number;
  errorReviewDueOnly: boolean;
}

export interface StudySettings {
  studentName: string;
  theme: ThemeId;
  lastLightTheme?: ThemeId;
  designPreset?: string;
  sleepHours: number;
  gymWindow: GymWindow;
  gymTimeLabel: string;
  gymHours: number;
  techWeekdayCapMin: number;
  techSundayCapMin: number;
  customTrackers?: CustomBudgetTracker[];
  block1Hours: number;
  block2Hours: number;
  block3Hours: number;
  customBlocks?: ExecutionBlockDef[];
  pwLectureCap: number;
  main12SplitPct: number;
  weeklyLangPeTargetHrs: number;
  defaultTimeBoxDays: number;
  testLockIntervalDays: number;
  maxPostponeDays: number;
  mvdFloorHours: number;
  streakMinStudyMin: number;
  mvdTasks: MvdTaskItem[];
  examDates: {
    halfYearly: string;
    jeeMain: string;
    cbseBoards: string;
  };
  phaseCards: PhaseCardConfig[];
  examCards: ExamCardConfig[];
  /** Optional for backward compatibility with older saved workspaces. */
  examRevision?: ExamRevisionSettings;
  workspace: WorkspaceConfig;
  activePhase: 1 | 2 | 3;
}

export interface AiCitation {
  url: string;
  title?: string;
}

export interface YouTubeFlashcard {
  question: string;
  answer: string;
  formulaCue?: string;
  level?: string;
}

export interface YouTubeSource {
  id: string;
  videoId: string;
  url: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  subject: Subject;
  chapter: string;
  userNotes: string;
  summary: string;
  keyConcepts: string[];
  actionPlan: string[];
  notebookNotes: string;
  flashcards: YouTubeFlashcard[];
  citations: AiCitation[];
  watched: boolean;
  lastTimestampSec?: number;
  createdAt: string;
}

export type GoalHorizon = 'daily' | 'weekly' | 'monthly';

export interface GoalItem {
  id: string;
  horizon: GoalHorizon;
  title: string;
  subject?: string;
  dueDate?: string; // YYYY-MM-DD
  targetValue?: number;
  currentValue?: number;
  unit?: string;
  done: boolean;
  createdAt: string;
}

export type PaceStatus = 'ahead' | 'on_track' | 'slightly_behind' | 'behind';

export interface CatchUpMetrics {
  roadmapDone: number;
  roadmapTotal: number;
  roadmapPct: number;
  todayHoursDone: number;
  todayHoursTarget: number;
  weekHoursDone: number;
  weekHoursTarget: number;
  dailyGoalsDone: number;
  dailyGoalsTotal: number;
  weeklyGoalsDone: number;
  weeklyGoalsTotal: number;
  monthlyGoalsDone: number;
  monthlyGoalsTotal: number;
  openErrors: number;
  streak: number;
}

export interface CatchUpSnapshot {
  generatedAt: string;
  paceStatus: PaceStatus;
  paceLabel: string;
  paceScore: number; // 0..100
  headline: string;
  whereYouAreNow: string;
  paceReason: string;
  nextMoves: string[];
  riskAlerts: string[];
  metrics: CatchUpMetrics;
  engineLabel?: string;
}

export type AiActionName =
  | 'logStudySession'
  | 'addScheduledTask'
  | 'rescheduleTask'
  | 'rebalanceMissedTasks'
  | 'completeTask'
  | 'addChapterItem'
  | 'updateChapterStatus'
  | 'addGoalItem'
  | 'completeGoal'
  | 'addErrorLogEntry'
  | 'addGrillCard'
  | 'generateErrorFlashcards'
  | 'addScheduledTest'
  | 'markHabitDone'
  | 'addRechargeDate'
  | 'removeRechargeDate'
  | 'setMvdMode'
  | 'logTechMinutes'
  | 'startFocusTimer'
  | 'pauseFocusTimer'
  | 'navigateToTab'
  | 'setAppTheme'
  | 'setDepthMode';

export interface AiProposedAction {
  id: string;
  name: AiActionName;
  args: Record<string, unknown>;
  summary: string;
  status?: 'pending' | 'applied' | 'dismissed';
}

export interface PlanMeta {
  monthLabel?: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  goal?: string;
  source?: string;
  paceRule?: string;
  motto?: string;
  dailyStudyHours?: number;
  rechargeDayHours?: number;
  greenZoneMin?: number;
  activeHabitBoxes?: number;
}

export interface BudgetPlan {
  regularDays: number;
  regularHours: number;
  rechargeDays: number;
  rechargeHours: number;
  plannedHours: number;
  bufferHours: number;
  coreHours?: number;
  bonusHours?: number;
}

export type HabitMark = 'done' | 'miss' | 'rest';

export interface HabitDef {
  id: string;
  label: string;
  detail?: string;
}

export interface WeeklyPlanItem {
  id: string;
  label: string;
  startDate?: string;
  endDate?: string;
  targetHours?: number;
  habitTarget?: number;
  summary: string;
  done: boolean;
}

export interface ScheduledDayTask {
  id: string;
  date: string; // YYYY-MM-DD
  slot: string; // e.g., AM, PM, Eve, or custom block label
  title: string;
  hours?: number;
  done: boolean;
  isRest?: boolean;
}

export interface MonthNote {
  target1?: string;
  target2?: string;
  reflection?: string;
}

export interface StudyOSState {
  version: number;
  settings: StudySettings;
  chapters: ChapterItem[];
  dailyLogs: Record<string, DailyLog>;
  tests: ScheduledTest[];
  errorLog: ErrorLogEntry[];
  phase3Milestones: Phase3Milestone[];
  customGrillCards: CustomGrillCard[];
  youtubeSources?: YouTubeSource[];
  goals?: GoalItem[];
  lastCatchUp?: CatchUpSnapshot;
  planMeta?: PlanMeta;
  budgetPlan?: BudgetPlan;
  rechargeDates?: string[];
  habits?: HabitDef[];
  habitLogs?: Record<string, Record<string, HabitMark>>;
  monthNotes?: Record<string, MonthNote>;
  weeklyPlans?: WeeklyPlanItem[];
  scheduledTasks?: ScheduledDayTask[];
  /** ISO timestamp of the last successful backup export. */
  lastBackupAt?: string;
  /** Blueprint/template chosen during onboarding, if any. */
  onboardingTemplateId?: string;
}
