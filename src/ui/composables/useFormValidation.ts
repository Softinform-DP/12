import { ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';

interface ValidationRule {
  validate: (value: unknown) => boolean;
  message: string;
}

interface FieldValidation {
  value: unknown;
  rules: ValidationRule[];
}

/**
 * Composable for form validation.
 * Provides reactive validation state with i18n error messages.
 */
export function useFormValidation() {
  const { t } = useI18n();
  const errors = ref<Record<string, string>>({});
  const touched = ref<Set<string>>(new Set());

  function required(message?: string): ValidationRule {
    return {
      validate: (v) => v !== null && v !== undefined && v !== '',
      message: message ?? t('validation.required'),
    };
  }

  function min(minVal: number, message?: string): ValidationRule {
    return {
      validate: (v) => typeof v === 'number' && v >= minVal,
      message: message ?? t('validation.min', { min: minVal }),
    };
  }

  function max(maxVal: number, message?: string): ValidationRule {
    return {
      validate: (v) => typeof v === 'number' && v <= maxVal,
      message: message ?? t('validation.max', { max: maxVal }),
    };
  }

  function percentage(message?: string): ValidationRule {
    return {
      validate: (v) => typeof v === 'number' && v >= 0 && v <= 100,
      message: message ?? t('validation.humidity'),
    };
  }

  function positiveNumber(message?: string): ValidationRule {
    return {
      validate: (v) => typeof v === 'number' && v > 0,
      message: message ?? t('validation.weight'),
    };
  }

  function validateField(name: string, value: unknown, rules: ValidationRule[]): boolean {
    for (const rule of rules) {
      if (!rule.validate(value)) {
        errors.value[name] = rule.message;
        return false;
      }
    }
    delete errors.value[name];
    return true;
  }

  function validateAll(fields: Record<string, FieldValidation>): boolean {
    let valid = true;
    for (const [name, field] of Object.entries(fields)) {
      touched.value.add(name);
      if (!validateField(name, field.value, field.rules)) {
        valid = false;
      }
    }
    return valid;
  }

  function touch(name: string) {
    touched.value.add(name);
  }

  function getError(name: string): string | undefined {
    return touched.value.has(name) ? errors.value[name] : undefined;
  }

  const isValid = computed(() => Object.keys(errors.value).length === 0);

  function reset() {
    errors.value = {};
    touched.value.clear();
  }

  return {
    errors,
    isValid,
    required,
    min,
    max,
    percentage,
    positiveNumber,
    validateField,
    validateAll,
    touch,
    getError,
    reset,
  };
}
