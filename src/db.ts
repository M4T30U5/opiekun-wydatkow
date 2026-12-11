import { Transaction } from './model';
import { Rule, DEFAULT_RULES } from './categorize';

/** Wszystko w IndexedDB na urządzeniu; nic nie wychodzi do sieci. */
const DB = 'opiekun-wydatkow';
const STORE_TX = 'transactions';
const STORE_KV = 'settings';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore(STORE_TX, { keyPath: 'id' });
      db.createObjectStore(STORE_KV);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r ? r.result : (undefined as T));
    t.onerror = () => reject(t.error);
  });
}

export const allTransactions = () => tx<Transaction[]>(STORE_TX, 'readonly', (s) => s.getAll());
export const putTransactions = (items: Transaction[]) => tx<void>(STORE_TX, 'readwrite', (s) => { items.forEach((i) => s.put(i)); });
export const deleteTransaction = (id: string) => tx<void>(STORE_TX, 'readwrite', (s) => { s.delete(id); });
export const clearAll = async () => {
  await tx<void>(STORE_TX, 'readwrite', (s) => { s.clear(); });
  await tx<void>(STORE_KV, 'readwrite', (s) => { s.clear(); });
};

async function getKV<T>(key: string, fallback: T): Promise<T> {
  const v = await tx<T | undefined>(STORE_KV, 'readonly', (s) => s.get(key));
  return v ?? fallback;
}
const setKV = (key: string, value: unknown) => tx<void>(STORE_KV, 'readwrite', (s) => { s.put(value, key); });

export const getRules = () => getKV<Rule[]>('rules', DEFAULT_RULES);
export const setRules = (r: Rule[]) => setKV('rules', r);
export const getBudgets = () => getKV<Record<string, number>>('budgets', {});
export const setBudgets = (b: Record<string, number>) => setKV('budgets', b);

/** Prosi przeglądarkę, żeby nie czyściła danych przy braku miejsca. */
export async function requestPersistence() {
  try { await navigator.storage?.persist?.(); } catch { /* brak wsparcia */ }
}
