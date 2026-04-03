import { defineStore } from 'pinia';
import { ref } from 'vue';
import { container } from '../../services/Container';
import { eventBus, AppEvents } from '../../services/EventBus';
import { GrainPriceType, ProcessingOrder, TonnePercentMethod, StorageBasis } from '../../domain/interfaces/types';
import type { CountryCode } from '../../domain/interfaces/types';
import type { SupportedLocale } from '../../i18n';
import { i18n } from '../../i18n';

export type ThemeMode = 'auto' | 'light' | 'dark';
export type WeightUnit = 'kg' | 'tonnes';
export type CurrencySetting = 'auto' | 'USD' | 'EUR';
export type ValuationMethod = 'fifo' | 'weighted_average';

interface AppSettings {
  country: CountryCode;
  language: SupportedLocale;
  theme: ThemeMode;
  weightUnit: WeightUnit;
  currency?: CurrencySetting;
  defaultGrainPriceType?: GrainPriceType;
  defaultCultureId?: string;
  defaultElevatorId?: string;
  valuationMethod?: ValuationMethod;
  grainInWastePercent?: number;
  defaultProcessingOrder?: ProcessingOrder;
  defaultTonnePercentMethod?: TonnePercentMethod;
  defaultStorageBasis?: StorageBasis;
  autoUpdateCulturePrices?: boolean;
  cultureOrder?: string[];
  hiddenCultureIds?: string[];
}

const SETTINGS_KEY = 'settings';

