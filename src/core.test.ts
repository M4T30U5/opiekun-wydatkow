import { describe, it, expect } from 'vitest';
import { parseAmount, detectCurrency, transactionId } from './model';
import { parseCSV, decodeBytes } from './csv';
import { parseStatement, parseDate, pkoMerchant } from './parsers';
import { categorize, learn, DEFAULT_RULES } from './categorize';
import { withoutApplePayDuplicates } from './dedup';

describe('kwoty i daty', () => {
  it('parsuje różne zapisy kwot', () => {
    expect(parseAmount('-12,34')).toBe(-1234);
    expect(parseAmount('1 234,56 zł')).toBe(123456);
    expect(parseAmount('-1,234.50')).toBe(-123450);
    expect(parseAmount('−12.3')).toBe(-1230);
    expect(parseAmount('€3.5')).toBe(350);
    expect(parseAmount('')).toBeNull();
  });
  it('wykrywa walutę', () => {
    expect(detectCurrency('12,99 zł')).toBe('PLN');
    expect(detectCurrency('€4.00')).toBe('EUR');
    expect(detectCurrency('12.00')).toBe('PLN');
  });
  it('parsuje daty', () => {
    expect(parseDate('2026-12-11 13:05:22')).toBe('2026-12-11T13:05:22');
    expect(parseDate('2026-12-11T13:05:00+01:00')).toBe('2026-12-11T13:05:00');
    expect(parseDate('11.12.2026')).toBe('2026-12-11T00:00:00');
    expect(parseDate('11.12.2026, 9:05')).toBe('2026-12-11T09:05:00');
  });
});

describe('CSV', () => {
  it('obsługuje cudzysłowy i separatory', () => {
    expect(parseCSV('a,"b,c","d ""x"""\r\n1,2,3\n')).toEqual([['a', 'b,c', 'd "x"'], ['1', '2', '3']]);
    expect(parseCSV('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('dekoduje Windows-1250', () => {
    const bytes = new Uint8Array([0xaf, 0x61, 0x62, 0x6b, 0x61]); // "Żabka" w CP1250
    expect(decodeBytes(bytes.buffer)).toBe('Żabka');
  });
});

describe('Revolut', () => {
  const csv = `Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-12-01 12:00:01,2026-12-02 09:00:00,Lidl,-45.67,0.00,PLN,COMPLETED,100.00
CARD_PAYMENT,Current,2026-12-03 10:00:00,,Netflix,-43.00,0.00,PLN,PENDING,57.00
TOPUP,Current,2026-12-04 08:00:00,2026-12-04 08:00:01,Top-up by *1234,200.00,0.00,PLN,COMPLETED,257.00
EXCHANGE,Current,2026-12-05 08:00:00,2026-12-05 08:00:01,Exchanged to EUR,-100.00,1.00,PLN,COMPLETED,156.00`;
  it('pomija niezakończone i odejmuje opłaty', () => {
    const t = parseStatement(csv);
    expect(t).toHaveLength(3);
    expect(t[0]).toMatchObject({ merchant: 'Lidl', amount: -4567, date: '2026-12-02T09:00:00', source: 'revolut' });
    expect(t[1].amount).toBe(20000);
    expect(t[2].amount).toBe(-10100);
  });
});

describe('PKO BP', () => {
  const csv = `"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji","","",""
"2026-12-08","2026-12-08","Płatność kartą","-23.49","PLN","+1000.00","Tytuł: 000498849 74230786342","Lokalizacja: Adres: ZABKA Z1234 K.1 Miasto: WARSZAWA Kraj: POLSKA","Data wykonania operacji: 2026-12-06","Oryginalna kwota operacji: 23.49"
"2026-12-07","2026-12-07","Płatność web - kod mobilny","-89.99","PLN","+1023.49","Tytuł: Allegro 123456","Numer telefonu: ","Lokalizacja: Adres: allegro.pl",""
"2026-12-05","2026-12-05","Przelew na konto","-500.00","PLN","+1113.48","Rachunek odbiorcy: 12 3456","Nazwa odbiorcy: Jan Kowalski","Adres odbiorcy: ","Tytuł: czynsz"
"2026-12-01","2026-12-01","Przelew przychodzący","+5000.00","PLN","+1613.48","Nazwa nadawcy: FIRMA SP Z O O","Tytuł: wynagrodzenie","",""`;
  it('wyciąga sprzedawcę z opisu', () => {
    const t = parseStatement(csv);
    expect(t.map((x) => x.merchant)).toEqual(['ZABKA Z1234 K.1', 'allegro.pl', 'Jan Kowalski', 'wynagrodzenie']);
    expect(t[0].amount).toBe(-2349);
    expect(t[3].amount).toBe(500000);
  });
  it('BLIK bez adresu bierze tytuł', () => {
    expect(pkoMerchant('Płatność web - kod mobilny', ['Tytuł: Pyszne.pl zamówienie', 'Numer telefonu: 48xxx'])).toBe('Pyszne.pl zamówienie');
  });
});

describe('Apple Pay ze Skrótów', () => {
  it('parsuje log i rozpoznaje go automatycznie', () => {
    const t = parseStatement('2026-12-11T13:05:00+01:00;12,99 zł;Revolut;ŻABKA Z1234\n2026-12-11T18:00:00+01:00;€4.50;PKO Visa;Café; Lisboa\n');
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ amount: -1299, currency: 'PLN', merchant: 'ŻABKA Z1234', account: 'Revolut', source: 'applePay' });
    expect(t[1]).toMatchObject({ amount: -450, currency: 'EUR', merchant: 'Café; Lisboa' });
  });
  it('nieznany plik daje czytelny błąd', () => {
    expect(() => parseStatement('cos,innego\n1,2')).toThrow(/Nie rozpoznano/);
  });
});

describe('kategorie', () => {
  it('przypisuje domyślne i uczy się poprawek', () => {
    expect(categorize('ŻABKA Z1234', -100, DEFAULT_RULES)).toBe('Spożywcze');
    expect(categorize('Netflix.com', -100, DEFAULT_RULES)).toBe('Rozrywka i subskrypcje');
    expect(categorize('Pan Kanapka', -100, DEFAULT_RULES)).toBe('Inne');
    expect(categorize('wynagrodzenie', 100, DEFAULT_RULES)).toBe('Wpływy');
    const rules = learn(DEFAULT_RULES, 'Pan Kanapka', 'Restauracje');
    expect(categorize('PAN KANAPKA', -100, rules)).toBe('Restauracje');
    const override = learn(DEFAULT_RULES, 'Orlen', 'Zakupy');
    expect(categorize('ORLEN STACJA 123', -100, override)).toBe('Zakupy');
  });
});

describe('duplikaty', () => {
  it('pomija z wyciągu płatność już złapaną przez Apple Pay', () => {
    const ap = { date: '2026-12-06T12:00:00', amount: -2349, currency: 'PLN', merchant: 'ŻABKA', details: '', source: 'applePay' as const };
    const existing = [{ ...ap, id: transactionId(ap), category: 'Spożywcze' }];
    const bank = [
      { ...ap, date: '2026-12-08T00:00:00', source: 'pko' as const, merchant: 'ZABKA Z1234' },
      { ...ap, date: '2026-12-08T00:00:00', source: 'pko' as const, merchant: 'ZABKA Z1234 drugi raz' },
    ];
    expect(withoutApplePayDuplicates(bank, existing)).toHaveLength(1);
  });
});
