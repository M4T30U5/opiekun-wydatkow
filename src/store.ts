import { ParsedTransaction, Transaction, transactionId } from './model';
import { categorize } from './categorize';
import { withoutApplePayDuplicates } from './dedup';
import * as db from './db';

export interface ImportResult { added: number; skipped: number }

/** Zapisuje nowe transakcje: pomija już znane (po id) i duplikaty Apple Pay z wyciągu. */
export async function importTransactions(parsed: ParsedTransaction[]): Promise<ImportResult> {
  const [existing, rules] = await Promise.all([db.allTransactions(), db.getRules()]);
  const known = new Set(existing.map((t) => t.id));
  const fresh = parsed
    .map((p) => ({ ...p, id: transactionId(p) }))
    .filter((p) => !known.has(p.id));
  const unique = withoutApplePayDuplicates(fresh, existing);
  const toSave: Transaction[] = unique.map((p) => ({ ...p, category: categorize(p.merchant, p.amount, rules) }));
  await db.putTransactions(toSave);
  return { added: toSave.length, skipped: parsed.length - toSave.length };
}
