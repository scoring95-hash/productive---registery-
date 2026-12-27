export type ThemeId = 'calm' | 'paper' | 'night' | 'cyan' | 'magenta' | 'lime';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  mode:
    | 'main · dark sky'
    | 'dark · soft orchid'
    | 'dark · fresh mint'
    | 'light · aura'
    | 'light · classic'
    | 'dark · minimal';
  description: string;
  swatches: [string, string, string]; // canvas, surface, primary
  themeColor: string;
  isSoftAura?: boolean;
  isDefault?: boolean;
}

export const MAIN_THEME_IDS: ThemeId[] = ['cyan', 'magenta', 'lime', 'calm'];

export const THEMES: ThemeMeta[] = [
  {
    id: 'cyan',
    name: 'Sky Aura',
    mode: 'main · dark sky',
    description: 'Deep black frosted glass with soft sky-blue glow for calm, optimistic focus.',
    swatches: ['#06090F', '#101622', '#38BDF8'],
    themeColor: '#06090F',
    isSoftAura: true,
    isDefault: true,
  },
  {
    id: 'magenta',
    name: 'Bloom Aura',
    mode: 'dark · soft orchid',
    description: 'Velvet black glass with uplifting soft lavender and warm horizon light.',
    swatches: ['#09070F', '#151122', '#A78BFA'],
    themeColor: '#09070F',
    isSoftAura: true,
  },
  {
    id: 'lime',
    name: 'Solace Mint',
    mode: 'dark · fresh mint',
    description: 'Obsidian black glass with gentle emerald-mint light for steady focus.',
    swatches: ['#060B09', '#101A16', '#34D399'],
    themeColor: '#060B09',
    isSoftAura: true,
  },
  {
    id: 'calm',
    name: 'Cloud White',
    mode: 'light · aura',
    description: 'Bright airy white glass with crisp blue accents for clean daytime clarity.',
    swatches: ['#F4F7FB', '#FFFFFF', '#0B6FF2'],
    themeColor: '#F4F7FB',
  },
  {
    id: 'paper',
    name: 'Pure Minimal',
    mode: 'light · classic',
    description: 'Crisp Swiss white canvas with clean dark text and zero distractions.',
    swatches: ['#FAFAFB', '#FFFFFF', '#111827'],
    themeColor: '#FAFAFB',
  },
  {
    id: 'night',
    name: 'Obsidian Air',
    mode: 'dark · minimal',
    description: 'Sleek midnight slate glass with soft sky-blue accents for calm night focus.',
    swatches: ['#0A0D14', '#121722', '#5AA9FF'],
    themeColor: '#0A0D14',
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
  return 'cyan';
}

export function isDarkTheme(id: ThemeId): boolean {
  return id !== 'calm' && id !== 'paper';
}

export function getThemeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}
