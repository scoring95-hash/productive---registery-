export type ThemeId = 'calm' | 'paper' | 'night' | 'cyan' | 'magenta' | 'lime';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  mode:
    | 'main · monochrome'
    | 'light · pure white'
    | 'dark · soft charcoal'
    | 'light · cool slate'
    | 'light · soft lavender'
    | 'light · calm mint';
  description: string;
  swatches: [string, string, string]; // canvas, surface, primary
  themeColor: string;
  isSoftAura?: boolean;
  isDefault?: boolean;
}

export const MAIN_THEME_IDS: ThemeId[] = ['calm', 'night'];

export const THEMES: ThemeMeta[] = [
  {
    id: 'calm',
    name: 'Minimal Studio',
    mode: 'main · monochrome',
    description: 'Soft gray canvas, crisp white cards, and matte charcoal-black highlights.',
    swatches: ['#EBEBED', '#FFFFFF', '#1D1D1F'],
    themeColor: '#EBEBED',
    isDefault: true,
  },
  {
    id: 'paper',
    name: 'Pure White',
    mode: 'light · pure white',
    description: 'Ultra-light gallery background with subtle hairline dividers and pure black type.',
    swatches: ['#F7F7F8', '#FFFFFF', '#141416'],
    themeColor: '#F7F7F8',
  },
  {
    id: 'night',
    name: 'Soft Charcoal',
    mode: 'dark · soft charcoal',
    description: 'Quiet matte dark twin with soft contrast for effortless evening focus.',
    swatches: ['#111113', '#1A1A1D', '#F4F4F5'],
    themeColor: '#111113',
  },
  {
    id: 'cyan',
    name: 'Sky Minimal',
    mode: 'light · cool slate',
    description: 'Cool whisper-gray canvas paired with understated deep slate-blue accents.',
    swatches: ['#ECEFF3', '#FFFFFF', '#1E3A5F'],
    themeColor: '#ECEFF3',
  },
  {
    id: 'magenta',
    name: 'Lavender Minimal',
    mode: 'light · soft lavender',
    description: 'Soft neutral canvas with calm plum-slate highlights and crisp readability.',
    swatches: ['#EFEEF2', '#FFFFFF', '#3F345C'],
    themeColor: '#EFEEF2',
  },
  {
    id: 'lime',
    name: 'Mint Minimal',
    mode: 'light · calm mint',
    description: 'Muted mist canvas with quiet pine-slate tones for steady everyday focus.',
    swatches: ['#ECF0EE', '#FFFFFF', '#1F4A3D'],
    themeColor: '#ECF0EE',
  },
];

export function normalizeThemeId(value: unknown): ThemeId {
  if (value === 'dark') return 'night';
  if (value === 'light') return 'paper';
  if (value === 'harbor') return 'cyan';
  if (value === 'parchment') return 'magenta';
  if (value === 'sage') return 'lime';
  if (
    value === 'calm' ||
    value === 'paper' ||
    value === 'night' ||
    value === 'cyan' ||
    value === 'magenta' ||
    value === 'lime'
  ) {
    return value;
  }
  return 'calm';
}

export function isDarkTheme(id: ThemeId): boolean {
  return id === 'night';
}

export function getThemeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}
