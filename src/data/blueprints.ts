import { StudyOSState } from '../types/study';
import { createDefaultState } from './defaults';

export interface WorkspaceBlueprint {
  id: string;
  name: string;
  tagline: string;
  description: string;
  build: () => StudyOSState;
}

function fmtDate(offset: number): string {
  const dt = new Date();
  dt.setHours(12, 0, 0, 0);
  dt.setDate(dt.getDate() + offset);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const WORKSPACE_BLUEPRINTS: WorkspaceBlueprint[] = [
  {
    id: 'jee-cbse',
    name: 'JEE Main + Class 12 CBSE',
    tagline: 'Physics Wallah · 3-Block Study OS',
    description:
      'Original setup with pre-loaded Class 11 bridge/backlog, Class 12 Boards priority, Same-Day DPP Gate, and 80/20 split.',
    build: () => createDefaultState(),
  },
  {
    id: 'coding-career',
    name: 'Coding & Career Prep',
    tagline: 'Software Engineering · Deep Work OS',
    description:
      'For developers preparing for interviews, shipping side projects, or learning new stacks with protected Gym & reading caps.',
    build: () => {
      const base = createDefaultState();
      const today = fmtDate(0);
      return {
        ...base,
        settings: {
          ...base.settings,
          theme: base.settings.theme,
          techWeekdayCapMin: 60,
          techSundayCapMin: 180,
          pwLectureCap: 2,
          main12SplitPct: 75,
          weeklyLangPeTargetHrs: 3,
          defaultTimeBoxDays: 7,
          mvdFloorHours: 1.5,
          mvdTasks: [
            { id: 'mvd-c1', label: 'Solve 2 LeetCode Medium problems', minutes: 50 },
            { id: 'mvd-c2', label: 'Commit 1 meaningful improvement to active project', minutes: 30 },
            { id: 'mvd-c3', label: 'Review 2 saved interview mistakes', minutes: 10 },
          ],
          examDates: {
            halfYearly: fmtDate(21),
            cbseBoards: fmtDate(60),
            jeeMain: fmtDate(105),
          },
          phaseCards: [
            {
              phase: 1,
              eyebrow: 'Phase 1 · Weeks 1–4',
              title: 'Core Foundations',
              description:
                'Lock down arrays, hashmaps, trees, SQL basics, and clean Git/testing workflows.',
              accent: 'primary',
            },
            {
              phase: 2,
              eyebrow: 'Phase 2 · Months 2–4',
              title: 'System Build & Depth',
              description:
                'Ship 2 portfolio projects while running daily DSA & weekly system design case studies.',
              accent: 'jee',
            },
            {
              phase: 3,
              eyebrow: 'Phase 3 · Final Sprint',
              title: 'Mock Loops & Outreach',
              description:
                'Timed mock interviews, resume polish, behavioral stories, and targeted company loops.',
              accent: 'boards',
            },
          ],
          examCards: [
            { id: 'halfYearly', label: 'Portfolio Launch', note: 'Shippable milestone', accent: 'primary' },
            { id: 'cbseBoards', label: 'Mock Loop Target', note: 'Full technical loop', accent: 'boards' },
            { id: 'jeeMain', label: 'Interview Window', note: 'Primary application target', accent: 'jee' },
          ],
          workspace: {
            appName: 'My own Registery',
            subtitle: 'Engineering & Career Prep · Deep Work OS',
            primaryTrackLabel: 'Core Build & DSA',
            secondaryTrackLabel: 'Foundations / Backlog',
            bonusTrackLabel: 'Writing & Tech Reading',
            groupALabel: 'Foundation',
            groupBLabel: 'Active Build',
            sessionSingular: 'Deep Session',
            sessionPlural: 'Deep Sessions',
            pairCheck1Label: 'Notes / Spec Written',
            pairCheck2Label: 'Hands-on Practice Done',
            techLabel: 'Tech News & Social Budget',
            itemPlural: 'topics',
            milestoneLabel: 'Mock / Milestone',
            errorLogTitle: 'Bug & Mistake Log',
            subjects: ['DSA', 'System Design', 'Projects', 'CS Fundamentals', 'Communication'],
            mistakeTypes: ['Edge Case', 'Complexity / Big-O', 'Architecture', 'Time Pressure'],
            testTypes: ['Mock Interview', 'Timed Contest', 'Project Review'],
            blocks: {
              block1: {
                title: 'Block 1 · Morning Deep Build',
                subtitle: 'Primary feature work or hard DSA pattern',
                peosLabel: 'Prepare',
              },
              block2: {
                title: 'Block 2 · Afternoon Practice',
                subtitle: 'Timed problem solving, debugging & tests',
                peosLabel: 'Evaluate',
              },
              gym: {
                title: 'Gym & Recovery Window',
                subtitle: 'Protect posture, energy & sleep quality',
                peosLabel: 'Sustain',
              },
              block3: {
                title: 'Block 3 · Evening Review & Reading',
                subtitle: 'System design notes + weak-spot recap',
                peosLabel: 'Overcome',
              },
            },
            sundayTitle: 'Sunday Reset Mode',
            sundaySubtitle: 'Weekly ship review, bug retrospective, writing block, and next-week sprint plan.',
            sundayTasks: {
              milestoneTest: { title: 'Run 1 timed mock interview / contest', meta: 'Full simulation' },
              errorLogReview: { title: 'Review Bug & Mistake Log', meta: 'Re-code tricky edge cases' },
              englishPe: { title: 'Technical writing & reading target', meta: 'Notes, blog draft or docs' },
              weeklyBuffer: { title: 'Clean backlog & plan Monday sprint', meta: 'Close open PRs and tasks' },
            },
          },
        },
        chapters: [
          { id: 'c-1', subject: 'DSA', classLevel: 11, title: 'Arrays, Strings & Two Pointers', status: 'Done', isBridge: true, highRoi: true },
          { id: 'c-2', subject: 'DSA', classLevel: 11, title: 'Sliding Window & Hashing', status: 'Needs Practice', isBridge: true, highRoi: true },
          { id: 'c-3', subject: 'DSA', classLevel: 12, title: 'Trees, Graphs & BFS/DFS', status: 'Priority Pending', isBridge: false, highRoi: true, timeBox: { daysBudget: 7, startDate: today } },
          { id: 'c-4', subject: 'DSA', classLevel: 12, title: 'Dynamic Programming Patterns', status: 'Backlog', isBridge: false, highRoi: true },
          { id: 'c-5', subject: 'System Design', classLevel: 12, title: 'Caching, Queues & Rate Limiters', status: 'Priority Pending', isBridge: false, highRoi: true },
          { id: 'c-6', subject: 'Projects', classLevel: 12, title: 'Full-Stack Flagship App v1', status: 'Needs Practice', isBridge: false, highRoi: true, timeBox: { daysBudget: 10, startDate: today } },
          { id: 'c-7', subject: 'CS Fundamentals', classLevel: 11, title: 'SQL Indexing & Transactions', status: 'Priority Pending', isBridge: true, highRoi: true },
          { id: 'c-8', subject: 'Communication', classLevel: 12, title: 'STAR Stories & Architecture Pitch', status: 'Needs Practice', isBridge: false, highRoi: false },
        ],
        dailyLogs: {
          [today]: {
            date: today,
            blocks: {
              block1: { completed: false, minutesLogged: 0, subject: 'Projects', note: 'Ship core feature milestone' },
              block2: { completed: false, minutesLogged: 0, subject: 'DSA', note: '2 timed graph problems + dry run' },
              gym: { completed: false, minutesLogged: 0, subject: '', note: 'Training + evening walk' },
              block3: { completed: false, minutesLogged: 0, subject: 'System Design', note: 'Caching notes & recall' },
            },
            mvdActive: false,
            mvdChecks: {},
            sundayChecks: { milestoneTest: false, errorLogReview: false, englishPe: false, weeklyBuffer: false },
            techMinutesUsed: 0,
            pwLectures: [],
            extraStudyMinutes: { main12: 0, bridgeOrBacklog: 0, langPe: 0 },
          },
        },
        tests: [
          {
            id: 't-c1',
            title: 'Mock System Design — URL Shortener',
            type: 'Mock Interview',
            scope: 'API design, DB sharding, cache invalidation',
            originalDate: fmtDate(7),
            scheduledDate: fmtDate(7),
            rescheduleCount: 0,
            status: 'Upcoming',
          },
        ],
        errorLog: [
          {
            id: 'e-c1',
            date: today,
            subject: 'DSA',
            chapter: 'Trees, Graphs & BFS/DFS',
            summary: 'Forgot visited set check before pushing neighbor nodes in BFS',
            mistakeType: 'Edge Case',
            takeaway: 'Always mark visited immediately on enqueue, not on dequeue.',
            status: 'Revisit',
          },
        ],
        phase3Milestones: [
          { id: 'pc-1', label: 'Complete 6 full mock interviews with debrief notes', group: 'Interviews', done: false },
          { id: 'pc-2', label: 'Publish case study for flagship project', group: 'Portfolio', done: false },
          { id: 'pc-3', label: 'Polish resume & LinkedIn metrics', group: 'Outreach', done: false },
        ],
        customGrillCards: [
          {
            id: 'gc-c1',
            subject: 'System Design',
            chapter: 'Caching',
            level: 'Core',
            question: 'Compare Cache-Aside vs Write-Through caching and mention one risk of each.',
            answer: 'Cache-Aside reads lazily and writes to DB first (risk: cold start / stale read window). Write-Through writes to cache and DB together (risk: higher write latency).',
          },
        ],
      };
    },
  },
  {
    id: 'neet-ug',
    name: 'NEET UG (Medical)',
    tagline: 'NCERT-First · Biology + PC',
    description:
      'Tailored for NEET aspirants prioritizing NCERT Biology, Physics numericals, Chemistry reactions, and timed mock accuracy.',
    build: () => {
      const base = createDefaultState();
      const today = fmtDate(0);
      return {
        ...base,
        settings: {
          ...base.settings,
          theme: base.settings.theme,
          examDates: {
            halfYearly: fmtDate(20),
            cbseBoards: fmtDate(55),
            jeeMain: fmtDate(120),
          },
          examCards: [
            { id: 'halfYearly', label: 'Part-Syllabus Test', note: 'Checkpoint exam', accent: 'primary' },
            { id: 'cbseBoards', label: 'CBSE Boards', note: 'Class 12 practicals & theory', accent: 'boards' },
            { id: 'jeeMain', label: 'NEET UG Exam', note: 'Primary target date', accent: 'jee' },
          ],
          workspace: {
            ...base.settings.workspace,
            subtitle: 'NEET UG + Class 12 CBSE · NCERT-First',
            primaryTrackLabel: 'NCERT Biology & Class 12',
            secondaryTrackLabel: 'Physics / Chem Backlog',
            bonusTrackLabel: 'English & Optional',
            subjects: ['Biology', 'Physics', 'Chemistry', 'English'],
            mistakeTypes: ['NCERT Line Missed', 'Conceptual', 'Calculation Slip', 'Negative Marking'],
            testTypes: ['PW Milestone', 'Full Mock Test', 'Part Test'],
          },
        },
        chapters: [
          { id: 'n-1', subject: 'Biology', classLevel: 11, title: 'Cell: The Unit of Life', status: 'Done', isBridge: true, highRoi: true },
          { id: 'n-2', subject: 'Biology', classLevel: 12, title: 'Molecular Basis of Inheritance', status: 'Priority Pending', isBridge: false, highRoi: true, timeBox: { daysBudget: 6, startDate: today } },
          { id: 'n-3', subject: 'Chemistry', classLevel: 11, title: 'General Organic Chemistry (GOC)', status: 'Priority Pending', isBridge: true, highRoi: true },
          { id: 'n-4', subject: 'Physics', classLevel: 11, title: 'Kinematics & NLM', status: 'Backlog', isBridge: true, highRoi: true },
          { id: 'n-5', subject: 'Physics', classLevel: 12, title: 'Electrostatics', status: 'Needs Practice', isBridge: false, highRoi: true },
        ],
        dailyLogs: {
          [today]: {
            date: today,
            blocks: {
              block1: { completed: false, minutesLogged: 0, subject: 'Biology', note: 'NCERT line-by-line + active recall' },
              block2: { completed: false, minutesLogged: 0, subject: 'Physics', note: 'PW lecture + numerical DPP' },
              gym: { completed: false, minutesLogged: 0, subject: '', note: 'Exercise & decompression' },
              block3: { completed: false, minutesLogged: 0, subject: 'Chemistry', note: 'GOC mechanisms & revision' },
            },
            mvdActive: false,
            mvdChecks: {},
            sundayChecks: { milestoneTest: false, errorLogReview: false, englishPe: false, weeklyBuffer: false },
            techMinutesUsed: 0,
            pwLectures: [],
            extraStudyMinutes: { main12: 0, bridgeOrBacklog: 0, langPe: 0 },
          },
        },
      };
    },
  },
  {
    id: 'personal-goals',
    name: 'General Personal Goals',
    tagline: 'Exam-Free · Life, Work & Habits',
    description:
      'Universal 3-block operating system for anyone managing creative projects, learning, fitness, reading, and personal admin.',
    build: () => {
      const base = createDefaultState();
      const today = fmtDate(0);
      return {
        ...base,
        settings: {
          ...base.settings,
          theme: base.settings.theme,
          block1Hours: 2.5,
          block2Hours: 2.5,
          block3Hours: 1.5,
          gymHours: 1.5,
          weeklyLangPeTargetHrs: 3,
          mvdFloorHours: 1,
          mvdTasks: [
            { id: 'mvd-p1', label: 'Complete 45 min on #1 priority task', minutes: 45 },
            { id: 'mvd-p2', label: '15 min movement or walk', minutes: 15 },
          ],
          phaseCards: [
            {
              phase: 1,
              eyebrow: 'Horizon 1 · This Month',
              title: 'Clear Bottlenecks',
              description: 'Finish overdue commitments and establish a calm weekly cadence.',
              accent: 'primary',
            },
            {
              phase: 2,
              eyebrow: 'Horizon 2 · Next Quarter',
              title: 'Consistent Output',
              description: 'Protect daily focus blocks for your highest-leverage creative or career goals.',
              accent: 'jee',
            },
            {
              phase: 3,
              eyebrow: 'Horizon 3 · Long Game',
              title: 'Sustain & Scale',
              description: 'Review habits quarterly, drop low-value obligations, and refine systems.',
              accent: 'boards',
            },
          ],
          examCards: [
            { id: 'halfYearly', label: '30-Day Checkpoint', note: 'Short-term sprint', accent: 'primary' },
            { id: 'cbseBoards', label: 'Quarter Goal', note: 'Main milestone', accent: 'boards' },
            { id: 'jeeMain', label: 'Annual Target', note: 'Big-picture deadline', accent: 'jee' },
          ],
          workspace: {
            appName: 'My own Registery',
            subtitle: 'Personal Operating System · Flexible 3-Block Focus',
            primaryTrackLabel: 'Core Priorities',
            secondaryTrackLabel: 'Learning / Backlog',
            bonusTrackLabel: 'Reading & Admin',
            groupALabel: 'Foundation',
            groupBLabel: 'Active Goal',
            sessionSingular: 'Focus Session',
            sessionPlural: 'Focus Sessions',
            pairCheck1Label: 'Summary Note Captured',
            pairCheck2Label: 'Next Step Defined',
            techLabel: 'Screen & Media Budget',
            itemPlural: 'tasks',
            milestoneLabel: 'Review / Checkpoint',
            errorLogTitle: 'Friction & Lessons Log',
            subjects: ['Deep Work', 'Learning', 'Creative', 'Health', 'Life Admin'],
            mistakeTypes: ['Distraction', 'Unclear Scope', 'Energy Dip', 'Over-scoped'],
            testTypes: ['Weekly Review', 'Milestone Check', 'Retrospective'],
            blocks: {
              block1: {
                title: 'Block 1 · Morning Priority',
                subtitle: 'Most important creative or high-leverage task',
                peosLabel: 'Prepare',
              },
              block2: {
                title: 'Block 2 · Afternoon Execution',
                subtitle: 'Collaborative work, shipping & follow-through',
                peosLabel: 'Evaluate',
              },
              gym: {
                title: 'Movement & Recovery',
                subtitle: 'Exercise, sunlight & screen-free break',
                peosLabel: 'Sustain',
              },
              block3: {
                title: 'Block 3 · Evening Wrap & Learning',
                subtitle: 'Reading, notes & setting tomorrow’s priority',
                peosLabel: 'Overcome',
              },
            },
            sundayTitle: 'Weekly Reset Ritual',
            sundaySubtitle: 'Reflect calmly, review friction points, clear admin, and set next week’s focus.',
            sundayTasks: {
              milestoneTest: { title: 'Review top 3 wins from the week', meta: 'Celebrate progress' },
              errorLogReview: { title: 'Audit Friction & Lessons Log', meta: 'Spot repeating blockers' },
              englishPe: { title: 'Personal reading / growth time', meta: 'Protect quiet learning' },
              weeklyBuffer: { title: 'Plan next week’s 3-block priorities', meta: 'Start Monday clear' },
            },
          },
        },
        chapters: [
          { id: 'p-1', subject: 'Deep Work', classLevel: 12, title: 'Ship Q1 Priority Deliverable', status: 'Needs Practice', isBridge: false, highRoi: true, timeBox: { daysBudget: 7, startDate: today } },
          { id: 'p-2', subject: 'Learning', classLevel: 11, title: 'Complete foundational reading notes', status: 'Priority Pending', isBridge: true, highRoi: true },
          { id: 'p-3', subject: 'Health', classLevel: 12, title: 'Consistent 4x/week strength routine', status: 'Needs Practice', isBridge: false, highRoi: true },
          { id: 'p-4', subject: 'Life Admin', classLevel: 11, title: 'Organize budget & recurring tasks', status: 'Backlog', isBridge: false, highRoi: false },
        ],
        dailyLogs: {
          [today]: {
            date: today,
            blocks: {
              block1: { completed: false, minutesLogged: 0, subject: 'Deep Work', note: 'Single priority focus' },
              block2: { completed: false, minutesLogged: 0, subject: 'Creative', note: 'Execution & follow-through' },
              gym: { completed: false, minutesLogged: 0, subject: '', note: 'Workout or brisk walk' },
              block3: { completed: false, minutesLogged: 0, subject: 'Learning', note: 'Reading & tomorrow plan' },
            },
            mvdActive: false,
            mvdChecks: {},
            sundayChecks: { milestoneTest: false, errorLogReview: false, englishPe: false, weeklyBuffer: false },
            techMinutesUsed: 0,
            pwLectures: [],
            extraStudyMinutes: { main12: 0, bridgeOrBacklog: 0, langPe: 0 },
          },
        },
        tests: [
          {
            id: 'tp-1',
            title: 'Monthly Personal Check-In',
            type: 'Weekly Review',
            scope: 'Health, deep work output, energy & sleep',
            originalDate: fmtDate(10),
            scheduledDate: fmtDate(10),
            rescheduleCount: 0,
            status: 'Upcoming',
          },
        ],
        errorLog: [
          {
            id: 'ep-1',
            date: today,
            subject: 'Deep Work',
            chapter: 'Focus Habits',
            summary: 'Checked messages before finishing Block 1 morning priority',
            mistakeType: 'Distraction',
            takeaway: 'Leave phone outside desk until Block 1 timer finishes.',
            status: 'Revisit',
          },
        ],
        phase3Milestones: [
          { id: 'pp-1', label: 'Complete 4 consecutive weekly resets', group: 'Rhythm', done: false },
          { id: 'pp-2', label: 'Finish primary quarterly goal', group: 'Output', done: false },
        ],
        customGrillCards: [
          {
            id: 'gp-1',
            subject: 'Deep Work',
            chapter: 'Clarity',
            level: 'Reflection',
            question: 'What single outcome today would make everything else easier or unnecessary?',
            answer: 'Identify one crisp deliverable and finish it in Block 1 before checking feeds.',
          },
        ],
      };
    },
  },
];
