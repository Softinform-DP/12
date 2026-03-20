import type { CountryCode } from '../domain/interfaces/types';

export interface SeedCulture {
  name: string;
  baseHumidity: number;
  baseMixin: number;
  price: number;
}

const UA_CULTURES: SeedCulture[] = [
  { name: 'Пшениця', baseHumidity: 14, baseMixin: 2, price: 7500 },
  { name: 'Ячмінь', baseHumidity: 14, baseMixin: 2, price: 6000 },
  { name: 'Кукурудза', baseHumidity: 14, baseMixin: 2, price: 7000 },
  { name: 'Соняшник', baseHumidity: 8, baseMixin: 2, price: 15000 },
  { name: 'Соя', baseHumidity: 14, baseMixin: 2, price: 18000 },
  { name: 'Ріпак', baseHumidity: 8, baseMixin: 2, price: 17000 },
];

const KZ_CULTURES: SeedCulture[] = [
  { name: 'Бидай', baseHumidity: 14, baseMixin: 2, price: 90000 },
  { name: 'Арпа', baseHumidity: 14, baseMixin: 2, price: 65000 },
  { name: 'Жүгері', baseHumidity: 14, baseMixin: 2, price: 80000 },
  { name: 'Күнбағыс', baseHumidity: 8, baseMixin: 2, price: 150000 },
  { name: 'Соя', baseHumidity: 14, baseMixin: 2, price: 200000 },
  { name: 'Рапс', baseHumidity: 8, baseMixin: 2, price: 180000 },
];

export function getSeedCultures(country: CountryCode): SeedCulture[] {
  return country === 'KZ' ? KZ_CULTURES : UA_CULTURES;
}
