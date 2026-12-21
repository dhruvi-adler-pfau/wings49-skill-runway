/**
 * Reading a staff list from CSV or Excel. Everything happens in memory in the browser;
 * the file is never uploaded or stored.
 */
import { MAX_PEOPLE } from './settings';
import type { Importance, PersonInput } from './types';

/** Warning as an i18n key plus arguments. */
export type ImportWarning = [key: string, ...args: (string | number | string[])[]];

type Col = 'id' | 'by' | 'bm' | 'bd' | 'age' | 'dept' | 'role' | 'crit' | 'exp' | 'cert';

/** Accepted column headers, normalised (lower case, a–z and 0–9 only; umlauts dropped or spelled out). */
const HEAD: Record<Col, string[]> = {
  id: ['employeeid', 'id', 'staffid', 'personalnummer', 'persnr', 'personalnr'],
  by: ['birthyear', 'yearofbirth', 'born', 'geburtsjahr', 'jahrgang'],
  bm: ['birthmonth', 'monthofbirth', 'geburtsmonat'],
  bd: ['geburtsdatum', 'birthdate', 'dateofbirth', 'dob', 'geburtstag', 'gebdatum', 'geboren'],
  age: ['age', 'alter'],
  dept: ['department', 'dept', 'abteilung', 'bereich', 'team'],
  role: ['jobrole', 'role', 'jobtitle', 'position', 'rolle', 'beruf', 'berufsbezeichnung', 'stelle', 'tatigkeit', 'ttigkeit', 'taetigkeit', 'funktion'],
  exp: ['experience', 'yearsofexperience', 'experienceyears', 'yearsexperience', 'yoe', 'berufserfahrung', 'berufserfahrungjahre', 'erfahrung', 'erfahrungjahre', 'jahreerfahrung', 'jahreberufserfahrung', 'berufsjahre'],
  cert: ['certificates', 'certificate', 'certifications', 'certification', 'qualifications', 'qualification', 'licences', 'licenses', 'zertifikate', 'zertifikat', 'qualifikationen', 'qualifikation', 'nachweise', 'abschlsse', 'abschluesse', 'abschlusse'],
  crit: ['criticality', 'importance', 'wichtigkeit', 'kritikalitat', 'kritikalitt', 'kritikalitaet', 'bedeutung', 'prioritat', 'prioritt', 'prioritaet', 'priority'],
};

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const colOf = (h: unknown): Col | undefined => (Object.keys(HEAD) as Col[]).find(k => HEAD[k].includes(norm(h)));

const IMPORTANCE: Record<string, Importance> = {
  high: 'High', hoch: 'High', medium: 'Medium', mittel: 'Medium', low: 'Low', niedrig: 'Low', gering: 'Low',
  h: 'High', m: 'Medium', l: 'Low', n: 'Low',
};

export function parseImportance(raw: unknown): Importance | null {
  return IMPORTANCE[String(raw ?? '').trim().toLowerCase()] ?? null;
}

let uidCounter = 0;
export const newUid = () => 'p' + Date.now().toString(36) + '-' + (uidCounter++).toString(36);

export function emptyPerson(): PersonInput {
  return { uid: newUid(), id: '', role: '', dept: '', birthYear: null, birthMonth: null, age: null, importance: 'Medium', exp: null, certs: '' };
}

