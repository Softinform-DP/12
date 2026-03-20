import type { CountryCode } from '../interfaces/types';
import { CalculationEngine } from './CalculationEngine';
import { UAEngine } from './UAEngine';
import { KZEngine } from './KZEngine';

const engines: Record<string, CalculationEngine> = {};

/**
 * Factory: returns a singleton CalculationEngine for the given country.
 */
export function getEngine(country: CountryCode): CalculationEngine {
  if (!engines[country]) {
    switch (country) {
      case 'UA': engines[country] = new UAEngine(); break;
      case 'KZ': engines[country] = new KZEngine(); break;
      default:
        throw new Error(`Engine not implemented for country: ${country}`);
    }
  }
  return engines[country];
}
