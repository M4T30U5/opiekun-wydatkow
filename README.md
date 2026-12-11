# Opiekun Wydatków

Darmowa aplikacja webowa (PWA) do śledzenia wydatków na iPhonie. Dane zostają wyłącznie na urządzeniu (IndexedDB), nic nie jest wysyłane na serwer.

## Źródła danych

- **Apple Pay**: automatyzacja Skrótów „Transakcja” dopisuje każdą płatność do pliku `wydatki-applepay.txt` w iCloud Drive (format `data;kwota;karta;sprzedawca`), a aplikacja wczytuje go w zakładce Import. Instrukcja jest w zakładce Ustawienia.
- **PKO BP**: eksport historii z iPKO do CSV.
- **Revolut**: wyciąg CSV z aplikacji.
- **Ręcznie**: zakładka Dodaj.

Duplikaty są pomijane: ponowny import tego samego pliku nic nie dubluje, a płatność z wyciągu banku, którą już złapało Apple Pay (ta sama kwota, ±3 dni), jest pomijana.

## Instalacja na iPhonie

Otwórz adres aplikacji w Safari › Udostępnij › **Do ekranu początkowego**.

## Rozwój

```bash
npm install
npm run dev     # serwer deweloperski
npm test        # testy parserów, kategorii i deduplikacji
npm run build   # wersja produkcyjna w dist/
```

Każdy push na `main` uruchamia testy i publikuje aplikację na GitHub Pages.

## Struktura

- `src/model.ts`: transakcja, kwoty w groszach, waluty
- `src/csv.ts`: parser CSV i dekodowanie Windows-1250
- `src/parsers.ts`: PKO BP, Revolut, log Apple Pay
- `src/categorize.ts`: reguły kategorii i uczenie z poprawek
- `src/dedup.ts`: łączenie Apple Pay z wyciągami
- `src/db.ts`, `src/store.ts`: zapis w IndexedDB
- `src/main.ts`: interfejs
