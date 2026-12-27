import type { Language } from '@/i18n';

// Help's pictures: public/help-pictures/<lang>/<name>.<mode>-<look>.webp, one file per look of the app.
// Not under /help: a folder of that name would answer the address /help with the server's 403.
// The build lists them as __HELP_PICTURES__ (scripts/help-pictures.mts); only the Help page loads this.

export const LOOKS = ['light-default', 'light-paper', 'light-contrast', 'light-colour-safe', 'dark-default', 'dark-oled', 'dark-dim', 'dark-contrast', 'dark-colour-safe', 'dark-neon'] as const;

/**
 * A picture's file for the language, mode and look, with the size it is shown
 * at (it is recorded at double density). A look without a file falls back to
 * the mode's default, a language without one to English.
 */
export function pictureFor(name: string, language: Language, mode: 'light' | 'dark', look: string, pictures = __HELP_PICTURES__) {
  for (const lang of language === 'en' ? ['en'] : [language, 'en']) {
    const picture = pictures[lang]?.[name];
    const file = picture && [`${mode}-${look}`, `${mode}-default`].find(candidate => picture.looks.includes(candidate));
    if (picture && file) return { src: `/help-pictures/${lang}/${name}.${file}.webp`, width: picture.w / 2, height: picture.h / 2 };
  }
  return null;
}
