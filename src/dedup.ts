import { ParsedTransaction, Transaction } from './model';

const DAY = 86_400_000;

/**
 * Odfiltrowuje transakcje z wyciągu, które są już zapisane jako płatności Apple Pay
 * (ta sama kwota, ±3 dni). Wpis z Apple Pay zostaje, bo ma lepszą nazwę sprzedawcy.
 */
export function withoutApplePayDuplicates<T extends ParsedTransaction>(incoming: T[], existing: Transaction[], toleranceDays = 3): T[] {
  const pool = existing.filter((t) => t.source === 'applePay');
  const used = new Set<string>();
  return incoming.filter((t) => {
    if (t.source === 'applePay') return true;
    const match = pool.find((p) => !used.has(p.id) && p.amount === t.amount && p.currency === t.currency &&
      Math.abs(Date.parse(p.date) - Date.parse(t.date)) <= toleranceDays * DAY);
    if (match) { used.add(match.id); return false; }
    return true;
  });
}
