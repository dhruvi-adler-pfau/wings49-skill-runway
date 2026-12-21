import { describe, expect, it } from 'vitest';
import de from '../../src/i18n/de.json';
import en from '../../src/i18n/en.json';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const placeholders = (s: unknown) => (typeof s === 'string' ? (s.match(/\{\d\}/g) || []).sort().join() : '');

describe('texts DE / EN', () => {
  it('every key exists in both languages and is not empty', () => {
    const k1 = Object.keys(de).sort(), k2 = Object.keys(en).sort();
    expect(k1.filter(k => !k2.includes(k))).toEqual([]);
    expect(k2.filter(k => !k1.includes(k))).toEqual([]);
    for (const k of k1) {
      expect((de as Record<string, unknown>)[k], 'de.' + k).toBeTruthy();
      expect((en as Record<string, unknown>)[k], 'en.' + k).toBeTruthy();
    }
  });
  it('placeholders match between languages', () => {
    for (const k of Object.keys(de)) expect(placeholders((en as Record<string, unknown>)[k]), k).toBe(placeholders((de as Record<string, unknown>)[k]));
  });
  it('every key used in the code exists', () => {
    const files: string[] = [];
    const walk = (d: string) => readdirSync(d).forEach(f => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && files.push(p); });
    walk('src');
    const used = new Set<string>();
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    expect([...used].filter(k => !(k in de))).toEqual([]);
  });
});

describe('singular after the number 1', () => {
  it('fixes "1 months" / "1 Monate" in every message, and leaves other numbers alone', async () => {
    const { translate } = await import('../../src/i18n');
    expect(translate('en', 'gLate', 1)).toBe('Too late: empty for 1 month');
    expect(translate('de', 'gLate', 1)).toBe('Zu spät: 1 Monat unbesetzt');
    expect(translate('en', 'gEarly', 1)).toBe('Too early: two salaries for 1 month');
    expect(translate('de', 'gEarly', 1)).toBe('Zu früh: 1 Monat doppeltes Gehalt');
    expect(translate('en', 'startIn', 1)).toBe('Start in 1 month');
    expect(translate('de', 'startIn', 1)).toBe('Start in 1 Monat');
    expect(translate('en', 'startLate', 1)).toBe('1 month overdue');
    expect(translate('de', 'startLate', 1)).toBe('1 Monat überfällig');
    expect(translate('de', 'yN', 1)).toBe('1 Jahr');
    expect(translate('en', 'gLate', 11)).toBe('Too late: empty for 11 months');
    expect(translate('de', 'startIn', 21)).toBe('Start in 21 Monaten');
    expect(translate('en', 'startLate', 2)).toBe('2 months overdue');
  });
});
