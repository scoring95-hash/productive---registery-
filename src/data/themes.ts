export type ThemeId = 'paper' | 'night' | 'cyan' | 'magenta' | 'lime';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  mode: 'minimal · light' | 'minimal · dark' | 'neon ai · dark';
  description: string;
  swatches: [string, string, string]; // canvas, surface, primary
  themeColor: string;
  isNeon?: boolean;
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'paper',
    name: 'Minimal Paper',
    mode: 'minimal · light',
    description: 'Clean soft-rounded alabaster canvas with crisp graphite ink.',
    swatches: ['#FAFAFA', '#FFFFFF', '#18181B'],
    themeColor: '#FAFAFA',
  },
  {
    id: 'night',
    name: 'Minimal Obsidian',
    mode: 'minimal · dark',
    description: 'Soft-rounded matte charcoal with calm monochrome contrast.',
    swatches: ['#0E0E10', '#161619', '#F4F4F5'],
    themeColor: '#0E0E10',
  },
  {
    id: 'cyan',
    name: 'Neural Cyan',
    mode: 'neon ai · dark',
    description: 'Sharp void-steel HUD lit by electric cyan telemetry.',
    swatches: ['#030813', '#071326', '#00f3ff'],
    themeColor: '#030813',
    isNeon: true,
  },
  {
    id: 'magenta',
    name: 'Synthetic Pulse',
    mode: 'neon ai · dark',
    description: 'Sharp AI cockpit with plasma magenta and hyper-violet.',
    swatches: ['#090410', '#140B21', '#FF2BD6'],
    themeColor: '#090410',
    isNeon: true,
  },
  {
    id: 'lime',
    name: 'Mecha Lime',
    mode: 'neon ai · dark',
    description: 'Sharp autonomous terminal HUD with phosphor lime precision.',
    swatches: ['#050A06', '#0D170F', '#B6FF00'],
    themeColor: '#050A06',
    isNeon: true,
  },
];

export function normalizeThemeId(value: unknown): ThemeId {
  if (value === 'dark') return 'night';
  if (value === 'light') return 'paper';
  if (value === 'harbor') return 'cyan';
  if (value === 'parchment') return 'magenta';
  if (value === 'sage') return 'lime';
  if (
    value === 'paper' ||
    value === 'night' ||
    value === 'cyan' ||
    value === 'magenta' ||
    value === 'lime'
  ) {
    return value;
  }
  return 'cyan';
}

export function isDarkTheme(id: ThemeId): boolean {
  return id !== 'paper';
}

export function getThemeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((t) => t.id === id) || THEMES[2];
}
