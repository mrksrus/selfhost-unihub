import { t } from '@/i18n';
/**
 * Looks: alternative palettes for the dark and the light theme, chosen per
 * device. The colour channels live in src/index.css under
 * `.dark[data-theme="<id>"]` and `.light[data-theme="<id>"]`; this table only
 * names them. The default of each mode is the plain `.dark` / `.light` block.
 */
export type ThemeMode = 'dark' | 'light';

export interface Theme {
  id: string;
  label: string;
  mode: ThemeMode;
  /** Why this look exists, shown under its swatch. */
  purpose: string;
  /** The accent is moved until text on it and on the page reaches this contrast (High contrast). */
  minContrast?: number;
}

export const DEFAULT_THEME = 'default';

export const THEMES: readonly Theme[] = [
  { id: 'default', label: t('Default'), mode: 'dark', purpose: t('Black page, dark grey cards.') },
  { id: 'oled', label: t('OLED black'), mode: 'dark', purpose: t('Black page, the darkest cards; most pixels stay off.') },
  { id: 'dim', label: t('Dim'), mode: 'dark', purpose: t('Soft grey, no pure black or white, for dark rooms.') },
  { id: 'contrast', label: t('High contrast'), mode: 'dark', purpose: t('Strong borders, brighter colours, thick focus outline.'), minContrast: 7 },
  { id: 'colour-safe', label: t('Colour-safe'), mode: 'dark', purpose: t('Warnings, errors and success tell apart with red-green colour blindness.') },
  { id: 'neon', label: t('Neon'), mode: 'dark', purpose: t('Deep violet with glowing edges. Just for fun.') },
  { id: 'default', label: t('Default'), mode: 'light', purpose: t('Light grey page, white surfaces.') },
  { id: 'paper', label: t('Paper'), mode: 'light', purpose: t('Warm off-white and ink for long reading.') },
  { id: 'contrast', label: t('High contrast'), mode: 'light', purpose: t('Black on white, strong borders, thick focus outline.'), minContrast: 7 },
  { id: 'colour-safe', label: t('Colour-safe'), mode: 'light', purpose: t('Warnings, errors and success tell apart with red-green colour blindness.') },
];

export const themesFor = (mode: ThemeMode) => THEMES.filter(theme => theme.mode === mode);
export const themeById = (mode: ThemeMode, id: string) => themesFor(mode).find(theme => theme.id === id) ?? themesFor(mode)[0];

// index.html reads the same keys before the first paint.
const storageKey = (mode: ThemeMode) => `unihub:theme:${mode}`;

/** The look chosen on this device for a mode; the default when none or unknown. */
export function readStoredTheme(mode: ThemeMode): string {
  try {
    return themeById(mode, localStorage.getItem(storageKey(mode)) ?? DEFAULT_THEME).id;
  } catch {
    return DEFAULT_THEME;
  }
}

export function storeTheme(mode: ThemeMode, id: string) {
  try {
    if (id === DEFAULT_THEME) localStorage.removeItem(storageKey(mode));
    else localStorage.setItem(storageKey(mode), id);
  } catch { /* Storage may be disabled. */ }
}

/** Marks the page with the mode and look so the stylesheet's `.dark`/`.light` and `[data-theme]` blocks apply. */
export function applyTheme(mode: ThemeMode, id: string) {
  const root = document.documentElement;
  // next-themes sets the same class, but only after this runs on a mode switch;
  // without it the background below would still be the previous mode's.
  root.classList.remove(mode === 'dark' ? 'light' : 'dark');
  root.classList.add(mode);
  if (id === DEFAULT_THEME) root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', id);
  // The page colour as the stylesheet resolves it for this look; the plain
  // defaults when no stylesheet is loaded (tests).
  const background = getComputedStyle(root).getPropertyValue('--background').trim();
  return background || (mode === 'dark' ? '0 0% 0%' : '220 14% 97%');
}
