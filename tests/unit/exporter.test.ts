import { describe, expect, it } from 'vitest';
import { csvCell, parsePasted, teamCsv, toCsv } from '../../src/core/exporter';
import { csvToRecords, mapRecords } from '../../src/core/importer';
import { reducer, initialState } from '../../src/calculator/state';
import type { PersonInput } from '../../src/core/types';

const p = (o: Partial<PersonInput>): PersonInput => ({ uid: Math.random().toString(36), id: '', role: 'Elektriker', dept: 'Elektro', birthYear: 1965, birthMonth: null, age: null, importance: 'High', ...o });

describe('CSV export', () => {
  it('neutralises spreadsheet formulas and quotes separators', () => {
    expect(csvCell('=HYPERLINK("x")', ';')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+49', ';')).toBe("'+49");
    expect(csvCell('-1', ';')).toBe("'-1");
    expect(csvCell('@SUM(A1)', ',')).toBe("'@SUM(A1)");
    expect(csvCell('a;b', ';')).toBe('"a;b"');
    expect(csvCell('a;b', ',')).toBe('a;b');
    expect(csvCell(null, ';')).toBe('');
    expect(toCsv([[1, 'x']], 'en')).toBe('\uFEFF1,x\r\n');
  });

  it('team export loads again unchanged (DE and EN)', () => {
    const rows = [p({ birthMonth: 4 }), p({ role: 'Maler; Lackierer', dept: '', importance: 'Low', birthYear: 1990 }), p({ role: '', birthYear: null })];
    for (const lang of ['de', 'en'] as const) {
      const back = mapRecords(csvToRecords(teamCsv(rows, lang, 2026)));
      expect(back.warns).toEqual([]);
      expect(back.rows.map(r => [r.role, r.birthYear, r.birthMonth, r.dept, r.importance])).toEqual([
        ['Elektriker', 1965, 4, 'Elektro', 'High'],
        ['Maler; Lackierer', 1990, null, '', 'Low'],
      ]);
    }
  });

  it('age-only rows are exported as a birth year', () => {
    const back = mapRecords(csvToRecords(teamCsv([p({ birthYear: null, age: 60 })], 'de', 2026)));
    expect(back.rows[0].birthYear).toBe(1966);
  });
});

describe('paste from a spreadsheet', () => {
  it('ignores a single plain value', () => {
    expect(parsePasted('Elektriker', 2026)).toBeNull();
  });
  it('uses the header row when present', () => {
    const r = parsePasted('Beruf\tGeburtsjahr\tWichtigkeit\nMaurer\t1970\thoch\nKoch\t1988\tniedrig\n', 2026)!;
    expect(r.map(x => [x.role, x.birthYear, x.importance])).toEqual([['Maurer', 1970, 'High'], ['Koch', 1988, 'Low']]);
  });
  it('recognises columns by content without a header', () => {
    const r = parsePasted('Maurer\t1970\t5\tBau\tHoch\r\nHigh\tWelder\t1985\r\n\r\n', 2026)!;
    expect(r[0]).toMatchObject({ role: 'Maurer', birthYear: 1970, birthMonth: 5, dept: 'Bau', importance: 'High' });
    expect(r[1]).toMatchObject({ role: 'Welder', birthYear: 1985, importance: 'High' });
  });
  it('accepts an age column', () => {
    expect(parsePasted('Koch\t58\nMaler\t44', 2026)!.map(x => [x.age, x.birthYear])).toEqual([[58, null], [44, null]]);
  });
  it('accepts comma- or semicolon-separated text, with or without a header', () => {
    expect(parsePasted('Welder,1966,High\nCook,1990,Low', 2026)!.map(x => [x.role, x.birthYear, x.importance])).toEqual([['Welder', 1966, 'High'], ['Cook', 1990, 'Low']]);
    expect(parsePasted('Beruf;Geburtsjahr\nMaurer;1970', 2026)!.map(x => [x.role, x.birthYear])).toEqual([['Maurer', 1970]]);
    expect(parsePasted('"Plumbing, heating",1980,Medium', 2026)![0]).toMatchObject({ role: 'Plumbing, heating', birthYear: 1980 });
  });
  it('a single line is a row only when it looks like one; a job title with commas is pasted as text', () => {
    expect(parsePasted('Plumbing, heating, cooling', 2026)).toBeNull();
    expect(parsePasted('Welder;1966', 2026)![0]).toMatchObject({ role: 'Welder', birthYear: 1966 });
    expect(parsePasted('Welder\t1966', 2026)![0]).toMatchObject({ role: 'Welder', birthYear: 1966 });
    expect(parsePasted('   ', 2026)).toBeNull();
  });
});

describe('list editing with undo', () => {
  it('remove, clear and replace can be undone', () => {
    let s = initialState();
    const n = s.rows.length;
    s = reducer(s, { type: 'remove', index: 0 });
    expect(s.rows.length).toBe(n - 1);
    expect(s.undo?.message).toBe('undoRemoved');
    s = reducer(s, { type: 'undo' });
    expect(s.rows.length).toBe(n);
    s = reducer(s, { type: 'load', rows: [], label: null });
    expect(s.undo?.message).toBe('undoCleared');
    s = reducer(s, { type: 'undo' });
    expect(s.rows.length).toBe(n);
  });
  it('removing an empty row needs no undo', () => {
    let s = reducer(initialState(), { type: 'add' });
    s = reducer(s, { type: 'dismissUndo' });
    s = reducer(s, { type: 'remove', index: s.rows.length - 1 });
    expect(s.undo).toBeNull();
  });
  it('pasting into an empty row replaces it and is focused', () => {
    let s = reducer(initialState(), { type: 'add' });
    const at = s.rows.length - 1;
    s = reducer(s, { type: 'insert', index: at, rows: [p({}), p({ role: 'Koch' })] });
    expect(s.rows.length).toBe(at + 2);
    expect(s.rows[at + 1].role).toBe('Koch');
    expect(s.focusRow).toBe(at);
    expect(s.undo).toMatchObject({ message: 'undoPasted', count: 2 });
  });
  it('pasting while the untouched examples are shown replaces them, starting at row 1; undo brings them back', () => {
    const start = initialState();
    expect(start.example).toBe(true);
    let s = reducer(start, { type: 'insert', index: start.rows.length, rows: [p({ role: 'Koch' }), p({ role: 'Maler' })] });
    expect(s.rows.map(r => r.role)).toEqual(['Koch', 'Maler']);
    expect(s.focusRow).toBe(0);
    expect(s.example).toBe(false);
    expect(s.label).toBeNull();
    s = reducer(s, { type: 'undo' });
    expect(s.rows).toEqual(start.rows);
    expect(s.example).toBe(true);
  });
  it('once the list is the user\'s own (edited, uploaded or pasted), a paste adds rows instead of replacing', () => {
    const edited = reducer(initialState(), { type: 'update', index: 0, patch: { role: 'Mine' } });
    const n = edited.rows.length;
    expect(reducer(edited, { type: 'insert', index: n, rows: [p({ role: 'Koch' })] }).rows.length).toBe(n + 1);
    const loaded = reducer(initialState(), { type: 'load', rows: [p({ role: 'A' })], label: ['lblLoaded', 'team.xlsx'] });
    expect(reducer(loaded, { type: 'insert', index: 1, rows: [p({ role: 'B' })] }).rows.map(r => r.role)).toEqual(['A', 'B']);
    let pasted = reducer(initialState(), { type: 'insert', index: 0, rows: [p({ role: 'A' })] });
    pasted = reducer(pasted, { type: 'insert', index: 1, rows: [p({ role: 'B' })] });
    expect(pasted.rows.map(r => r.role)).toEqual(['A', 'B']);
    // Loading an example list again makes it replaceable again.
    expect(reducer(loaded, { type: 'load', rows: [p({ role: 'X' })], label: ['lblEx'] }).example).toBe(true);
  });
  it('editing after calculating marks results as out of date; undo keeps calculation state', () => {
    let s = reducer(initialState(), { type: 'calculate' });
    s = reducer(s, { type: 'update', index: 0, patch: { role: 'X' } });
    expect(s.stale).toBe(true);
    s = reducer(s, { type: 'remove', index: 1 });
    s = reducer(s, { type: 'undo' });
    expect(s.stale).toBe(true);
    expect(s.snapshot).not.toBeNull();
  });
});
