import './style.css';
import { Transaction, formatMoney, parseAmount, transactionId } from './model';
import { CATEGORIES, INCOME, learn } from './categorize';
import { parseStatement, ImportError } from './parsers';
import { decodeBytes } from './csv';
import { importTransactions } from './store';
import * as db from './db';

type View = 'summary' | 'list' | 'add' | 'import' | 'settings';
const state = { view: 'summary' as View, month: currentMonth(), filter: '' };

const app = document.getElementById('app')!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function currentMonth() { return new Date().toISOString().slice(0, 7); }
function shiftMonth(m: string, by: number) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}
function monthLabel(m: string) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
}
function dayLabel(iso: string) {
  return new Date(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
}
const sourceLabel: Record<string, string> = { applePay: 'Apple Pay', pko: 'PKO BP', revolut: 'Revolut', manual: 'Ręcznie' };

function toast(msg: string) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  document.body.append(el);
  setTimeout(() => el.remove(), 3500);
}

async function render() {
  const all = await db.allTransactions();
  const monthTx = all.filter((t) => t.date.startsWith(state.month) && t.currency === 'PLN');
  const views: Record<View, () => Promise<string> | string> = {
    summary: () => summary(monthTx, all),
    list: () => list(all),
    add: addForm,
    import: importView,
    settings: settings,
  };
  app.innerHTML = `
    <main>${await views[state.view]()}</main>
    <nav class="tabs">
      ${tab('summary', 'Podsumowanie', '◔')}${tab('list', 'Transakcje', '≡')}${tab('add', 'Dodaj', '+')}${tab('import', 'Import', '⇪')}${tab('settings', 'Ustawienia', '⚙')}
    </nav>`;
}
const tab = (v: View, label: string, icon: string) =>
  `<button data-view="${v}" class="${state.view === v ? 'active' : ''}"><span>${icon}</span>${label}</button>`;

function monthPicker() {
  return `<div class="month"><button data-month="-1" aria-label="Poprzedni miesiąc">‹</button><h2>${monthLabel(state.month)}</h2><button data-month="1" aria-label="Następny miesiąc">›</button></div>`;
}

async function summary(tx: Transaction[], all: Transaction[]) {
  const budgets = await db.getBudgets();
  const expenses = tx.filter((t) => t.amount < 0 && t.category !== 'Przelewy');
  const income = tx.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const spent = -expenses.reduce((s, t) => s + t.amount, 0);
  const byCat = new Map<string, number>();
  for (const t of expenses) byCat.set(t.category, (byCat.get(t.category) ?? 0) - t.amount);
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...cats.map(([c, v]) => Math.max(v, budgets[c] ?? 0)));
  const prev = all.filter((t) => t.date.startsWith(shiftMonth(state.month, -1)) && t.currency === 'PLN' && t.amount < 0 && t.category !== 'Przelewy')
    .reduce((s, t) => s - t.amount, 0);
  const diff = prev ? Math.round(((spent - prev) / prev) * 100) : null;

  if (!all.length) {
    return `${monthPicker()}<section class="card empty"><p>Nie ma jeszcze żadnych wydatków.</p>
      <p>Zaimportuj wyciąg z PKO BP lub Revoluta albo ustaw automatyzację Apple Pay w zakładce <b>Ustawienia</b>.</p>
      <button class="primary" data-view="import">Importuj wyciąg</button></section>`;
  }
  return `${monthPicker()}
    <section class="card totals">
      <div><small>Wydatki</small><strong>${formatMoney(spent)}</strong>${diff !== null ? `<small class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '+' : ''}${diff}% vs poprzedni miesiąc</small>` : ''}</div>
      <div><small>Wpływy</small><strong class="income">${formatMoney(income)}</strong></div>
    </section>
    <section class="card">
      <h3>Wydatki według kategorii</h3>
      ${cats.length ? cats.map(([c, v]) => {
        const b = budgets[c];
        const over = b && v > b;
        return `<div class="bar-row" data-cat="${esc(c)}">
          <div class="bar-label"><span>${esc(c)}</span><span class="${over ? 'over' : ''}">${formatMoney(v)}${b ? ` / ${formatMoney(b)}` : ''}</span></div>
          <div class="bar"><div class="fill ${over ? 'over' : ''}" style="width:${(v / max) * 100}%"></div>${b ? `<div class="budget-mark" style="left:${(b / max) * 100}%"></div>` : ''}</div>
        </div>`;
      }).join('') : '<p class="muted">Brak wydatków w tym miesiącu.</p>'}
    </section>
    <p class="muted small">Pokazuję kwoty w PLN. Kategoria „Przelewy” nie liczy się do wydatków.</p>`;
}

