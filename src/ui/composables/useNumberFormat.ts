import { computed } from 'vue';
import { useSettingsStore } from '../stores/useSettingsStore';

const LOCALE_MAP: Record<string, string> = {
  'uk': 'uk-UA',
  'kk': 'kk-KZ',
  'en': 'en-US',
};

const CURRENCY_MAP: Record<string, string> = {
  'UA': 'UAH',
  'KZ': 'KZT',
};

const CURRENCY_SYMBOL_MAP: Record<string, string> = {
  'UA': '₴',
  'KZ': '₸',
};

const OVERRIDE_CURRENCY: Record<string, { code: string; symbol: string }> = {
  'USD': { code: 'USD', symbol: '$' },
  'EUR': { code: 'EUR', symbol: '€' },
};

// Memoized formatter cache — avoids creating Intl.NumberFormat on every call
const formatterCache = new Map<string, Intl.NumberFormat>();

function getFormatter(locale: string, decimals: number): Intl.NumberFormat {
  const key = `${locale}:${decimals}`;
  let fmt = formatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatterCache.set(key, fmt);
  }
  return fmt;
}

/**
 * Composable for locale-aware number and currency formatting.
 */
export function useNumberFormat() {
  const settings = useSettingsStore();

  const locale = computed(() => LOCALE_MAP[settings.language] ?? 'uk-UA');

  function formatNumber(value: number, decimals = 2): string {
    return getFormatter(locale.value, decimals).format(value);
  }

  function formatWeight(tonnes: number): string {
    return formatNumber(tonnes, 3) + ' т';
  }

  function formatMoney(amount: number): string {
    return formatNumber(amount, 2) + (currencySymbol.value ? ` ${currencySymbol.value}` : '');
  }

  function formatPercent(value: number): string {
    return formatNumber(value, 2) + '%';
  }

  const currencySymbol = computed(() => {
    const override = OVERRIDE_CURRENCY[settings.currency];
    return override ? override.symbol : (CURRENCY_SYMBOL_MAP[settings.country] ?? '');
  });
  const currencyCode = computed(() => {
    const override = OVERRIDE_CURRENCY[settings.currency];
    return override ? override.code : (CURRENCY_MAP[settings.country] ?? 'UAH');
  });

  return {
    formatNumber,
    formatWeight,
    formatMoney,
    formatPercent,
    currencySymbol,
    currencyCode,
  };
}
