import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  BlockLog,
  BlockTextConfig,
  ChapterItem,
  ChapterStatus,
  CustomGrillCard,
  DailyLog,
  ErrorLogEntry,
  ExamCardConfig,
  NavTab,
  PhaseCardConfig,
  PWLectureLog,
  ScheduledTest,
  StudyOSState,
  StudySettings,
  WorkspaceConfig,
} from '../types/study';
import { createDefaultState } from '../data/defaults';
import { isDarkTheme, normalizeThemeId, ThemeId } from '../data/themes';
import { WORKSPACE_BLUEPRINTS } from '../data/blueprints';
import {
  getOrCreateDailyLog,
  getTodayKey,
  isValidState,
  loadState,
  saveState,
} from '../utils/storage';

export type TimerSlotKey = 'block1' | 'block2' | 'gym' | 'block3';

interface ActiveTimerState {
  dateKey: string;
  slot: TimerSlotKey;
  running: boolean;
  accumulatedSec: number;
  startedAtMs: number | null;
}

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'warning' | 'success';
}

interface StudyContextValue {
  state: StudyOSState;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  selectedDate: string;
  setSelectedDate: (dateKey: string) => void;
  sundayPreviewOverride: boolean | null;
  setSundayPreviewOverride: (val: boolean | null) => void;
  quickLogOpen: boolean;
  setQuickLogOpen: (open: boolean) => void;
  quickLogMode: 'lecture' | 'error';
  openQuickLog: (mode?: 'lecture' | 'error') => void;
  activeLog: DailyLog;
  toast: ToastMessage | null;
  showToast: (text: string, tone?: 'info' | 'warning' | 'success') => void;
  dismissToast: () => void;

  // Timer
  timer: ActiveTimerState | null;
  timerElapsedSec: number;
  startTimer: (slot: TimerSlotKey) => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  saveTimerToBlock: () => void;

  // Settings & Workspace
  updateSettings: (partial: Partial<StudySettings>) => void;
  updateWorkspace: (partial: Partial<WorkspaceConfig>) => void;
  updateBlockConfig: (slot: TimerSlotKey, partial: Partial<BlockTextConfig>) => void;
  setTheme: (theme: ThemeId) => void;
  toggleTheme: () => void;
  applyBlueprint: (blueprintId: string) => void;

  // Daily blocks & modes
  updateBlock: (dateKey: string, slot: TimerSlotKey, partial: Partial<BlockLog>) => void;
  toggleMvdMode: (dateKey: string) => void;
  toggleMvdCheck: (dateKey: string, taskId: string) => void;
  toggleSundayCheck: (dateKey: string, key: keyof DailyLog['sundayChecks']) => void;
  adjustTechMinutes: (dateKey: string, deltaOrExact: number, exact?: boolean) => void;
  addExtraStudyMinutes: (
    dateKey: string,
    bucket: keyof DailyLog['extraStudyMinutes'],
    deltaMinutes: number
  ) => void;

  // PW Lectures
  addPwLecture: (dateKey: string, entry: Omit<PWLectureLog, 'id' | 'createdAt'>) => void;
  togglePwLectureCheck: (
    dateKey: string,
    lectureId: string,
    field: 'notesRevised' | 'dppSolved'
  ) => void;
  deletePwLecture: (dateKey: string, lectureId: string) => void;

  // Chapters / Syllabus
  addChapter: (entry: Omit<ChapterItem, 'id'>) => void;
  updateChapter: (id: string, partial: Partial<ChapterItem>) => void;
  setChapterStatus: (id: string, status: ChapterStatus) => void;
  startChapterTimeBox: (id: string, daysBudget?: number) => void;
  clearChapterTimeBox: (id: string) => void;
  deleteChapter: (id: string) => void;

  // Phase 3 Milestones
  togglePhase3Milestone: (id: string) => void;
  addPhase3Milestone: (label: string, group: string) => void;
  deletePhase3Milestone: (id: string) => void;

