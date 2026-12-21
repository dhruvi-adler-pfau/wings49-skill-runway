import { describe, expect, it } from 'vitest';
import { csvToRecords, excelToRecords, mapRecords, templateCsv, templateHeader, templateXlsx } from '../../src/core/importer';

describe('CSV import', () => {
  it('German CSV with semicolons, BOM, quotes and German values', () => {
    const csv = '\uFEFFBeruf;Geburtsjahr;Geburtsmonat;Abteilung;Wichtigkeit\r\n"Maler; Lackierer";1960;3;Bau;hoch\r\nElektroniker;1990;;Elektro;Mittel\r\n;1970;;;\r\n';
    const { rows, warns } = mapRecords(csvToRecords(csv));
    expect(rows.length).toBe(2);
    expect(rows[0]).toMatchObject({ role: 'Maler; Lackierer', birthYear: 1960, birthMonth: 3, dept: 'Bau', importance: 'High' });
    expect(rows[1].birthMonth).toBeNull();
    expect(warns).toEqual([['fSkip1', 1]]); // the row with a year but no role
  });
  it('English CSV with commas and Age column', () => {
    const { rows } = mapRecords(csvToRecords('Job Role,Age,Importance\nWelder,58,Low\n'));
    expect(rows[0]).toMatchObject({ role: 'Welder', age: 58, birthYear: null, importance: 'Low' });
  });
  it('reports missing columns', () => {
    expect(mapRecords(csvToRecords('Name;Abteilung\nA;B\n')).warns).toEqual([['fMissing', ['fRole', 'fBy']]]);
  });
  it('warns about skipped rows, unknown importance and missing importance column', () => {
    expect(mapRecords(csvToRecords('Beruf;Alter\nA;\nB;40\n')).warns).toEqual([['fNoImp'], ['fSkip1', 1]]);
    expect(mapRecords(csvToRecords('Beruf;Alter;Wichtigkeit\nA;40;sehr\n')).warns).toEqual([['fCrit1', 1]]);
  });
  it('the downloadable templates have only the column headings, and a filled-in template imports cleanly', () => {
    for (const l of ['de', 'en'] as const) {
      const tpl = templateCsv(l);
      expect(tpl.replace(/^\uFEFF/, '').trim().split('\r\n')).toHaveLength(1);
      const sep = l === 'de' ? ';' : ',';
      const row = l === 'de' ? ['Elektromeister/in', '1964', '5', 'Elektro', 'Hoch', '30', 'Meisterbrief'] : ['Electrical master', '1964', '5', 'Electrical', 'High', '30', 'Master certificate'];
      const { rows, warns } = mapRecords(csvToRecords(tpl + row.join(sep) + '\r\n'));
      expect(rows.map(r => [r.birthYear, r.birthMonth, r.importance, r.exp])).toEqual([[1964, 5, 'High', 30]]);
      expect(warns).toEqual([]);
    }
  });
  it('CSV template: comma for English, semicolon for German', () => {
    expect(templateCsv('en').replace(/^\uFEFF/, '')).toBe('Job role,Birth year,Birth month,Department,Importance,Years of experience,Certificates\r\n');
    expect(templateCsv('de').replace(/^\uFEFF/, '')).toBe('Beruf;Geburtsjahr;Geburtsmonat;Abteilung;Wichtigkeit;Berufserfahrung (Jahre);Zertifikate\r\n');
  });
  it('template, team export and the table on the page use the same column names in the same order', async () => {
    const en = (await import('../../src/i18n/en.json')).default as unknown as Record<string, string>;
    const de = (await import('../../src/i18n/de.json')).default as unknown as Record<string, string>;
    const keys = ['thRole', 'thYear', 'thMonth', 'thDept', 'thImp', 'thExp', 'thCerts'];
    expect(keys.map(k => en[k])).toEqual(templateHeader('en'));
    expect(keys.map(k => de[k])).toEqual(templateHeader('de'));
  });
  it('Excel template: the team sheet has only the column headings', async () => {
    const XLSX = await import('xlsx');
    for (const l of ['de', 'en'] as const) {
      const buf = await templateXlsx(l, { sheet: 'Help', title: 'How to', lines: ['Line 1', 'Line 2'] });
      const wb = XLSX.read(buf, { type: 'array' });
      expect(wb.SheetNames).toEqual(['Team', 'Help']);
      const team = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Team, { header: 1, blankrows: false });
      expect(team).toEqual([templateHeader(l)]);
      // an empty template reads as "no rows", not as broken columns
      expect(mapRecords(await excelToRecords(buf)).warns).toEqual([['fNoRows']]);
    }
  });
});