export const useSettingsStore = defineStore('settings', () => {
  const country = ref<CountryCode>('UA');
  const language = ref<SupportedLocale>('uk');
  const theme = ref<ThemeMode>('auto');
  const weightUnit = ref<WeightUnit>('kg');
  const currency = ref<CurrencySetting>('auto');
  const defaultGrainPriceType = ref<GrainPriceType>(GrainPriceType.CreditedWeight);
  const defaultCultureId = ref<string>('');
  const defaultElevatorId = ref<string>('');
  const valuationMethod = ref<ValuationMethod>('weighted_average');
  const grainInWastePercent = ref<number>(0);
  const defaultProcessingOrder = ref<ProcessingOrder>(ProcessingOrder.Independent);
  const defaultTonnePercentMethod = ref<TonnePercentMethod>(TonnePercentMethod.Deviation);
  const defaultStorageBasis = ref<StorageBasis>(StorageBasis.CreditedWeight);
  const autoUpdateCulturePrices = ref(false);
  const cultureOrder = ref<string[]>([]);
  const hiddenCultureIds = ref<string[]>([]);
  const loaded = ref(false);

  async function load() {
    try {
      const raw = await container.storage.get(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AppSettings;
        if (parsed.country && ['UA', 'KZ'].includes(parsed.country)) {
          country.value = parsed.country;
        }
        if (parsed.language && ['uk', 'ru', 'kk'].includes(parsed.language)) {
          language.value = parsed.language;
        }
        if (parsed.theme && ['auto', 'light', 'dark'].includes(parsed.theme)) {
          theme.value = parsed.theme as ThemeMode;
        }
        if (parsed.weightUnit && ['kg', 'tonnes'].includes(parsed.weightUnit)) {
          weightUnit.value = parsed.weightUnit;
        }
        if (parsed.currency && ['auto', 'USD', 'EUR'].includes(parsed.currency)) {
          currency.value = parsed.currency;
        }
        if (parsed.defaultGrainPriceType && ['physical_weight', 'credited_weight'].includes(parsed.defaultGrainPriceType)) {
          defaultGrainPriceType.value = parsed.defaultGrainPriceType;
        }
        if (parsed.defaultCultureId) {
          defaultCultureId.value = parsed.defaultCultureId;
        }
        if (parsed.defaultElevatorId !== undefined) {
          defaultElevatorId.value = parsed.defaultElevatorId;
        }
        if (parsed.valuationMethod && ['fifo', 'weighted_average'].includes(parsed.valuationMethod)) {
          valuationMethod.value = parsed.valuationMethod;
        }
        if (parsed.grainInWastePercent != null && parsed.grainInWastePercent >= 0 && parsed.grainInWastePercent <= 2) {
          grainInWastePercent.value = parsed.grainInWastePercent;
        }
        if (parsed.defaultProcessingOrder && Object.values(ProcessingOrder).includes(parsed.defaultProcessingOrder)) {
          defaultProcessingOrder.value = parsed.defaultProcessingOrder;
        }
        if (parsed.defaultTonnePercentMethod && Object.values(TonnePercentMethod).includes(parsed.defaultTonnePercentMethod)) {
          defaultTonnePercentMethod.value = parsed.defaultTonnePercentMethod;
        }
        if (parsed.defaultStorageBasis && Object.values(StorageBasis).includes(parsed.defaultStorageBasis)) {
          defaultStorageBasis.value = parsed.defaultStorageBasis;
        }
        if (parsed.autoUpdateCulturePrices != null) {
          autoUpdateCulturePrices.value = !!parsed.autoUpdateCulturePrices;
        }
        if (Array.isArray(parsed.cultureOrder)) {
          cultureOrder.value = parsed.cultureOrder;
        }
        if (Array.isArray(parsed.hiddenCultureIds)) {
          hiddenCultureIds.value = parsed.hiddenCultureIds;
        }
        applyLanguage(language.value);
        applyTheme(theme.value);
      }
    } catch {
      // Corrupted settings — use defaults
    }
    loaded.value = true;
  }

  async function save() {
    const settings: AppSettings = {
      country: country.value,
      language: language.value,
      theme: theme.value,
      weightUnit: weightUnit.value,
      currency: currency.value,
      defaultGrainPriceType: defaultGrainPriceType.value,
      defaultCultureId: defaultCultureId.value || undefined,
      defaultElevatorId: defaultElevatorId.value || undefined,
      valuationMethod: valuationMethod.value,
      grainInWastePercent: grainInWastePercent.value,
      defaultProcessingOrder: defaultProcessingOrder.value,
      defaultTonnePercentMethod: defaultTonnePercentMethod.value,
      defaultStorageBasis: defaultStorageBasis.value,
      autoUpdateCulturePrices: autoUpdateCulturePrices.value || undefined,
      cultureOrder: cultureOrder.value.length ? cultureOrder.value : undefined,
      hiddenCultureIds: hiddenCultureIds.value.length ? hiddenCultureIds.value : undefined,
    };
    await container.storage.set(SETTINGS_KEY, JSON.stringify(settings));
    eventBus.emit(AppEvents.SETTINGS_CHANGED, settings);
  }

  async function setCountry(value: CountryCode) {
    country.value = value;
    eventBus.emit(AppEvents.COUNTRY_CHANGED, value);
    await save();
  }

  async function setLanguage(value: SupportedLocale) {
    language.value = value;
    applyLanguage(value);
    await save();
  }

  async function setTheme(value: ThemeMode) {
    theme.value = value;
    applyTheme(value);
    await save();
  }

  async function setWeightUnit(value: WeightUnit) {
    weightUnit.value = value;
    await save();
  }

  async function setCurrency(value: CurrencySetting) {
    currency.value = value;
    await save();
  }

  async function setDefaultGrainPriceType(value: GrainPriceType) {
    defaultGrainPriceType.value = value;
    await save();
  }

  async function setDefaultCultureId(value: string) {
    defaultCultureId.value = value;
    await save();
  }

  async function setDefaultElevatorId(value: string) {
    defaultElevatorId.value = value;
    await save();
  }

  async function setValuationMethod(value: ValuationMethod) {
    valuationMethod.value = value;
    await save();
  }

  async function setGrainInWastePercent(value: number) {
    grainInWastePercent.value = value;
    await save();
  }

  async function setDefaultProcessingOrder(value: ProcessingOrder) {
    defaultProcessingOrder.value = value;
    await save();
  }

  async function setDefaultTonnePercentMethod(value: TonnePercentMethod) {
    defaultTonnePercentMethod.value = value;
    await save();
  }

  async function setDefaultStorageBasis(value: StorageBasis) {
    defaultStorageBasis.value = value;
    await save();
  }

  async function setAutoUpdateCulturePrices(value: boolean) {
    autoUpdateCulturePrices.value = value;
    await save();
  }

  async function setCultureOrder(value: string[]) {
    cultureOrder.value = value;
    await save();
  }

  async function toggleHiddenCulture(id: string) {
    const idx = hiddenCultureIds.value.indexOf(id);
    if (idx >= 0) {
      hiddenCultureIds.value.splice(idx, 1);
    } else {
      hiddenCultureIds.value.push(id);
    }
    await save();
  }

  function applyLanguage(locale: SupportedLocale) {
    (i18n.global.locale as unknown as { value: string }).value = locale;
  }

  function applyTheme(mode: ThemeMode) {
    const root = document.documentElement;
    root.classList.remove('theme-light', 'theme-dark');

    if (mode === 'auto') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.classList.add(prefersDark ? 'theme-dark' : 'theme-light');
    } else {
      root.classList.add(`theme-${mode}`);
    }
  }

  return {
    country,
    language,
    theme,
    weightUnit,
    currency,
    defaultGrainPriceType,
    defaultCultureId,
    defaultElevatorId,
    valuationMethod,
    grainInWastePercent,
    defaultProcessingOrder,
    defaultTonnePercentMethod,
    defaultStorageBasis,
    autoUpdateCulturePrices,
    cultureOrder,
    hiddenCultureIds,
    loaded,
    load,
    setCountry,
    setLanguage,
    setTheme,
    setWeightUnit,
    setCurrency,
    setDefaultGrainPriceType,
    setDefaultCultureId,
    setDefaultElevatorId,
    setValuationMethod,
    setGrainInWastePercent,
    setDefaultProcessingOrder,
    setDefaultTonnePercentMethod,
    setDefaultStorageBasis,
    setAutoUpdateCulturePrices,
    setCultureOrder,
    toggleHiddenCulture,
  };
});
