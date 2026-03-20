import { describe, it, expect } from 'vitest';
import uk from '../../i18n/locales/uk';
import ru from '../../i18n/locales/ru';
import kk from '../../i18n/locales/kk';

interface NestedObject { [key: string]: string | NestedObject; }

const locales: Record<string, NestedObject> = {
  uk: uk as unknown as NestedObject,
  ru: ru as unknown as NestedObject,
  kk: kk as unknown as NestedObject,
};

/**
 * Recursively extract all dot-separated keys from a nested object.
 * Example: { a: { b: 'x' } } → ['a.b']
 */
function extractKeys(obj: NestedObject, prefix = ''): string[] {
  const keys: string[] = [];
  for (const key of Object.keys(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    const value = obj[key];
    if (typeof value === 'object' && value !== null) {
      keys.push(...extractKeys(value as NestedObject, fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys.sort();
}

const allKeysByLocale: Record<string, string[]> = {};
for (const [name, messages] of Object.entries(locales)) {
  allKeysByLocale[name] = extractKeys(messages);
}

// Use Ukrainian as the reference locale (primary market)
const referenceLocale = 'uk';
const referenceKeys = allKeysByLocale[referenceLocale];

describe('i18n locale completeness', () => {
  it('reference locale (uk) has at least 80 keys', () => {
    expect(referenceKeys.length).toBeGreaterThanOrEqual(80);
  });

  for (const [localeName, keys] of Object.entries(allKeysByLocale)) {
    if (localeName === referenceLocale) continue;

    describe(`${localeName} vs ${referenceLocale}`, () => {
      it(`has no missing keys`, () => {
        const missing = referenceKeys.filter(k => !keys.includes(k));
        expect(missing).toEqual([]);
      });

      it(`has no extra keys`, () => {
        const extra = keys.filter(k => !referenceKeys.includes(k));
        expect(extra).toEqual([]);
      });

      it(`has same number of keys`, () => {
        expect(keys.length).toBe(referenceKeys.length);
      });
    });
  }

  describe('No empty translations', () => {
    for (const [localeName, messages] of Object.entries(locales)) {
      it(`${localeName} has no empty string values`, () => {
        const emptyKeys: string[] = [];

        function checkEmpty(obj: NestedObject, prefix = '') {
          for (const key of Object.keys(obj)) {
            const fullKey = prefix ? `${prefix}.${key}` : key;
            const value = obj[key];
            if (typeof value === 'string' && value.trim() === '') {
              emptyKeys.push(fullKey);
            } else if (typeof value === 'object' && value !== null) {
              checkEmpty(value as NestedObject, fullKey);
            }
          }
        }

        checkEmpty(messages);
        expect(emptyKeys).toEqual([]);
      });
    }
  });

  describe('No hardcoded currency symbols in translation values', () => {
    const currencyPatterns = [/грн/, /₸/, /R\$/, /теңге/, /тенге/];

    for (const [localeName, messages] of Object.entries(locales)) {
      it(`${localeName} has no currency symbols in labels`, () => {
        const violations: string[] = [];

        function check(obj: NestedObject, prefix = '') {
          for (const key of Object.keys(obj)) {
            const fullKey = prefix ? `${prefix}.${key}` : key;
            const value = obj[key];
            if (typeof value === 'string') {
              for (const pattern of currencyPatterns) {
                if (pattern.test(value)) {
                  violations.push(`${fullKey}: "${value}" contains ${pattern}`);
                }
              }
            } else if (typeof value === 'object' && value !== null) {
              check(value as NestedObject, fullKey);
            }
          }
        }

        check(messages);
        expect(violations).toEqual([]);
      });
    }
  });

  describe('Interpolation placeholders match across locales', () => {
    const placeholderRegex = /\{(\w+)\}/g;

    for (const key of referenceKeys) {
      const refValue = getNestedValue(locales[referenceLocale], key);
      if (typeof refValue !== 'string') continue;

      const refPlaceholders = [...refValue.matchAll(placeholderRegex)].map(m => m[1]).sort();
      if (refPlaceholders.length === 0) continue;

      for (const [localeName, messages] of Object.entries(locales)) {
        if (localeName === referenceLocale) continue;

        it(`${localeName}.${key} has same placeholders as ${referenceLocale}`, () => {
          const localValue = getNestedValue(messages, key);
          if (typeof localValue !== 'string') {
            expect.fail(`${localeName}.${key} is not a string`);
            return;
          }
          const localPlaceholders = [...localValue.matchAll(placeholderRegex)].map(m => m[1]).sort();
          expect(localPlaceholders).toEqual(refPlaceholders);
        });
      }
    }
  });
});

function getNestedValue(obj: NestedObject, path: string): string | NestedObject | undefined {
  const parts = path.split('.');
  let current: string | NestedObject | undefined = obj;
  for (const part of parts) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as NestedObject)[part];
  }
  return current;
}