describe('real-world files', () => {
  it('German number formats for year', () => {
    const { rows } = mapRecords(csvToRecords('Beruf;Geburtsjahr\nA;1.962\nB;1.970,0\nC;1980,0\n'));
    expect(rows.map(r => r.birthYear)).toEqual([1962, 1970, 1980]);
  });
  it('title rows above the header and blank lines are skipped', () => {
    const { rows } = mapRecords(csvToRecords('Mitarbeiterliste Stand 2026;;\n\n;;\nBeruf;Alter;Wichtigkeit\nKoch;55;Hoch\n'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: 'Koch', age: 55, importance: 'High' });
  });
  it('tab-separated files', () => {
    const { rows } = mapRecords(csvToRecords('Job Role\tBirth Year\nWelder\t1970\n'));
    expect(rows[0]).toMatchObject({ role: 'Welder', birthYear: 1970 });
  });
  it('birth date column gives year and month', () => {
    const { rows } = mapRecords(csvToRecords('Beruf;Geburtsdatum\nA;12.05.1962\nB;1971-11-03\nC;5/12/1980\n'));
    expect(rows.map(r => [r.birthYear, r.birthMonth])).toEqual([[1962, 5], [1971, 11], [1980, null]]);
  });
  it('month names', () => {
    const { rows } = mapRecords(csvToRecords('Beruf;Geburtsjahr;Geburtsmonat\nA;1962;Mai\nB;1963;März\nC;1964;Oct\nD;1965;13\n'));
    expect(rows.map(r => r.birthMonth)).toEqual([5, 3, 10, null]);
  });
  it('rows with a year but no role are counted as skipped', () => {
    expect(mapRecords(csvToRecords('Beruf;Geburtsjahr\n;1962\nA;\nB;1970\n')).warns).toEqual([['fNoImp'], ['fSkipN', 2]]);
  });
  it('duplicate and empty headers do not break the import', () => {
    const { rows } = mapRecords(csvToRecords('Beruf;;Geburtsjahr;;\nA;x;1962;y;z\n'));
    expect(rows[0]).toMatchObject({ role: 'A', birthYear: 1962 });
  });
});

describe('blank birth months (the month must stay empty, nothing else may slide into it)', () => {
  const EN = ['Job role', 'Birth year', 'Birth month', 'Department', 'Importance', 'Years of experience', 'Certificates'];
  const DE = ['Beruf', 'Geburtsjahr', 'Geburtsmonat', 'Abteilung', 'Wichtigkeit', 'Berufserfahrung (Jahre)', 'Zertifikate'];
  const data = [
    ['Welder', '1966', '', 'Production', 'High', '12', 'Welding cert'],
    ['Nurse', '1970', '5', 'Care', 'Medium', '8', ''],
    ['Cook', '1988', '', '', 'Low', '3', ''],
  ];
  const expectRows = (rows: { role: string; birthYear: number | null; birthMonth: number | null; dept: string; importance: string; exp?: number | null; certs?: string }[]) => {
    expect(rows.map(r => [r.role, r.birthYear, r.birthMonth, r.dept, r.importance, r.exp, r.certs])).toEqual([
      ['Welder', 1966, null, 'Production', 'High', 12, 'Welding cert'],
      ['Nurse', 1970, 5, 'Care', 'Medium', 8, ''],
      ['Cook', 1988, null, '', 'Low', 3, ''],
    ]);
  };
  it('CSV upload, English (comma) and German (semicolon)', () => {
    expectRows(mapRecords(csvToRecords('\uFEFF' + [EN, ...data].map(r => r.join(',')).join('\r\n'))).rows);
    const de = data.map(r => r.map(c => ({ High: 'Hoch', Medium: 'Mittel', Low: 'Niedrig' } as Record<string, string>)[c] ?? c));
    expectRows(mapRecords(csvToRecords('\uFEFF' + [DE, ...de].map(r => r.join(';')).join('\r\n'))).rows);
  });
  it('Excel upload (blank cells really empty, numbers as numbers)', async () => {
    const XLSX = await import('xlsx');
    const aoa = [EN, ...data.map(r => r.map((c, i) => (c === '' ? null : [1, 2, 5].includes(i) ? Number(c) : c)))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Team');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    expectRows(mapRecords(await excelToRecords(buf)).rows);
  });
});