/** Number from a cell: 1962, "1962", "1962,0", "1.962" or "1.962,0" (German thousands separator). */
export function toNum(v: unknown): number {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').trim().replace(/\s/g, '');
  if (s === '') return NaN;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** Year and month from a birth date: a Date (Excel), "12.05.1962", "1962-05-12" or "5/12/1962". */
export function parseDate(v: unknown): { year: number; month: number | null } | null {
  if (v instanceof Date && !isNaN(v.getTime())) return { year: v.getFullYear(), month: v.getMonth() + 1 };
  const s = String(v ?? '').trim();
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
  if (m) return { year: +m[3], month: +m[2] >= 1 && +m[2] <= 12 ? +m[2] : null };
  m = /^(\d{4})-(\d{1,2})(-\d{1,2})?/.exec(s);
  if (m) return { year: +m[1], month: +m[2] >= 1 && +m[2] <= 12 ? +m[2] : null };
  m = /^\d{1,2}\/\d{1,2}\/(\d{4})/.exec(s);
  if (m) return { year: +m[1], month: null }; // day/month order is ambiguous: year only
  return null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, mär: 3, mrz: 3, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dez: 12, dec: 12,
};

/** Month as 1–12 from "5", "05", "Mai", "May", "März", "Mar" … */
export function parseMonth(v: unknown): number | null {
  const n = toNum(v);
  if (Number.isInteger(n)) return n >= 1 && n <= 12 ? n : null;
  const s = String(v ?? '').trim().toLowerCase();
  return MONTHS[s.slice(0, 3)] ?? null;
}

export interface MapResult {
  rows: PersonInput[];
  warns: ImportWarning[];
}

/** Turns table rows into records. The header is the first of the first 10 rows that names a role and a year/age/date column. */
export function rowsToRecords(rows: unknown[][]): Record<string, unknown>[] {
  const nonEmpty = rows.filter(r => r.some(c => String(c ?? '').trim() !== ''));
  if (!nonEmpty.length) return [];
  let hi = nonEmpty.slice(0, 10).findIndex(r => {
    const cols = r.map(colOf);
    return cols.includes('role') && (cols.includes('by') || cols.includes('age') || cols.includes('bd'));
  });
  if (hi < 0) hi = 0;
  const seen = new Map<string, number>();
  const head = nonEmpty[hi].map((h, i) => {
    let k = String(h ?? '').trim() || 'column' + (i + 1);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    if (n) k += '_' + (n + 1);
    return k;
  });
  return nonEmpty.slice(hi + 1).map(r => {
    const o: Record<string, unknown> = {};
    head.forEach((k, i) => { o[k] = r[i] === undefined || r[i] === null ? '' : r[i]; });
    return o;
  });
}

export function mapRecords(recs: Record<string, unknown>[]): MapResult {
  const warns: ImportWarning[] = [];
  if (!recs.length) return { rows: [], warns: [['fNoRows']] };
  const keys = Object.keys(recs[0]);
  const col = {} as Record<Col, string | undefined>;
  (Object.keys(HEAD) as Col[]).forEach(k => { col[k] = keys.find(h => HEAD[k].includes(norm(h))); });
  const missing: string[] = [];
  if (!col.role) missing.push('fRole');
  if (!col.by && !col.age && !col.bd) missing.push('fBy');
  if (missing.length) return { rows: [], warns: [['fMissing', missing]] };
  if (!col.crit) warns.push(['fNoImp']);

  const rows: PersonInput[] = [];
  let skipped = 0, fixed = 0, truncated = false;
  for (const r of recs) {
    const role = String(r[col.role!] ?? '').trim().slice(0, 120);
    const dept = col.dept ? String(r[col.dept] ?? '').trim().slice(0, 120) : '';
    let by = col.by ? toNum(r[col.by]) : NaN;
    let bm: number | null = col.bm ? parseMonth(r[col.bm]) : null;
    if (isNaN(by) && col.bd) {
      const d = parseDate(r[col.bd]);
      if (d) { by = d.year; if (bm === null) bm = d.month; }
    }
    // A full date typed into the year column ("12.05.1962") also works.
    if (isNaN(by) && col.by) {
      const d = parseDate(r[col.by]);
      if (d) { by = d.year; if (bm === null) bm = d.month; }
    }
    const ag = col.age ? toNum(r[col.age]) : NaN;
    if (!role || (isNaN(by) && isNaN(ag))) {
      if (Object.values(r).some(v => String(v ?? '').trim() !== '')) skipped++;
      continue;
    }
    if (rows.length >= MAX_PEOPLE) { truncated = true; break; }
    let importance: Importance = 'Medium';
    if (col.crit) {
      const raw = String(r[col.crit] ?? '').trim();
      const v = parseImportance(raw);
      if (v) importance = v; else if (raw) fixed++;
    }
    const ex = col.exp ? toNum(r[col.exp]) : NaN;
    rows.push({
      uid: newUid(),
      id: String((col.id && r[col.id]) || '').slice(0, 60),
      role,
      dept,
      birthYear: isNaN(by) ? null : Math.round(by),
      birthMonth: isNaN(by) ? null : bm,
      age: isNaN(by) && !isNaN(ag) ? Math.round(ag) : null,
      importance,
      exp: !isNaN(ex) && ex >= 0 && ex <= 60 ? Math.round(ex) : null,
      certs: col.cert ? String(r[col.cert] ?? '').trim().slice(0, 200) : '',
    });
  }
  if (truncated) warns.push(['fTooMany', MAX_PEOPLE]);
  if (skipped) warns.push([skipped === 1 ? 'fSkip1' : 'fSkipN', skipped]);
  if (fixed) warns.push([fixed === 1 ? 'fCrit1' : 'fCritN', fixed]);
  return { rows, warns };
}

/** Split CSV text into rows. Separator (semicolon, comma or tab) is detected from the first lines; quotes supported. */
export function csvToRows(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const sample = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 10).join('\n').replace(/"[^"]*"/g, '');
  const count = (c: string) => sample.split(c).length - 1;
  const sep = [';', '\t', ','].reduce((best, c) => (count(c) > count(best) ? c : best), ';');
  const out: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"' && cur.trim() === '') { q = true; cur = ''; }
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); out.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.map(r => r.map(c => c.trim()));
}

