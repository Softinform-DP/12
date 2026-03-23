import { createI18n } from 'vue-i18n';
import uk from './locales/uk';
import ru from './locales/ru';
import kk from './locales/kk';
import en from './locales/en';

export type SupportedLocale = 'uk' | 'ru' | 'kk' | 'en';

export const SUPPORTED_LOCALES: { code: SupportedLocale; name: string }[] = [
  { code: 'uk', name: 'Українська' },
  { code: 'ru', name: 'Русский' },
  { code: 'kk', name: 'Қазақша' },
  { code: 'en', name: 'English' },
];

function detectLocale(): SupportedLocale {
  try {
    const lang = navigator.language || '';
    if (lang.startsWith('kk')) return 'kk';
    if (lang.startsWith('ru')) return 'ru';
    if (lang.startsWith('en')) return 'en';
  } catch { /* SSR or test env */ }
  return 'uk';
}

export const i18n = createI18n({
  legacy: false,
  locale: detectLocale(),
  fallbackLocale: 'uk',
  messages: {
    uk,
    ru,
    kk,
    en,
  },
});
