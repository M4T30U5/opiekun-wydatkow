export interface Rule { keyword: string; category: string; user?: boolean }

export const UNCATEGORIZED = 'Inne';
export const INCOME = 'Wpływy';

export const CATEGORIES = [
  'Spożywcze', 'Restauracje', 'Transport', 'Zakupy', 'Rozrywka i subskrypcje',
  'Rachunki', 'Zdrowie', 'Przelewy', UNCATEGORIZED,
];

const defaults: Record<string, string[]> = {
  'Spożywcze': ['biedronka', 'lidl', 'zabka', 'auchan', 'carrefour', 'kaufland', 'dino', 'netto', 'stokrotka', 'lewiatan', 'aldi', 'frisco', 'polomarket', 'spolem'],
  'Restauracje': ['mcdonald', 'kfc', 'burger king', 'pizza', 'starbucks', 'costa coffee', 'pyszne', 'glovo', 'wolt', 'uber eats', 'restauracja', 'bistro', 'kebab', 'sushi'],
  'Transport': ['orlen', 'circle k', 'shell', 'moya', 'amic', 'uber', 'bolt', 'freenow', 'pkp', 'intercity', 'jakdojade', 'ztm', 'mpk', 'koleje', 'skycash'],
  'Zakupy': ['allegro', 'amazon', 'zalando', 'rossmann', 'hebe', 'ikea', 'media expert', 'rtv euro agd', 'decathlon', 'empik', 'temu', 'aliexpress', 'shein', 'pepco', 'action', 'sinsay', 'reserved', 'castorama', 'leroy merlin', 'obi'],
  'Rozrywka i subskrypcje': ['netflix', 'spotify', 'apple.com', 'youtube', 'hbo', 'disney', 'playstation', 'steam', 'xbox', 'cinema city', 'multikino', 'helios', 'google play'],
  'Rachunki': ['pge', 'tauron', 'enea', 'energa', 'pgnig', 'orange', 'play ', 't-mobile', 'upc', 'vectra', 'netia', 'czynsz'],
  'Zdrowie': ['apteka', 'luxmed', 'medicover', 'enel-med', 'dr.max', 'doz', 'gemini'],
  'Przelewy': ['przelew', 'blik na telefon', 'transfer to', 'to pln'],
};

export const DEFAULT_RULES: Rule[] = Object.entries(defaults).flatMap(([category, words]) =>
  words.map((keyword) => ({ keyword, category })),
);

export function normalize(s: string): string {
  return s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
}

/** Reguły użytkownika wygrywają z domyślnymi; przy remisie dłuższe słowo kluczowe. */
export function categorize(merchant: string, amount: number, rules: Rule[]): string {
  const name = ` ${normalize(merchant)} `;
  let best: Rule | null = null;
  for (const r of rules) {
    if (!name.includes(normalize(r.keyword))) continue;
    if (!best || (!!r.user && !best.user) || (!!r.user === !!best.user && r.keyword.length > best.keyword.length)) best = r;
  }
  if (best) return best.category;
  return amount > 0 ? INCOME : UNCATEGORIZED;
}

/** Po ręcznej zmianie kategorii zapamiętuje sprzedawcę jako regułę użytkownika. */
export function learn(rules: Rule[], merchant: string, category: string): Rule[] {
  const keyword = normalize(merchant);
  if (!keyword) return rules;
  return [...rules.filter((r) => !(r.user && normalize(r.keyword) === keyword)), { keyword, category, user: true }];
}