  // Tests
  addTest: (entry: Omit<ScheduledTest, 'id' | 'originalDate' | 'rescheduleCount'>) => void;
  updateTest: (id: string, partial: Partial<ScheduledTest>) => void;
  rescheduleTest: (id: string, newDate: string) => void;
  deleteTest: (id: string) => void;

  // Error Log
  addErrorLog: (entry: Omit<ErrorLogEntry, 'id'>) => void;
  updateErrorLog: (id: string, partial: Partial<ErrorLogEntry>) => void;
  deleteErrorLog: (id: string) => void;

  // Customizable Phase & Exam cards
  updatePhaseCard: (phase: 1 | 2 | 3, partial: Partial<PhaseCardConfig>) => void;
  resetPhaseCards: () => void;
  updateExamCard: (
    id: ExamCardConfig['id'],
    partial: Partial<ExamCardConfig> & { date?: string }
  ) => void;
  resetExamCards: () => void;

  // Grill Me custom cards
  addGrillCard: (entry: Omit<CustomGrillCard, 'id'>) => void;
  deleteGrillCard: (id: string) => void;

  // Backup / Reset
  importJsonState: (rawText: string) => { ok: boolean; error?: string };
  resetAllData: () => void;
}

const StudyContext = createContext<StudyContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function StudyProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StudyOSState>(() => loadState());
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayKey());
  const [sundayPreviewOverride, setSundayPreviewOverride] = useState<boolean | null>(null);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogMode, setQuickLogMode] = useState<'lecture' | 'error'>('lecture');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [timer, setTimer] = useState<ActiveTimerState | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Sync data-theme & dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    const themeId = normalizeThemeId(state.settings.theme);
    root.setAttribute('data-theme', themeId);
    if (isDarkTheme(themeId)) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.settings.theme]);

  // Persist to localStorage with brief debounce
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      saveState(state);
    }, 150);
    return () => window.clearTimeout(timeout);
  }, [state]);

  // Date.now()-anchored timer tick
  useEffect(() => {
    if (!timer || !timer.running) return;
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer?.running, timer?.slot, timer?.dateKey]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast?.id]);

  // Keyboard shortcut: Cmd/Ctrl + K opens Quick Log
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickLogMode('lecture');
        setQuickLogOpen((prev) => !prev);
      } else if (e.key === 'Escape' && quickLogOpen) {
        setQuickLogOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickLogOpen]);

  const showToast = useCallback(
    (text: string, tone: 'info' | 'warning' | 'success' = 'info') => {
      setToast({ id: makeId('toast'), text, tone });
    },
    []
  );

  const dismissToast = useCallback(() => setToast(null), []);

  const openQuickLog = useCallback((mode: 'lecture' | 'error' = 'lecture') => {
    setQuickLogMode(mode);
    setQuickLogOpen(true);
  }, []);

  const activeLog = useMemo(
    () => getOrCreateDailyLog(state.dailyLogs, selectedDate),
    [state.dailyLogs, selectedDate]
  );

  const timerElapsedSec = useMemo(() => {
    if (!timer) return 0;
    if (timer.running && timer.startedAtMs !== null) {
      return timer.accumulatedSec + Math.max(0, Math.floor((nowTick - timer.startedAtMs) / 1000));
    }
    return timer.accumulatedSec;
  }, [timer, nowTick]);

  const startTimer = useCallback(
    (slot: TimerSlotKey) => {
      const now = Date.now();
      setNowTick(now);
      setTimer((prev) => {
        if (prev && prev.slot === slot && prev.dateKey === selectedDate) {
          return { ...prev, running: true, startedAtMs: now };
        }
        return {
          dateKey: selectedDate,
          slot,
          running: true,
          accumulatedSec: 0,
          startedAtMs: now,
        };
      });
    },
    [selectedDate]
  );

  const pauseTimer = useCallback(() => {
    const now = Date.now();
    setTimer((prev) => {
      if (!prev || !prev.running || prev.startedAtMs === null) return prev;
      const elapsed = Math.max(0, Math.floor((now - prev.startedAtMs) / 1000));
      return {
        ...prev,
        running: false,
        accumulatedSec: prev.accumulatedSec + elapsed,
        startedAtMs: null,
      };
    });
  }, []);

  const resetTimer = useCallback(() => {
    setTimer(null);
  }, []);

  const updateSettings = useCallback((partial: Partial<StudySettings>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        ...partial,
      },
    }));
  }, []);

  const setTheme = useCallback((theme: ThemeId) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        theme,
      },
    }));
  }, []);

  const toggleTheme = useCallback(() => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        theme: isDarkTheme(normalizeThemeId(prev.settings.theme)) ? 'paper' : 'night',
      },
    }));
  }, []);

  const updateWorkspace = useCallback((partial: Partial<WorkspaceConfig>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        workspace: {
          ...prev.settings.workspace,
          ...partial,
        },
      },
    }));
  }, []);

  const updateBlockConfig = useCallback(
    (slot: TimerSlotKey, partial: Partial<BlockTextConfig>) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          workspace: {
            ...prev.settings.workspace,
            blocks: {
              ...prev.settings.workspace.blocks,
              [slot]: {
                ...prev.settings.workspace.blocks[slot],
                ...partial,
              },
            },
          },
        },
      }));
    },
    []
  );

  const applyBlueprint = useCallback(
    (blueprintId: string) => {
      const bp = WORKSPACE_BLUEPRINTS.find((b) => b.id === blueprintId);
      if (!bp) return;
      const next = bp.build();
      setState((prev) => ({
        ...next,
        settings: {
          ...next.settings,
          theme: normalizeThemeId(prev.settings.theme),
        },
      }));
      setSelectedDate(getTodayKey());
      setSundayPreviewOverride(null);
      setTimer(null);
      showToast(`Loaded blueprint: ${bp.name}`, 'success');
    },
    [showToast]
  );

  const updateBlock = useCallback(
    (dateKey: string, slot: TimerSlotKey, partial: Partial<BlockLog>) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              blocks: {
                ...log.blocks,
                [slot]: {
                  ...log.blocks[slot],
                  ...partial,
                },
              },
            },
          },
        };
      });
    },
    []
  );

  const saveTimerToBlock = useCallback(() => {
    if (!timer) return;
    const now = Date.now();
    const totalSec =
      timer.accumulatedSec +
      (timer.running && timer.startedAtMs !== null
        ? Math.max(0, Math.floor((now - timer.startedAtMs) / 1000))
        : 0);
    const addedMin = Math.max(1, Math.round(totalSec / 60));
    setState((prev) => {
      const log = getOrCreateDailyLog(prev.dailyLogs, timer.dateKey);
      const existing = log.blocks[timer.slot];
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [timer.dateKey]: {
            ...log,
            blocks: {
              ...log.blocks,
              [timer.slot]: {
                ...existing,
                minutesLogged: existing.minutesLogged + addedMin,
              },
            },
          },
        },
      };
    });
    setTimer(null);
    showToast(`Logged ${addedMin} min to session.`, 'success');
  }, [timer, showToast]);

  const toggleMvdMode = useCallback((dateKey: string) => {
    setState((prev) => {
      const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
      const nextActive = !log.mvdActive;
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...log,
            mvdActive: nextActive,
          },
        },
      };
    });
  }, []);

  const toggleMvdCheck = useCallback((dateKey: string, taskId: string) => {
    setState((prev) => {
      const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...log,
            mvdChecks: {
              ...log.mvdChecks,
              [taskId]: !log.mvdChecks[taskId],
            },
          },
        },
      };
    });
  }, []);

  const toggleSundayCheck = useCallback(
    (dateKey: string, key: keyof DailyLog['sundayChecks']) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              sundayChecks: {
                ...log.sundayChecks,
                [key]: !log.sundayChecks[key],
              },
            },
          },
        };
      });
    },
    []
  );

  const adjustTechMinutes = useCallback(
    (dateKey: string, deltaOrExact: number, exact = false) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        const next = exact ? deltaOrExact : log.techMinutesUsed + deltaOrExact;
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              techMinutesUsed: Math.max(0, Math.round(next)),
            },
          },
        };
      });
    },
    []
  );

  const addExtraStudyMinutes = useCallback(
    (
      dateKey: string,
      bucket: keyof DailyLog['extraStudyMinutes'],
      deltaMinutes: number
    ) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              extraStudyMinutes: {
                ...log.extraStudyMinutes,
                [bucket]: Math.max(0, log.extraStudyMinutes[bucket] + deltaMinutes),
              },
            },
          },
        };
      });
    },
    []
  );

  const addPwLecture = useCallback(
    (dateKey: string, entry: Omit<PWLectureLog, 'id' | 'createdAt'>) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        const lecture: PWLectureLog = {
          ...entry,
          id: makeId('lec'),
          createdAt: new Date().toISOString(),
        };
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              pwLectures: [...log.pwLectures, lecture],
            },
          },
        };
      });
      showToast('PW lecture added to today’s desk.', 'success');
    },
    [showToast]
  );

  const togglePwLectureCheck = useCallback(
    (dateKey: string, lectureId: string, field: 'notesRevised' | 'dppSolved') => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              pwLectures: log.pwLectures.map((l) =>
                l.id === lectureId ? { ...l, [field]: !l[field] } : l
              ),
            },
          },
        };
      });
    },
    []
  );

  const deletePwLecture = useCallback((dateKey: string, lectureId: string) => {
    setState((prev) => {
      const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...log,
            pwLectures: log.pwLectures.filter((l) => l.id !== lectureId),
          },
        },
      };
    });
  }, []);

  const addChapter = useCallback(
    (entry: Omit<ChapterItem, 'id'>) => {
      setState((prev) => ({
        ...prev,
        chapters: [...prev.chapters, { ...entry, id: makeId('ch') }],
      }));
      showToast('Chapter added to syllabus.', 'success');
    },
    [showToast]
  );

  const updateChapter = useCallback((id: string, partial: Partial<ChapterItem>) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) => (ch.id === id ? { ...ch, ...partial } : ch)),
    }));
  }, []);

  const setChapterStatus = useCallback((id: string, status: ChapterStatus) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) =>
        ch.id === id
          ? {
              ...ch,
              status,
              timeBox: status === 'Done' ? undefined : ch.timeBox,
            }
          : ch
      ),
    }));
  }, []);

  const startChapterTimeBox = useCallback(
    (id: string, daysBudget?: number) => {
      setState((prev) => {
        const budget = daysBudget ?? prev.settings.defaultTimeBoxDays;
        return {
          ...prev,
          chapters: prev.chapters.map((ch) =>
            ch.id === id
              ? {
                  ...ch,
                  timeBox: {
                    daysBudget: Math.max(1, Math.min(30, budget)),
                    startDate: getTodayKey(),
                  },
                }
              : ch
          ),
        };
      });
      showToast('Chapter time-box started.', 'success');
    },
    [showToast]
  );

  const clearChapterTimeBox = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) =>
        ch.id === id ? { ...ch, timeBox: undefined } : ch
      ),
    }));
  }, []);

  const deleteChapter = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.filter((ch) => ch.id !== id),
    }));
  }, []);

  const togglePhase3Milestone = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      phase3Milestones: prev.phase3Milestones.map((m) =>
        m.id === id ? { ...m, done: !m.done } : m
      ),
    }));
  }, []);

  const addPhase3Milestone = useCallback(
    (label: string, group: string) => {
      setState((prev) => ({
        ...prev,
        phase3Milestones: [
          ...prev.phase3Milestones,
          { id: makeId('p3'), label, group: group || 'Final Sprint', done: false },
        ],
      }));
      showToast('Milestone added.', 'success');
    },
    [showToast]
  );

  const deletePhase3Milestone = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      phase3Milestones: prev.phase3Milestones.filter((m) => m.id !== id),
    }));
  }, []);

  const addTest = useCallback(
    (entry: Omit<ScheduledTest, 'id' | 'originalDate' | 'rescheduleCount'>) => {
      setState((prev) => ({
        ...prev,
        tests: [
          ...prev.tests,
          {
            ...entry,
            id: makeId('test'),
            originalDate: entry.scheduledDate,
            rescheduleCount: 0,
          },
        ],
      }));
      showToast('Test scheduled.', 'success');
    },
    [showToast]
  );

  const updateTest = useCallback((id: string, partial: Partial<ScheduledTest>) => {
    setState((prev) => ({
      ...prev,
      tests: prev.tests.map((t) => (t.id === id ? { ...t, ...partial } : t)),
    }));
  }, []);

  const rescheduleTest = useCallback(
    (id: string, newDate: string) => {
      setState((prev) => ({
        ...prev,
        tests: prev.tests.map((t) =>
          t.id === id && t.scheduledDate !== newDate
            ? {
                ...t,
                scheduledDate: newDate,
                rescheduleCount: t.rescheduleCount + 1,
              }
            : t
        ),
      }));
      showToast('Test date updated.', 'info');
    },
    [showToast]
  );

  const deleteTest = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      tests: prev.tests.filter((t) => t.id !== id),
    }));
  }, []);

  const addErrorLog = useCallback(
    (entry: Omit<ErrorLogEntry, 'id'>) => {
      setState((prev) => ({
        ...prev,
        errorLog: [{ ...entry, id: makeId('err') }, ...prev.errorLog],
      }));
      showToast('Mistake added to Error Log.', 'success');
    },
    [showToast]
  );

  const updateErrorLog = useCallback((id: string, partial: Partial<ErrorLogEntry>) => {
    setState((prev) => ({
      ...prev,
      errorLog: prev.errorLog.map((e) => (e.id === id ? { ...e, ...partial } : e)),
    }));
  }, []);

  const deleteErrorLog = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      errorLog: prev.errorLog.filter((e) => e.id !== id),
    }));
  }, []);

  const updatePhaseCard = useCallback(
    (phase: 1 | 2 | 3, partial: Partial<PhaseCardConfig>) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          phaseCards: prev.settings.phaseCards.map((card) =>
            card.phase === phase ? { ...card, ...partial } : card
          ),
        },
      }));
      showToast(`Phase ${phase} card updated.`, 'success');
    },
    [showToast]
  );

  const resetPhaseCards = useCallback(() => {
    const def = createDefaultState();
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        phaseCards: def.settings.phaseCards,
      },
    }));
    showToast('Phase cards reset to defaults.', 'info');
  }, [showToast]);

  const updateExamCard = useCallback(
    (
      id: ExamCardConfig['id'],
      partial: Partial<ExamCardConfig> & { date?: string }
    ) => {
      const { date, ...cardFields } = partial;
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          examDates: date
            ? { ...prev.settings.examDates, [id]: date }
            : prev.settings.examDates,
          examCards: prev.settings.examCards.map((card) =>
            card.id === id ? { ...card, ...cardFields } : card
          ),
        },
      }));
      showToast('Exam countdown card updated.', 'success');
    },
    [showToast]
  );

  const resetExamCards = useCallback(() => {
    const def = createDefaultState();
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        examCards: def.settings.examCards,
      },
    }));
    showToast('Exam cards reset to defaults.', 'info');
  }, [showToast]);

  const addGrillCard = useCallback(
    (entry: Omit<CustomGrillCard, 'id'>) => {
      setState((prev) => ({
        ...prev,
        customGrillCards: [
          { ...entry, id: makeId('grill') },
          ...prev.customGrillCards,
        ],
      }));
      showToast('Custom Grill card saved.', 'success');
    },
    [showToast]
  );

  const deleteGrillCard = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      customGrillCards: prev.customGrillCards.filter((c) => c.id !== id),
    }));
  }, []);

  const importJsonState = useCallback(
    (rawText: string): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(rawText);
        if (!isValidState(parsed)) {
          return {
            ok: false,
            error: 'Invalid backup file. Expected Sthira Desk JSON export.',
          };
        }
        const def = createDefaultState();
        const parsedWs = parsed.settings?.workspace;
        setState({
          ...def,
          ...parsed,
          settings: {
            ...def.settings,
            ...parsed.settings,
            theme: normalizeThemeId(parsed.settings?.theme),
            examDates: {
              ...def.settings.examDates,
              ...(parsed.settings?.examDates || {}),
            },
            mvdTasks:
              Array.isArray(parsed.settings?.mvdTasks) &&
              parsed.settings.mvdTasks.length > 0
                ? parsed.settings.mvdTasks
                : def.settings.mvdTasks,
            phaseCards:
              Array.isArray(parsed.settings?.phaseCards) &&
              parsed.settings.phaseCards.length === 3
                ? parsed.settings.phaseCards
                : def.settings.phaseCards,
            examCards:
              Array.isArray(parsed.settings?.examCards) &&
              parsed.settings.examCards.length === 3
                ? parsed.settings.examCards
                : def.settings.examCards,
            workspace: {
              ...def.settings.workspace,
              ...(parsedWs || {}),
              subjects:
                Array.isArray(parsedWs?.subjects) && parsedWs.subjects.length > 0
                  ? parsedWs.subjects
                  : def.settings.workspace.subjects,
              mistakeTypes:
                Array.isArray(parsedWs?.mistakeTypes) && parsedWs.mistakeTypes.length > 0
                  ? parsedWs.mistakeTypes
                  : def.settings.workspace.mistakeTypes,
              testTypes:
                Array.isArray(parsedWs?.testTypes) && parsedWs.testTypes.length > 0
                  ? parsedWs.testTypes
                  : def.settings.workspace.testTypes,
              blocks: {
                ...def.settings.workspace.blocks,
                ...(parsedWs?.blocks || {}),
              },
              sundayTasks: {
                ...def.settings.workspace.sundayTasks,
                ...(parsedWs?.sundayTasks || {}),
              },
            },
          },
          phase3Milestones:
            Array.isArray(parsed.phase3Milestones) && parsed.phase3Milestones.length > 0
              ? parsed.phase3Milestones
              : def.phase3Milestones,
          customGrillCards: Array.isArray(parsed.customGrillCards)
            ? parsed.customGrillCards
            : [],
        });
        showToast('Backup restored successfully.', 'success');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Could not parse JSON file.' };
      }
    },
    [showToast]
  );

  const resetAllData = useCallback(() => {
    const fresh = createDefaultState();
    setState(fresh);
    setSelectedDate(getTodayKey());
    setSundayPreviewOverride(null);
    setTimer(null);
    showToast('Workspace reset to default syllabus and settings.', 'info');
  }, [showToast]);

  const value: StudyContextValue = {
    state,
    activeTab,
    setActiveTab,
    selectedDate,
    setSelectedDate,
    sundayPreviewOverride,
    setSundayPreviewOverride,
    quickLogOpen,
    setQuickLogOpen,
    quickLogMode,
    openQuickLog,
    activeLog,
    toast,
    showToast,
    dismissToast,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
    resetTimer,
    saveTimerToBlock,
    updateSettings,
    updateWorkspace,
    updateBlockConfig,
    setTheme,
    toggleTheme,
    applyBlueprint,
    updateBlock,
    toggleMvdMode,
    toggleMvdCheck,
    toggleSundayCheck,
    adjustTechMinutes,
    addExtraStudyMinutes,
    addPwLecture,
    togglePwLectureCheck,
    deletePwLecture,
    addChapter,
    updateChapter,
    setChapterStatus,
    startChapterTimeBox,
    clearChapterTimeBox,
    deleteChapter,
    togglePhase3Milestone,
    addPhase3Milestone,
    deletePhase3Milestone,
    addTest,
    updateTest,
    rescheduleTest,
    deleteTest,
    addErrorLog,
    updateErrorLog,
    deleteErrorLog,
    updatePhaseCard,
    resetPhaseCards,
    updateExamCard,
    resetExamCards,
    addGrillCard,
    deleteGrillCard,
    importJsonState,
    resetAllData,
  };

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}

export function useStudy() {
  const ctx = useContext(StudyContext);
  if (!ctx) {
    throw new Error('useStudy must be used inside StudyProvider');
  }
  return ctx;
}
