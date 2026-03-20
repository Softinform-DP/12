import { createI18n } from 'vue-i18n';
import uk from './locales/uk';
import ru from './locales/ru';
import kk from './locales/kk';

export type SupportedLocale = 'uk' | 'ru' | 'kk';

export const SUPPORTED_LOCALES: { code: SupportedLocale; name: string }[] = [
  { code: 'uk', name: 'Українська' },
  { code: 'ru', name: 'Русский' },
  { code: 'kk', name: 'Қазақша' },
];

function detectLocale(): SupportedLocale {
  try {
    const lang = navigator.language || '';
    if (lang.startsWith('kk')) return 'kk';
    if (lang.startsWith('ru')) return 'ru';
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
  },
});
