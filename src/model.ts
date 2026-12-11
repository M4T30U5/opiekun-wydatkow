export type Source = 'applePay' | 'pko' | 'revolut' | 'manual';

export interface Transaction {
  id: string;
  /** ISO 8601 */
  date: string;
  /** Kwota w groszach; ujemna = wydatek, dodatnia = wpływ */
  amount: number;
  currency: string;
  merchant: string;
  details: string;
  source: Source;
  account?: string;
  category: string;
}

export type ParsedTransaction = Omit<Transaction, 'id' | 'category'>;

/** Parsuje "−12,34", "1 234.56 zł", "PLN 12,30", "€3.5". Zwraca grosze. */
export function parseAmount(text: string): number | null {
  let s = text
    .replace(/−/g, '-')
    .replace(/[  \s]/g, '')
    .replace(/[^\d,.\-+]/g, '');
  if (!s || !/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else {
    s = s.replace(',', '.');
  }
  const v = Number(s);
  return Number.isFinite(v) ? Math.round(v * 100) : null;
}

/** Wykrywa walutę w tekście kwoty, domyślnie PLN. */
export function detectCurrency(text: string, fallback = 'PLN'): string {
  const t = text.toUpperCase();
  if (/ZŁ|PLN/.test(t)) return 'PLN';
  if (/€|EUR/.test(t)) return 'EUR';
  if (/£|GBP/.test(t)) return 'GBP';
  if (/\$|USD/.test(t)) return 'USD';
  const code = t.match(/\b[A-Z]{3}\b/);
  return code ? code[0] : fallback;
}

export function formatMoney(minor: number, currency = 'PLN'): string {
  return new Intl.NumberFormat('pl-PL', { style: 'currency', currency }).format(minor / 100);
}

/** Stabilny identyfikator: ten sam wiersz zaimportowany drugi raz nie zdubluje się. */
export function transactionId(t: ParsedTransaction): string {
  const key = [t.source, t.date, t.amount, t.currency, t.merchant, t.details].join('|');
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return `${t.source}-${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}
