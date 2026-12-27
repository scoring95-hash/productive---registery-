import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AiProposedAction,
  BlockLog,
  BlockTextConfig,
  ChapterItem,
  ChapterStatus,
  CustomGrillCard,
  DailyLog,
  ErrorLogEntry,
  ExamCardConfig,
  FeatureToggles,
  MvdTaskItem,
  NavTab,
  NavTabLabels,
  PhaseCardConfig,
  PWLectureLog,
  ScheduledTest,
  StatusLabels,
  StudyOSState,
  StudySettings,
  TrackCategory,
  WorkspaceConfig,
  YouTubeSource,
} from '../types/study';
import { createDefaultState } from '../data/defaults';
import { getThemeMeta, isDarkTheme, normalizeThemeId, ThemeId } from '../data/themes';
import { WORKSPACE_BLUEPRINTS } from '../data/blueprints';
import {
  getOrCreateDailyLog,
  getTodayKey,
  isValidState,
  loadState,
  loadTimerState,
  normalizeState,
  PersistedTimerState,
  saveState,
  saveTimerState,
} from '../utils/storage';

export type TimerSlotKey = 'block1' | 'block2' | 'gym' | 'block3';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'warning' | 'success';
  action?: ToastAction;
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
  showToast: (
    text: string,
    tone?: 'info' | 'warning' | 'success',
    action?: ToastAction
  ) => void;
  dismissToast: () => void;
  storageWarning: string | null;

  // Timer
  timer: PersistedTimerState | null;
  timerElapsedSec: number;
  startTimer: (slot: TimerSlotKey) => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  saveTimerToBlock: () => void;

  // Settings & Workspace
  updateSettings: (partial: Partial<StudySettings>) => void;
  updateWorkspace: (partial: Partial<WorkspaceConfig>) => void;
  updateFeatures: (partial: Partial<FeatureToggles>) => void;
  updateNavLabels: (partial: Partial<NavTabLabels>) => void;
  updateStatusLabels: (partial: Partial<StatusLabels>) => void;
  updateBlockTrack: (slot: 'block1' | 'block2' | 'block3', track: TrackCategory) => void;
  updateBlockConfig: (slot: TimerSlotKey, partial: Partial<BlockTextConfig>) => void;
  setTheme: (theme: ThemeId) => void;
  toggleTheme: () => void;
  applyBlueprint: (blueprintId: string) => void;

  // Daily blocks & modes
  updateBlock: (dateKey: string, slot: TimerSlotKey, partial: Partial<BlockLog>) => void;
  toggleMvdMode: (dateKey: string) => void;
  toggleMvdCheck: (dateKey: string, taskId: string) => void;
  updateMvdTask: (id: string, partial: Partial<MvdTaskItem>) => void;
  toggleSundayCheck: (dateKey: string, key: keyof DailyLog['sundayChecks']) => void;
  adjustTechMinutes: (dateKey: string, deltaOrExact: number, exact?: boolean) => void;
  addExtraStudyMinutes: (
    dateKey: string,
    bucket: keyof DailyLog['extraStudyMinutes'],
    deltaMinutes: number
  ) => void;

  // Sessions / Lectures
  addPwLecture: (dateKey: string, entry: Omit<PWLectureLog, 'id' | 'createdAt'>) => void;
  togglePwLectureCheck: (
    dateKey: string,
    lectureId: string,
    field: 'notesRevised' | 'dppSolved'
  ) => void;
  deletePwLecture: (dateKey: string, lectureId: string) => void;

  // Chapters / Roadmap Items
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

  // Tests / Checkpoints
  addTest: (entry: Omit<ScheduledTest, 'id' | 'originalDate' | 'rescheduleCount'>) => void;
  updateTest: (id: string, partial: Partial<ScheduledTest>) => void;
  rescheduleTest: (id: string, newDate: string) => void;
  deleteTest: (id: string) => void;

  // Error / Lessons Log
  addErrorLog: (entry: Omit<ErrorLogEntry, 'id'>) => void;
  updateErrorLog: (id: string, partial: Partial<ErrorLogEntry>) => void;
  deleteErrorLog: (id: string) => void;

  // Customizable Phase & Countdown cards
  updatePhaseCard: (phase: 1 | 2 | 3, partial: Partial<PhaseCardConfig>) => void;
  resetPhaseCards: () => void;
  updateExamCard: (
    id: ExamCardConfig['id'],
    partial: Partial<ExamCardConfig> & { date?: string }
  ) => void;
  resetExamCards: () => void;

  // Grill Me / Recall custom cards
  addGrillCard: (entry: Omit<CustomGrillCard, 'id'>) => void;
  updateGrillCard: (id: string, partial: Partial<CustomGrillCard>) => void;
  deleteGrillCard: (id: string) => void;

  // YouTube Study Library & Freefall AI Action Runner
  addYouTubeSource: (entry: Omit<YouTubeSource, 'id' | 'createdAt'>) => void;
  updateYouTubeSource: (id: string, partial: Partial<YouTubeSource>) => void;
  toggleYouTubeWatched: (id: string) => void;
  deleteYouTubeSource: (id: string) => void;
  applyProposedAction: (action: AiProposedAction) => { ok: boolean; message: string };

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
  const [selectedDate, setSelectedDateRaw] = useState<string>(() => getTodayKey());
  const [sundayPreviewOverride, setSundayPreviewOverride] = useState<boolean | null>(null);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogMode, setQuickLogMode] = useState<'lecture' | 'error'>('lecture');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  const [timer, setTimer] = useState<PersistedTimerState | null>(() => loadTimerState());
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const latestStateRef = useRef<StudyOSState>(state);
  latestStateRef.current = state;

  // Clear Sunday preview override when switching dates so weekday caps aren't skewed
  const setSelectedDate = useCallback((dateKey: string) => {
    setSelectedDateRaw(dateKey);
    setSundayPreviewOverride(null);
  }, []);

  // Sync data-theme, dark mode class, and theme-color meta on <html>
  useEffect(() => {
    const root = document.documentElement;
    const themeId = normalizeThemeId(state.settings.theme);
    const meta = getThemeMeta(themeId);
    root.setAttribute('data-theme', themeId);
    if (isDarkTheme(themeId)) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTag = document.querySelector('meta[name="theme-color"]');
    if (metaTag) {
      metaTag.setAttribute('content', meta.themeColor);
    }
  }, [state.settings.theme]);

  // Keep browser document.title synced with custom app name & subtitle
  useEffect(() => {
    const appName = state.settings.workspace.appName || 'Productive Registry';
    const sub = state.settings.workspace.subtitle;
    document.title = sub ? `${appName} — ${sub}` : appName;
  }, [state.settings.workspace.appName, state.settings.workspace.subtitle]);

  // Persist state to localStorage with brief debounce + flush on pagehide
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const res = saveState(state);
      if (!res.ok) {
        setStorageWarning(res.error || 'Could not save changes to browser storage.');
      } else {
        setStorageWarning(null);
      }
    }, 150);
    return () => window.clearTimeout(timeout);
  }, [state]);

  useEffect(() => {
    const flush = () => {
      saveState(latestStateRef.current);
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  // Persist active timer state across reloads
  useEffect(() => {
    saveTimerState(timer);
  }, [timer]);

  // Date.now()-anchored timer tick
  useEffect(() => {
    if (!timer || !timer.running) return;
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer?.running, timer?.slot, timer?.dateKey]);

  // Auto-dismiss toast (longer when an Undo action is present)
  useEffect(() => {
    if (!toast) return;
    const duration = toast.action ? 5200 : 3200;
    const id = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(id);
  }, [toast?.id]);

  // Keyboard shortcut: Cmd/Ctrl + K opens Quick Log
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickLogMode('lecture');
        setQuickLogOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const showToast = useCallback(
    (
      text: string,
      tone: 'info' | 'warning' | 'success' = 'info',
      action?: ToastAction
    ) => {
      setToast({ id: makeId('toast'), text, tone, action });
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
        if (prev) {
          const prevSec =
            prev.accumulatedSec +
            (prev.running && prev.startedAtMs !== null
              ? Math.max(0, Math.floor((now - prev.startedAtMs) / 1000))
              : 0);
          if (prevSec >= 30) {
            const savedMin = Math.max(1, Math.round(prevSec / 60));
            setState((cur) => {
              const log = getOrCreateDailyLog(cur.dailyLogs, prev.dateKey);
              const existing = log.blocks[prev.slot];
              return {
                ...cur,
                dailyLogs: {
                  ...cur.dailyLogs,
                  [prev.dateKey]: {
                    ...log,
                    blocks: {
                      ...log.blocks,
                      [prev.slot]: {
                        ...existing,
                        minutesLogged: existing.minutesLogged + savedMin,
                      },
                    },
                  },
                },
              };
            });
            showToast(`Auto-saved ${savedMin} min from previous timer.`, 'info');
          }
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
    [selectedDate, showToast]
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

  const saveTimerToBlock = useCallback(() => {
    if (!timer) return;
    const now = Date.now();
    const totalSec =
      timer.accumulatedSec +
      (timer.running && timer.startedAtMs !== null
        ? Math.max(0, Math.floor((now - timer.startedAtMs) / 1000))
        : 0);
    if (totalSec < 10) {
      setTimer(null);
      showToast('Timer was under 10 seconds — nothing logged.', 'info');
      return;
    }
    const addedMin = Math.max(1, Math.round(totalSec / 60));
    const slotLabel =
      latestStateRef.current.settings.workspace.blocks[timer.slot]?.title || timer.slot;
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
    showToast(`Logged ${addedMin} min to ${slotLabel}.`, 'success');
  }, [timer, showToast]);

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
    setState((prev) => {
      const cur = normalizeThemeId(prev.settings.theme);
      return {
        ...prev,
        settings: {
          ...prev.settings,
          theme: isDarkTheme(cur) ? 'calm' : 'night',
        },
      };
    });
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

  const updateFeatures = useCallback((partial: Partial<FeatureToggles>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        workspace: {
          ...prev.settings.workspace,
          features: {
            ...prev.settings.workspace.features,
            ...partial,
          },
        },
      },
    }));
  }, []);

  const updateNavLabels = useCallback((partial: Partial<NavTabLabels>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        workspace: {
          ...prev.settings.workspace,
          navLabels: {
            ...prev.settings.workspace.navLabels,
            ...partial,
          },
        },
      },
    }));
  }, []);

  const updateStatusLabels = useCallback((partial: Partial<StatusLabels>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        workspace: {
          ...prev.settings.workspace,
          statusLabels: {
            ...prev.settings.workspace.statusLabels,
            ...partial,
          },
        },
      },
    }));
  }, []);

  const updateBlockTrack = useCallback(
    (slot: 'block1' | 'block2' | 'block3', track: TrackCategory) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          workspace: {
            ...prev.settings.workspace,
            blockTracks: {
              ...prev.settings.workspace.blockTracks,
              [slot]: track,
            },
          },
        },
      }));
    },
    []
  );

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
      const next = normalizeState(bp.build());
      setState((prev) => ({
        ...next,
        settings: {
          ...next.settings,
          theme: normalizeThemeId(prev.settings.theme),
          studentName: prev.settings.studentName || next.settings.studentName,
        },
      }));
      setSelectedDateRaw(getTodayKey());
      setSundayPreviewOverride(null);
      setTimer(null);
      showToast(`Loaded profile: ${bp.name}`, 'success');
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

  const toggleMvdMode = useCallback((dateKey: string) => {
    setState((prev) => {
      const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...log,
            mvdActive: !log.mvdActive,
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

  const updateMvdTask = useCallback((id: string, partial: Partial<MvdTaskItem>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        mvdTasks: prev.settings.mvdTasks.map((t) =>
          t.id === id ? { ...t, ...partial } : t
        ),
      },
    }));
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
      const singular = latestStateRef.current.settings.workspace.sessionSingular;
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        const lecture: PWLectureLog = {
          ...entry,
          id: makeId('ses'),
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
      showToast(`${singular} logged to today’s desk.`, 'success');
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

  const deletePwLecture = useCallback(
    (dateKey: string, lectureId: string) => {
      const existing = latestStateRef.current.dailyLogs[dateKey]?.pwLectures.find(
        (l) => l.id === lectureId
      );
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
      if (existing) {
        showToast(`Removed "${existing.chapter}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
              if (log.pwLectures.some((l) => l.id === existing.id)) return prev;
              return {
                ...prev,
                dailyLogs: {
                  ...prev.dailyLogs,
                  [dateKey]: {
                    ...log,
                    pwLectures: [...log.pwLectures, existing],
                  },
                },
              };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addChapter = useCallback(
    (entry: Omit<ChapterItem, 'id'>) => {
      setState((prev) => ({
        ...prev,
        chapters: [
          ...prev.chapters,
          {
            ...entry,
            isBridge: entry.classLevel === 11 ? Boolean(entry.isBridge) : false,
            id: makeId('item'),
          },
        ],
      }));
      showToast('Item added to roadmap.', 'success');
    },
    [showToast]
  );

  const updateChapter = useCallback((id: string, partial: Partial<ChapterItem>) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) => {
        if (ch.id !== id) return ch;
        const nextLevel = partial.classLevel ?? ch.classLevel;
        return {
          ...ch,
          ...partial,
          isBridge:
            nextLevel === 11 ? (partial.isBridge ?? ch.isBridge) : false,
        };
      }),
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
                    daysBudget: Math.max(1, Math.min(60, budget)),
                    startDate: getTodayKey(),
                  },
                }
              : ch
          ),
        };
      });
      showToast('Time-box started.', 'success');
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

  const deleteChapter = useCallback(
    (id: string) => {
      const idx = latestStateRef.current.chapters.findIndex((c) => c.id === id);
      const removed = idx >= 0 ? latestStateRef.current.chapters[idx] : undefined;
      setState((prev) => ({
        ...prev,
        chapters: prev.chapters.filter((ch) => ch.id !== id),
      }));
      if (removed) {
        showToast(`Deleted "${removed.title}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.chapters.some((c) => c.id === removed.id)) return prev;
              const copy = [...prev.chapters];
              copy.splice(Math.min(idx, copy.length), 0, removed);
              return { ...prev, chapters: copy };
            });
          },
        });
      }
    },
    [showToast]
  );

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

  const deletePhase3Milestone = useCallback(
    (id: string) => {
      const removed = latestStateRef.current.phase3Milestones.find((m) => m.id === id);
      setState((prev) => ({
        ...prev,
        phase3Milestones: prev.phase3Milestones.filter((m) => m.id !== id),
      }));
      if (removed) {
        showToast(`Removed "${removed.label}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.phase3Milestones.some((m) => m.id === removed.id)) return prev;
              return {
                ...prev,
                phase3Milestones: [...prev.phase3Milestones, removed],
              };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addTest = useCallback(
    (entry: Omit<ScheduledTest, 'id' | 'originalDate' | 'rescheduleCount'>) => {
      const label = latestStateRef.current.settings.workspace.milestoneLabel;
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
      showToast(`${label} scheduled.`, 'success');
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
      showToast('Date updated.', 'info');
    },
    [showToast]
  );

  const deleteTest = useCallback(
    (id: string) => {
      const removed = latestStateRef.current.tests.find((t) => t.id === id);
      setState((prev) => ({
        ...prev,
        tests: prev.tests.filter((t) => t.id !== id),
      }));
      if (removed) {
        showToast(`Deleted "${removed.title}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.tests.some((t) => t.id === removed.id)) return prev;
              return { ...prev, tests: [...prev.tests, removed] };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addErrorLog = useCallback(
    (entry: Omit<ErrorLogEntry, 'id'>) => {
      const logName = latestStateRef.current.settings.workspace.errorLogTitle;
      setState((prev) => ({
        ...prev,
        errorLog: [{ ...entry, id: makeId('err') }, ...prev.errorLog],
      }));
      showToast(`Added to ${logName}.`, 'success');
    },
    [showToast]
  );

  const updateErrorLog = useCallback((id: string, partial: Partial<ErrorLogEntry>) => {
    setState((prev) => ({
      ...prev,
      errorLog: prev.errorLog.map((e) => (e.id === id ? { ...e, ...partial } : e)),
    }));
  }, []);

  const deleteErrorLog = useCallback(
    (id: string) => {
      const idx = latestStateRef.current.errorLog.findIndex((e) => e.id === id);
      const removed = idx >= 0 ? latestStateRef.current.errorLog[idx] : undefined;
      setState((prev) => ({
        ...prev,
        errorLog: prev.errorLog.filter((e) => e.id !== id),
      }));
      if (removed) {
        showToast('Entry removed.', 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.errorLog.some((e) => e.id === removed.id)) return prev;
              const copy = [...prev.errorLog];
              copy.splice(Math.min(idx, copy.length), 0, removed);
              return { ...prev, errorLog: copy };
            });
          },
        });
      }
    },
    [showToast]
  );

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
          examDates:
            date !== undefined
              ? { ...prev.settings.examDates, [id]: date }
              : prev.settings.examDates,
          examCards: prev.settings.examCards.map((card) =>
            card.id === id ? { ...card, ...cardFields } : card
          ),
        },
      }));
      showToast('Countdown card updated.', 'success');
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
    showToast('Countdown cards reset to defaults.', 'info');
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
      showToast('Custom recall card saved.', 'success');
    },
    [showToast]
  );

  const updateGrillCard = useCallback(
    (id: string, partial: Partial<CustomGrillCard>) => {
      setState((prev) => ({
        ...prev,
        customGrillCards: prev.customGrillCards.map((c) =>
          c.id === id ? { ...c, ...partial } : c
        ),
      }));
      showToast('Card updated.', 'success');
    },
    [showToast]
  );

  const deleteGrillCard = useCallback(
    (id: string) => {
      const idx = latestStateRef.current.customGrillCards.findIndex((c) => c.id === id);
      const removed = idx >= 0 ? latestStateRef.current.customGrillCards[idx] : undefined;
      setState((prev) => ({
        ...prev,
        customGrillCards: prev.customGrillCards.filter((c) => c.id !== id),
      }));
      if (removed) {
        showToast('Custom card deleted.', 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.customGrillCards.some((c) => c.id === removed.id)) return prev;
              const copy = [...prev.customGrillCards];
              copy.splice(Math.min(idx, copy.length), 0, removed);
              return { ...prev, customGrillCards: copy };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addYouTubeSource = useCallback(
    (entry: Omit<YouTubeSource, 'id' | 'createdAt'>) => {
      const item: YouTubeSource = {
        ...entry,
        id: makeId('yt'),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => {
        const list = prev.youtubeSources ?? [];
        const existingIdx = list.findIndex((x) => x.videoId === item.videoId);
        if (existingIdx >= 0) {
          const updated = [...list];
          updated[existingIdx] = { ...updated[existingIdx], ...entry };
          return { ...prev, youtubeSources: updated };
        }
        return { ...prev, youtubeSources: [item, ...list] };
      });
      showToast('Saved to YouTube Study Library.', 'success');
    },
    [showToast]
  );

  const updateYouTubeSource = useCallback(
    (id: string, partial: Partial<YouTubeSource>) => {
      setState((prev) => ({
        ...prev,
        youtubeSources: (prev.youtubeSources ?? []).map((x) =>
          x.id === id ? { ...x, ...partial } : x
        ),
      }));
    },
    []
  );

  const toggleYouTubeWatched = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      youtubeSources: (prev.youtubeSources ?? []).map((x) =>
        x.id === id ? { ...x, watched: !x.watched } : x
      ),
    }));
  }, []);

  const deleteYouTubeSource = useCallback(
    (id: string) => {
      const list = latestStateRef.current.youtubeSources ?? [];
      const removed = list.find((x) => x.id === id);
      setState((prev) => ({
        ...prev,
        youtubeSources: (prev.youtubeSources ?? []).filter((x) => x.id !== id),
      }));
      if (removed) {
        showToast('Removed video from library.', 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              const cur = prev.youtubeSources ?? [];
              if (cur.some((x) => x.id === removed.id)) return prev;
              return { ...prev, youtubeSources: [removed, ...cur] };
            });
          },
        });
      }
    },
    [showToast]
  );

  const applyProposedAction = useCallback(
    (action: AiProposedAction): { ok: boolean; message: string } => {
      const curState = latestStateRef.current;
      const defaultSubject = curState.settings.workspace.subjects[0] || 'General';
      const defaultLevel = curState.settings.workspace.grillLevels[0] || 'Core';
      const defaultMistake = curState.settings.workspace.mistakeTypes[0] || 'Conceptual';
      const defaultTestType = curState.settings.workspace.testTypes[0] || 'Mock';
      const args = action.args || {};
      const dateKey = selectedDate || getTodayKey();

      switch (action.name) {
        case 'logStudySession': {
          const subject = typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : defaultSubject;
          const chapter = typeof args.chapter === 'string' && args.chapter.trim() ? args.chapter.trim() : 'General';
          const topic = typeof args.topic === 'string' && args.topic.trim() ? args.topic.trim() : chapter;
          const durationMin = Math.max(5, Math.min(600, Number(args.durationMin) || 60));
          const trackRaw = args.track;
          const track: TrackCategory =
            trackRaw === 'bridgeOrBacklog' || trackRaw === 'langPe' ? trackRaw : 'main12';
          const entry: PWLectureLog = {
            id: makeId('pw'),
            subject,
            chapter,
            topic,
            durationMin,
            track,
            notesRevised: Boolean(args.notesRevised),
            dppSolved: Boolean(args.dppSolved),
            createdAt: new Date().toISOString(),
          };
          setState((prev) => {
            const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
            return {
              ...prev,
              dailyLogs: {
                ...prev.dailyLogs,
                [dateKey]: { ...log, pwLectures: [entry, ...log.pwLectures] },
              },
            };
          });
          showToast(`Logged ${durationMin}m ${subject} session.`, 'success');
          return { ok: true, message: `Logged ${durationMin}m session in ${subject}.` };
        }
        case 'addChapterItem': {
          const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'New Topic';
          const subject = typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : defaultSubject;
          const statusRaw = args.status;
          const status: ChapterStatus =
            statusRaw === 'Done' ||
            statusRaw === 'Needs Practice' ||
            statusRaw === 'Priority Pending' ||
            statusRaw === 'Backlog'
              ? statusRaw
              : 'Priority Pending';
          const classLevel: 11 | 12 = Number(args.classLevel) === 11 ? 11 : 12;
          const item: ChapterItem = {
            id: makeId('ch'),
            subject,
            classLevel,
            title,
            status,
            isBridge: classLevel === 11 ? Boolean(args.isBridge ?? true) : false,
            highRoi: Boolean(args.highRoi),
          };
          setState((prev) => ({ ...prev, chapters: [item, ...prev.chapters] }));
          showToast(`Added "${title}" to roadmap.`, 'success');
          return { ok: true, message: `Added "${title}" (${subject}).` };
        }
        case 'addErrorLogEntry': {
          const entry: ErrorLogEntry = {
            id: makeId('err'),
            date: dateKey,
            subject: typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : defaultSubject,
            chapter: typeof args.chapter === 'string' && args.chapter.trim() ? args.chapter.trim() : 'General',
            summary: typeof args.summary === 'string' && args.summary.trim() ? args.summary.trim() : 'Logged mistake',
            mistakeType:
              typeof args.mistakeType === 'string' && args.mistakeType.trim()
                ? args.mistakeType.trim()
                : defaultMistake,
            takeaway:
              typeof args.takeaway === 'string' && args.takeaway.trim()
                ? args.takeaway.trim()
                : 'Review before next test.',
            status: 'Revisit',
          };
          setState((prev) => ({ ...prev, errorLog: [entry, ...prev.errorLog] }));
          showToast('Added entry to Error Log.', 'success');
          return { ok: true, message: 'Added entry to Error Log.' };
        }
        case 'addGrillCard': {
          const card: CustomGrillCard = {
            id: makeId('gr'),
            subject: typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : defaultSubject,
            chapter: typeof args.chapter === 'string' && args.chapter.trim() ? args.chapter.trim() : 'General',
            level: typeof args.level === 'string' && args.level.trim() ? args.level.trim() : defaultLevel,
            question: typeof args.question === 'string' ? args.question.trim() : 'Recall question',
            answer: typeof args.answer === 'string' ? args.answer.trim() : 'Answer',
            formulaCue: typeof args.formulaCue === 'string' && args.formulaCue.trim() ? args.formulaCue.trim() : undefined,
          };
          setState((prev) => ({
            ...prev,
            customGrillCards: [card, ...prev.customGrillCards],
          }));
          showToast('Added flashcard to Grill Me.', 'success');
          return { ok: true, message: 'Added flashcard to Grill Me.' };
        }
        case 'addScheduledTest': {
          const dateStr =
            typeof args.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.scheduledDate)
              ? args.scheduledDate
              : getTodayKey();
          const test: ScheduledTest = {
            id: makeId('test'),
            title: typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Checkpoint Test',
            type: typeof args.type === 'string' && args.type.trim() ? args.type.trim() : defaultTestType,
            scope: typeof args.scope === 'string' && args.scope.trim() ? args.scope.trim() : 'Selected topics',
            originalDate: dateStr,
            scheduledDate: dateStr,
            rescheduleCount: 0,
            status: 'Upcoming',
          };
          setState((prev) => ({ ...prev, tests: [...prev.tests, test] }));
          showToast(`Scheduled "${test.title}" for ${dateStr}.`, 'success');
          return { ok: true, message: `Scheduled "${test.title}".` };
        }
        case 'setMvdMode': {
          const enabled = Boolean(args.enabled);
          setState((prev) => {
            const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
            return {
              ...prev,
              dailyLogs: {
                ...prev.dailyLogs,
                [dateKey]: { ...log, mvdActive: enabled },
              },
            };
          });
          showToast(enabled ? 'MVD mode turned on.' : 'Returned to normal 3-block day.', 'info');
          return { ok: true, message: enabled ? 'MVD mode enabled.' : 'MVD mode disabled.' };
        }
        case 'logTechMinutes': {
          const minutes = Math.max(0, Math.round(Number(args.minutes) || 0));
          const exact = args.mode === 'set';
          setState((prev) => {
            const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
            const nextVal = exact ? minutes : Math.max(0, log.techMinutesUsed + minutes);
            return {
              ...prev,
              dailyLogs: {
                ...prev.dailyLogs,
                [dateKey]: { ...log, techMinutesUsed: nextVal },
              },
            };
          });
          showToast('Updated daily Tech & AI time.', 'success');
          return { ok: true, message: 'Updated daily Tech & AI time.' };
        }
        default:
          return { ok: false, message: `Unknown action: ${String(action.name)}` };
      }
    },
    [selectedDate, showToast]
  );

  const importJsonState = useCallback(
    (rawText: string): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(rawText);
        if (!isValidState(parsed)) {
          return {
            ok: false,
            error: 'Invalid backup file. Expected a Productive Registry JSON export.',
          };
        }
        setState(normalizeState(parsed));
        setSelectedDateRaw(getTodayKey());
        setSundayPreviewOverride(null);
        setTimer(null);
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
    setSelectedDateRaw(getTodayKey());
    setSundayPreviewOverride(null);
    setTimer(null);
    showToast('Workspace reset to defaults.', 'info');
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
    storageWarning,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
    resetTimer,
    saveTimerToBlock,
    updateSettings,
    updateWorkspace,
    updateFeatures,
    updateNavLabels,
    updateStatusLabels,
    updateBlockTrack,
    updateBlockConfig,
    setTheme,
    toggleTheme,
    applyBlueprint,
    updateBlock,
    toggleMvdMode,
    toggleMvdCheck,
    updateMvdTask,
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
    updateGrillCard,
    deleteGrillCard,
    addYouTubeSource,
    updateYouTubeSource,
    toggleYouTubeWatched,
    deleteYouTubeSource,
    applyProposedAction,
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