function list(all: Transaction[]) {
  const q = state.filter.toLowerCase();
  const tx = all.filter((t) => t.date.startsWith(state.month))
    .filter((t) => !q || t.merchant.toLowerCase().includes(q) || t.category.toLowerCase().includes(q))
    .sort((a, b) => b.date.localeCompare(a.date));
  const options = (sel: string) => [...CATEGORIES, INCOME].map((c) => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
  return `${monthPicker()}
    <input class="search" type="search" placeholder="Szukaj sprzedawcy lub kategorii" value="${esc(state.filter)}" data-filter>
    <section class="card list">
      ${tx.length ? tx.map((t) => `
        <div class="tx">
          <div class="tx-main">
            <strong>${esc(t.merchant)}</strong>
            <small>${dayLabel(t.date)} · ${sourceLabel[t.source]}${t.account && t.account !== sourceLabel[t.source] ? ` · ${esc(t.account)}` : ''}</small>
            <select data-cat-id="${t.id}">${options(t.category)}</select>
          </div>
          <div class="tx-amount ${t.amount > 0 ? 'income' : ''}">${formatMoney(t.amount, t.currency)}
            <button class="link danger" data-del="${t.id}" aria-label="Usuń">usuń</button></div>
        </div>`).join('') : '<p class="muted">Brak transakcji.</p>'}
    </section>
    <p class="muted small">Zmiana kategorii zapamiętuje sprzedawcę na przyszłość.</p>`;
}

function addForm() {
  const today = new Date();
  const local = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return `<h2>Dodaj wydatek</h2>
    <form class="card form" id="add-form">
      <label>Kwota (zł)<input name="amount" inputmode="decimal" required placeholder="np. 23,50" autofocus></label>
      <label>Gdzie / na co<input name="merchant" required placeholder="np. Kawiarnia"></label>
      <label>Kategoria<select name="category">${CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label>Data<input name="date" type="date" value="${local}" required></label>
      <label class="check"><input type="checkbox" name="income"> To wpływ, nie wydatek</label>
      <button class="primary" type="submit">Zapisz</button>
    </form>`;
}

function importView() {
  return `<h2>Import</h2>
    <section class="card">
      <p>Wybierz plik: wyciąg CSV z <b>PKO BP</b> lub <b>Revoluta</b> albo plik <b>wydatki-applepay.txt</b> zapisywany przez Skróty (iCloud Drive › Shortcuts).</p>
      <input type="file" id="file" accept=".csv,.txt,text/csv,text/plain" multiple>
      <p class="muted small">Ten sam plik możesz wczytywać wiele razy, duplikaty są pomijane. Płatność z wyciągu, którą już złapało Apple Pay, też jest pomijana.</p>
    </section>
    <section class="card">
      <h3>Skąd wziąć wyciąg</h3>
      <p><b>PKO BP:</b> serwis iPKO w przeglądarce › Historia › wybierz okres › Pobierz › format CSV.</p>
      <p><b>Revolut:</b> aplikacja › konto › ⋯ › Wyciąg › format Excel/CSV.</p>
    </section>`;
}

async function settings() {
  const budgets = await db.getBudgets();
  return `<h2>Ustawienia</h2>
    <section class="card">
      <h3>Miesięczne budżety (zł)</h3>
      <form id="budget-form" class="form">
        ${CATEGORIES.filter((c) => c !== 'Przelewy').map((c) => `<label>${esc(c)}<input name="${esc(c)}" inputmode="decimal" value="${budgets[c] ? (budgets[c] / 100).toString().replace('.', ',') : ''}" placeholder="bez limitu"></label>`).join('')}
        <button class="primary" type="submit">Zapisz budżety</button>
      </form>
    </section>
    <section class="card">
      <h3>Automatyczne zapisywanie Apple Pay</h3>
      <ol class="steps">
        <li>Otwórz <b>Skróty</b> › <b>Automatyzacja</b> › <b>+</b> › <b>Transakcja</b>.</li>
        <li>Wybierz karty z Wallet, zaznacz <b>Uruchom natychmiast</b> i dotknij <b>Dalej</b> › <b>Nowy pusty skrót</b>.</li>
        <li>Dodaj akcję <b>Formatuj datę</b>: data <i>Bieżąca data</i>, format <i>ISO 8601</i>, z godziną.</li>
        <li>Dodaj akcję <b>Tekst</b> i wpisz (zmienne wstawiasz z paska nad klawiaturą):<br>
          <code>Sformatowana data;Kwota;Karta;Sprzedawca</code></li>
        <li>Dodaj akcję <b>Dołącz do pliku tekstowego</b>: plik <code>wydatki-applepay.txt</code> w folderze Shortcuts w iCloud Drive, z nową linią.</li>
        <li>Raz w tygodniu (lub częściej) wczytaj ten plik w zakładce <b>Import</b>.</li>
      </ol>
      <p class="muted small">Automatyzacja łapie tylko płatności Apple Pay. BLIK i przelewy przyjdą z wyciągu banku.</p>
    </section>
    <section class="card">
      <h3>Dane</h3>
      <p class="muted small">Wszystko jest zapisane tylko na tym telefonie, w tej aplikacji. Zrób kopię zapasową, zanim usuniesz aplikację z ekranu.</p>
      <button data-action="export">Eksportuj kopię (JSON)</button>
      <button data-action="restore">Przywróć z kopii</button>
      <input type="file" id="restore-file" accept=".json,application/json" hidden>
      <button class="danger" data-action="wipe">Usuń wszystkie dane</button>
    </section>`;
}

// --- Zdarzenia ---
app.addEventListener('click', async (e) => {
  const el = (e.target as HTMLElement).closest('button');
  if (!el) return;
  if (el.dataset.view) { state.view = el.dataset.view as View; await render(); window.scrollTo(0, 0); return; }
  if (el.dataset.month) { state.month = shiftMonth(state.month, Number(el.dataset.month)); await render(); return; }
  if (el.dataset.del) {
    if (confirm('Usunąć tę transakcję?')) { await db.deleteTransaction(el.dataset.del); await render(); }
    return;
  }
  switch (el.dataset.action) {
    case 'export': {
      const data = { version: 1, transactions: await db.allTransactions(), rules: await db.getRules(), budgets: await db.getBudgets() };
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `opiekun-wydatkow-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      break;
    }
    case 'restore': (document.getElementById('restore-file') as HTMLInputElement).click(); break;
    case 'wipe':
      if (confirm('Na pewno usunąć wszystkie transakcje, reguły i budżety?')) { await db.clearAll(); toast('Dane usunięte'); await render(); }
      break;
  }
});

app.addEventListener('change', async (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  if (el instanceof HTMLSelectElement && el.dataset.catId) {
    const all = await db.allTransactions();
    const t = all.find((x) => x.id === el.dataset.catId);
    if (!t) return;
    const rules = learn(await db.getRules(), t.merchant, el.value);
    await db.setRules(rules);
    const same = all.filter((x) => x.merchant.toLowerCase() === t.merchant.toLowerCase());
    await db.putTransactions(same.map((x) => ({ ...x, category: el.value })));
    toast(same.length > 1 ? `Zmieniono ${same.length} transakcje „${t.merchant}”` : 'Zapamiętano kategorię');
    await render();
  }
  if (el instanceof HTMLInputElement && el.id === 'file' && el.files) {
    let added = 0, skipped = 0;
    for (const f of Array.from(el.files)) {
      try {
        const r = await importTransactions(parseStatement(decodeBytes(await f.arrayBuffer())));
        added += r.added; skipped += r.skipped;
      } catch (err) {
        toast(err instanceof ImportError ? `${f.name}: ${err.message}` : `${f.name}: nie udało się wczytać`);
      }
    }
    toast(`Dodano ${added} transakcji${skipped ? `, pominięto ${skipped} duplikatów` : ''}`);
    if (added) { state.view = 'list'; await render(); }
  }
  if (el instanceof HTMLInputElement && el.id === 'restore-file' && el.files?.[0]) {
    try {
      const data = JSON.parse(await el.files[0].text());
      await db.putTransactions(data.transactions ?? []);
      if (data.rules) await db.setRules(data.rules);
      if (data.budgets) await db.setBudgets(data.budgets);
      toast(`Przywrócono ${data.transactions?.length ?? 0} transakcji`);
      await render();
    } catch { toast('To nie jest plik kopii'); }
  }
});

app.addEventListener('input', async (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.filter !== undefined) {
    state.filter = el.value;
    const pos = el.selectionStart;
    await render();
    const again = app.querySelector<HTMLInputElement>('[data-filter]');
    again?.focus(); again?.setSelectionRange(pos, pos);
  }
});

app.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const f = new FormData(form);
  if (form.id === 'add-form') {
    const amount = parseAmount(String(f.get('amount')));
    if (!amount) { toast('Podaj kwotę'); return; }
    const p = {
      date: `${f.get('date')}T${new Date().toTimeString().slice(0, 8)}`,
      amount: f.get('income') ? Math.abs(amount) : -Math.abs(amount),
      currency: 'PLN', merchant: String(f.get('merchant')).trim(), details: '', source: 'manual' as const,
    };
    await db.putTransactions([{ ...p, id: transactionId(p), category: f.get('income') ? INCOME : String(f.get('category')) }]);
    toast('Zapisano');
    state.view = 'summary';
    await render();
  }
  if (form.id === 'budget-form') {
    const budgets: Record<string, number> = {};
    for (const [k, v] of f.entries()) {
      const a = parseAmount(String(v));
      if (a) budgets[k] = Math.abs(a);
    }
    await db.setBudgets(budgets);
    toast('Budżety zapisane');
  }
});

db.requestPersistence();
render();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
}