/** CSV text → records (header row detected). */
export function csvToRecords(text: string): Record<string, unknown>[] {
  return rowsToRecords(csvToRows(text));
}

/** Excel: sheet "Employee_Input" if present, else the first sheet with a recognisable header. SheetJS is loaded only when needed. */
export async function excelToRecords(buf: ArrayBuffer): Promise<Record<string, unknown>[]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buf, { type: 'array', dense: true, cellDates: true });
  const sheets = wb.SheetNames.map(name => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '', raw: true, blankrows: false }) }));
  const pick =
    sheets.find(s => s.name === 'Employee_Input') ??
    sheets.find(s => mapRecords(rowsToRecords(s.rows)).rows.length > 0) ??
    sheets[0];
  return pick ? rowsToRecords(pick.rows) : [];
}

/**
 * Column headings of the upload template, the team export and the table on the page: same names,
 * same order everywhere. The template has no example rows, so nothing is counted by mistake.
 */
export function templateHeader(lang: 'de' | 'en'): string[] {
  return lang === 'de'
    ? ['Beruf', 'Geburtsjahr', 'Geburtsmonat', 'Abteilung', 'Wichtigkeit', 'Berufserfahrung (Jahre)', 'Zertifikate']
    : ['Job role', 'Birth year', 'Birth month', 'Department', 'Importance', 'Years of experience', 'Certificates'];
}

/**
 * CSV template (headings only) in the selected language. Excel splits a CSV on the list separator of the
 * computer's region: semicolon in Germany, comma in English-speaking regions. Cells that contain
 * the separator are quoted, so text with a comma stays in one column.
 */
export function templateCsv(lang: 'de' | 'en'): string {
  const sep = lang === 'de' ? ';' : ',';
  const cell = (s: string) => (s.includes(sep) || /["\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
  return '\uFEFF' + templateHeader(lang).map(cell).join(sep) + '\r\n';
}

/**
 * Excel template (.xlsx): opens the same way on every computer, whatever the region settings.
 * Sheet 1 is the empty team list with only the column headings, sheet 2 explains how to fill it in.
 * Built in the browser; SheetJS is loaded only when the template is requested.
 */
export async function templateXlsx(lang: 'de' | 'en', guide: { sheet: string; title: string; lines: string[] }): Promise<ArrayBuffer> {
  const XLSX = await import('xlsx');
  const team = XLSX.utils.aoa_to_sheet([templateHeader(lang)]);
  team['!cols'] = [{ wch: 40 }, { wch: 12 }, { wch: 13 }, { wch: 30 }, { wch: 13 }, { wch: 22 }, { wch: 32 }];
  const help = XLSX.utils.aoa_to_sheet([[guide.title], [], ...guide.lines.map(l => [l])]);
  help['!cols'] = [{ wch: 110 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, team, 'Team');
  XLSX.utils.book_append_sheet(wb, help, guide.sheet.slice(0, 31));
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}
