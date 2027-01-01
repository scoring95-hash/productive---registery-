import { Subject } from '../types/study';

export type CardAccent = 'primary' | 'boards' | 'jee' | 'alert';

export interface GrillQuestion {
  id: string;
  subject: Subject;
  chapter: string;
  level: string;
  question: string;
  answer: string;
  formulaCue?: string;
  isCustom?: boolean;
  reviewDueDate?: string;
}

// Intentionally empty by default so no personal syllabus or exam-specific cards
// are bundled in public deployments. Users create or import their own cards.
export const BUILTIN_GRILL_BANK: GrillQuestion[] = [];
