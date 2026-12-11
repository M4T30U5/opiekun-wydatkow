import { parseCSV, detectSeparator } from './csv';
import { ParsedTransaction, parseAmount, detectCurrency, Source } from './model';

export class ImportError extends Error {}

/** Zwraca lokalną datę "YYYY-MM-DDTHH:mm:ss" z formatów spotykanych w wyciągach i Skrótach. */
export function parseDate(text: string): string | null {
  const t = text.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? '00'}:${m[5] ?? '00'}:${m[6] ?? '00'}`;
  m = t.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const p = (s: string) => s.padStart(2, '0');
    return `${m[3]}-${p(m[2])}-${p(m[1])}T${p(m[4] ?? '0')}:${m[5] ?? '00'}:${m[6] ?? '00'}`;
  }
  return null;
}

const norm = (h: string[]) => h.map((x) => x.trim().toLowerCase());

interface Parser {
  source: Source;
  canParse(header: string[]): boolean;
  parse(rows: string[][]): ParsedTransaction[];
}

/** Revolut: Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance */
export const revolut: Parser = {
  source: 'revolut',
  canParse: (h) => ['started date', 'description', 'amount', 'currency'].every((c) => norm(h).includes(c)),
  parse(rows) {
    const h = norm(rows[0]);
    const col = (name: string) => h.indexOf(name);
    const out: ParsedTransaction[] = [];
    for (const r of rows.slice(1)) {
      const v = (name: string) => (col(name) >= 0 ? (r[col(name)] ?? '').trim() : '');
      const state = v('state').toUpperCase();
      if (state && state !== 'COMPLETED') continue;
      const amount = parseAmount(v('amount'));
      const date = parseDate(v('completed date') || v('started date'));
      if (amount === null || !date) continue;
      const fee = parseAmount(v('fee')) ?? 0;
      out.push({
        date, amount: amount - fee, currency: v('currency') || 'PLN',
        merchant: v('description'), details: v('type'), source: 'revolut', account: 'Revolut',
      });
    }
    return out;
  },
};

/**
 * PKO BP (eksport historii z iPKO do CSV):
 * "Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji",...
 * Opis rozbity na kolejne kolumny ("Tytuł: ...", "Lokalizacja: Adres: ...").
 */
export const pko: Parser = {
  source: 'pko',
  canParse: (h) => ['data operacji', 'kwota', 'waluta'].every((c) => norm(h).includes(c)),
  parse(rows) {
    const h = norm(rows[0]);
    const iDate = h.indexOf('data operacji'), iAmount = h.indexOf('kwota'), iCur = h.indexOf('waluta');
    const iType = h.indexOf('typ transakcji'), iDesc = h.indexOf('opis transakcji');
    const out: ParsedTransaction[] = [];
    for (const r of rows.slice(1)) {
      const date = parseDate(r[iDate] ?? '');
      const amount = parseAmount(r[iAmount] ?? '');
      if (!date || amount === null) continue;
      const type = iType >= 0 ? (r[iType] ?? '').trim() : '';
      const parts = iDesc >= 0 ? r.slice(iDesc).map((x) => x.trim()).filter(Boolean) : [];
      out.push({
        date, amount, currency: (r[iCur] ?? 'PLN').trim() || 'PLN',
        merchant: pkoMerchant(type, parts), details: [type, ...parts].join(' | '),
        source: 'pko', account: 'PKO BP',
      });
    }
    return out;
  },
};

export function pkoMerchant(type: string, parts: string[]): string {
  const text = parts.join(' ');
  const after = (label: string, stops: string[]) => {
    const i = text.toLowerCase().indexOf(label.toLowerCase());
    if (i < 0) return null;
    let rest = text.slice(i + label.length);
    for (const s of stops) {
      const j = rest.toLowerCase().indexOf(s.toLowerCase());
      if (j >= 0) rest = rest.slice(0, j);
    }
    return rest.trim() || null;
  };
  return (
    after('Adres:', [' Miasto:', ' Kraj:']) ??
    after('Nazwa odbiorcy:', [' Adres odbiorcy:', ' Tytuł:']) ??
    after('Tytuł:', [' Numer telefonu:', ' Lokalizacja:', ' Referencje']) ??
    (type || parts[0] || 'Nieznane')
  );
}

/**
 * Plik dopisywany przez automatyzację Skrótów „Transakcja”, jedna płatność na linię:
 * data;kwota;karta;sprzedawca   (np. 2026-12-11T13:05:00+01:00;12,99 zł;Revolut;ŻABKA Z1234)
 */
export function parseApplePayLog(text: string): ParsedTransaction[] {
  const out: ParsedTransaction[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [d, a, card, ...rest] = line.split(';');
    const date = parseDate(d ?? '');
    const amount = parseAmount(a ?? '');
    if (!date || amount === null) continue;
    out.push({
      date, amount: -Math.abs(amount), currency: detectCurrency(a ?? ''),
      merchant: rest.join(';').trim() || 'Apple Pay', details: 'Apple Pay',
      source: 'applePay', account: (card ?? '').trim() || undefined,
    });
  }
  return out;
}

const parsers = [revolut, pko];

/** Rozpoznaje plik (Revolut, PKO albo log Apple Pay) i zwraca transakcje. */
export function parseStatement(text: string): ParsedTransaction[] {
  const rows = parseCSV(text, detectSeparator(text));
  const header = rows[0] ?? [];
  const parser = parsers.find((p) => p.canParse(header));
  if (parser) return parser.parse(rows);
  const applePay = parseApplePayLog(text);
  if (applePay.length) return applePay;
  throw new ImportError('Nie rozpoznano pliku. Obsługiwane: wyciąg CSV z PKO BP, z Revoluta i plik Apple Pay ze Skrótów.');
}
