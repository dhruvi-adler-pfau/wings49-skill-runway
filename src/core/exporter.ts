/**
 * CSV exports. Everything is built in the browser and handed to the user as a download;
 * nothing is sent anywhere. Cells are protected against spreadsheet formula injection.
 */
import { csvToRecords, csvToRows, mapRecords, newUid, parseImportance, parseMonth, rowsToRecords, templateHeader } from './importer';
import type { Importance, PersonInput } from './types';

/** Quote a CSV cell. Cells that a spreadsheet would run as a formula get a leading apostrophe. */
export function csvCell(v: unknown, sep: string): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return s.includes(sep) || /["\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Semicolon for German (Excel default in Germany), comma for English. UTF-8 with BOM so Excel shows umlauts. */
export function toCsv(rows: unknown[][], lang: 'de' | 'en'): string {
  const sep = lang === 'de' ? ';' : ',';
  return '﻿' + rows.map(r => r.map(c => csvCell(c, sep)).join(sep)).join('\r\n') + '\r\n';
}

const IMP: Record<'de' | 'en', Record<Importance, string>> = {
  de: { High: 'Hoch', Medium: 'Mittel', Low: 'Niedrig' },
  en: { High: 'High', Medium: 'Medium', Low: 'Low' },
};

/** The team list in the upload format, so it can be loaded again later. */
export function teamCsv(rows: PersonInput[], lang: 'de' | 'en', currentYear: number): string {
  const head = templateHeader(lang);
  const body = rows
    .filter(r => r.role.trim() || r.birthYear !== null || r.age !== null)
    .map(r => [
      r.role.trim(),
      r.birthYear ?? (r.age !== null ? currentYear - r.age : ''),
      r.birthMonth ?? '',
      r.dept.trim(),
      IMP[lang][r.importance],
      r.exp ?? '',
      (r.certs ?? '').trim(),
    ]);
  return toCsv([head, ...body], lang);
}

/* ---------------- paste from a spreadsheet ---------------- */

const isYear = (v: number, now: number) => Number.isInteger(v) && v >= 1920 && v <= now;
const isAge = (v: number) => Number.isInteger(v) && v >= 14 && v <= 90;

/**
 * Rows copied from Excel / Google Sheets (tab-separated), or comma- or semicolon-separated text
 * (a CSV opened in a text editor). With a header row the normal column detection is used. Without
 * one, columns are recognised by content: a 4-digit year, a month 1–12, an importance word, the
 * first text column is the role and the second the department.
 * Returns null when the text is a single plain value (normal paste into a field), so a job title
 * such as "Plumbing, heating, cooling" is still pasted as text.
 */
export function parsePasted(text: string, currentYear: number): PersonInput[] | null {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!clean.trim()) return null;
  const tabbed = clean.includes('\t');
  const grid: string[][] = tabbed || !/[;,]/.test(clean)
    ? clean.split('\n').filter(l => l.trim() !== '').map(l => l.split('\t'))
    : csvToRows(clean).filter(r => r.some(c => c.trim() !== ''));
  if (!grid.length) return null;
  if (grid.length === 1) {
    const cells = grid[0].map(c => c.trim()).filter(Boolean);
    // One line: a row only if it has several cells and (without tabs) a plausible year or age.
    const hasNumber = cells.some(c => { const n = Number(c); return isYear(n, currentYear) || isAge(n); });
    if (cells.length < 2 || (!tabbed && !hasNumber)) return null;
  }

  // With header row: reuse the file importer.
  const asCsv = grid.map(r => r.map(c => '"' + c.replace(/"/g, '""') + '"').join(';')).join('\n');
  const mapped = mapRecords(csvToRecords(asCsv));
  if (mapped.rows.length) return mapped.rows;
  // A header was found but no usable rows under it. (A single line is never only a header.)
  if (grid.length > 1 && mapped.warns[0]?.[0] !== 'fMissing') return [];

  // No header, but the rows follow the column order of the website and the template
  // (job role, birth year, birth month, department, importance, years of experience, certificates):
  // read them by position, with the same checks as a file upload. A blank cell stays blank.
  const filled = grid.filter(r => r.some(c => c.trim() !== ''));
  const yearIn = (r: string[]) => isYear(Number(r[1]?.trim() || NaN), currentYear);
  const fits = (r: string[]) => {
    const [role, year, month, dept, imp, exp] = [0, 1, 2, 3, 4, 5].map(i => r[i]?.trim() ?? '');
    return (year === '' || yearIn(r))
      && (role === '' || (isNaN(Number(role)) && !parseImportance(role)))
      && (month === '' || parseMonth(month) !== null)
      && (dept === '' || (isNaN(Number(dept)) && !parseImportance(dept)))
      && (imp === '' || parseImportance(imp) !== null)
      && (exp === '' || !isNaN(Number(exp.replace(',', '.'))));
  };
  if (filled.every(fits) && filled.some(yearIn)) {
    const byPos = mapRecords(rowsToRecords([templateHeader('en'), ...grid]));
    if (byPos.rows.length) return byPos.rows;
  }

  // Any other order: recognise the columns by content.
  const out: PersonInput[] = [];
  for (const row of grid) {
    const cells = row.map(c => c.trim());
    let role = '', dept = '', year: number | null = null, month: number | null = null, age: number | null = null;
    let importance: Importance | null = null;
    let yearAt = -1;
    for (const [i, c] of cells.entries()) {
      if (!c) continue;
      const n = Number(c.replace(',', '.'));
      const imp = parseImportance(c);
      if (!isNaN(n)) {
        if (year === null && isYear(n, currentYear)) { year = n; yearAt = i; }
        // The month only counts right next to the year, so a blank month never takes another number (e.g. years of experience).
        else if (month === null && i === yearAt + 1 && Number.isInteger(n) && n >= 1 && n <= 12) month = n;
        else if (age === null && year === null && isAge(n)) age = n;
      } else if (imp && importance === null) importance = imp;
      else if (!role) role = c.slice(0, 120);
      else if (!dept) dept = c.slice(0, 120);
    }
    if (!role && year === null && age === null) continue;
    out.push({ uid: newUid(), id: '', role, dept, birthYear: year, birthMonth: year !== null ? month : null, age: year === null ? age : null, importance: importance ?? 'Medium' });
  }
  return out;
}
