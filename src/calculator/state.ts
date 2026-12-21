import { emptyPerson, type ImportWarning } from '../core/importer';
import { defaultSettings, MAX_PEOPLE } from '../core/settings';
import type { PersonInput, Settings } from '../core/types';
import { sampleSmall } from '../data';

export type UndoKey = 'undoRemoved' | 'undoCleared' | 'undoReplaced' | 'undoPasted';

/** Everything needed to step back one change to the list. */
interface UndoEntry {
  rows: PersonInput[];
  snapshot: PersonInput[] | null;
  stale: boolean;
  label: ImportWarning | null;
  notes: ImportWarning[];
  example: boolean;
  message: UndoKey;
  count: number;
  /** Unique id so a new toast restarts its timer. */
  id: number;
}

export interface CalcState {
  rows: PersonInput[];
  /** Rows as they were when Calculate was pressed; results are built from these. */
  snapshot: PersonInput[] | null;
  /** True when rows changed after the last Calculate. */
  stale: boolean;
  settings: Settings;
  /** True while the list still holds the untouched example people; pasting then replaces them. */
  example: boolean;
  /** Where the rows came from: ['lblEx'] or ['lblLoaded', fileName]. */
  label: ImportWarning | null;
  /** File import warnings. */
  notes: ImportWarning[];
  /** Error from the last file import, as an i18n key + args. */
  error: ImportWarning | null;
  /** Show field errors for empty rows too (after the user pressed Calculate). */
  showErrors: boolean;
  /** "More details": show the department column. */
  full: boolean;
  /** Bumped when results are (re)calculated, to scroll and animate. */
  runId: number;
  /** Row index to focus after the next render (new or pasted row). */
  focusRow: number | null;
  undo: UndoEntry | null;
}

export type Action =
  | { type: 'load'; rows: PersonInput[]; label: ImportWarning | null; notes?: ImportWarning[]; calculate?: boolean }
  | { type: 'add' }
  | { type: 'insert'; index: number; rows: PersonInput[] }
  | { type: 'update'; index: number; patch: Partial<PersonInput> }
  | { type: 'remove'; index: number }
  | { type: 'calculate' }
  | { type: 'showErrors' }
  | { type: 'error'; error: ImportWarning | null; notes?: ImportWarning[] }
  | { type: 'toggleFull' }
  | { type: 'settings'; settings: Settings }
  | { type: 'resetSettings' }
  | { type: 'restore'; rows: PersonInput[]; settings: Settings; label: ImportWarning | null }
  | { type: 'undo' }
  | { type: 'dismissUndo' }
  | { type: 'focused' };

export function initialState(): CalcState {
  return {
    rows: sampleSmall(),
    example: true,
    snapshot: null,
    stale: false,
    settings: defaultSettings(),
    label: ['lblEx'],
    notes: [],
    error: null,
    showErrors: false,
    full: false,
    runId: 0,
    focusRow: null,
    undo: null,
  };
}

let undoId = 0;
const saveUndo = (s: CalcState, message: UndoKey, count = 0): UndoEntry => ({
  rows: s.rows, snapshot: s.snapshot, stale: s.stale, label: s.label, notes: s.notes, example: s.example, message, count, id: ++undoId,
});

/** True when the list holds something the user typed or loaded (not only empty rows). */
const hasContent = (rows: PersonInput[]) => rows.some(r => r.role.trim() || r.birthYear !== null || r.age !== null);

/** True when the rows are exactly the built-in example people (e.g. a saved list that was never changed). */
const key = (r: PersonInput) => [r.role, r.birthYear, r.birthMonth, r.dept, r.importance].join('|');
const isExampleList = (rows: PersonInput[]) => {
  const ex = sampleSmall();
  return rows.length === ex.length && rows.every((r, i) => key(r) === key(ex[i]));
};

const changed = (s: CalcState, rows: PersonInput[]): CalcState => ({ ...s, rows, example: false, stale: s.snapshot !== null, error: null });

export function reducer(s: CalcState, a: Action): CalcState {
  switch (a.type) {
    case 'load': {
      const rows = a.rows.slice(0, MAX_PEOPLE);
      const undo = hasContent(s.rows) ? saveUndo(s, rows.length ? 'undoReplaced' : 'undoCleared') : null;
      const base: CalcState = { ...s, rows, example: a.label?.[0] === 'lblEx', label: a.label, notes: a.notes ?? [], error: null, snapshot: null, stale: false, showErrors: false, focusRow: null, undo };
      if (a.calculate && rows.length) return { ...base, snapshot: rows, runId: s.runId + 1 };
      return base;
    }
    case 'add':
      if (s.rows.length >= MAX_PEOPLE) return s;
      return { ...changed(s, [...s.rows, emptyPerson()]), focusRow: s.rows.length };
    case 'insert': {
      if (!a.rows.length) return s;
      // While the list still shows the untouched examples, pasted rows replace them and start at row 1.
      if (s.example) {
        const rows = a.rows.slice(0, MAX_PEOPLE);
        return { ...s, rows, example: false, label: null, notes: [], error: null, snapshot: null, stale: false, showErrors: false, focusRow: 0, undo: saveUndo(s, 'undoPasted', rows.length) };
      }
      const room = MAX_PEOPLE - s.rows.length;
      // The row the user pasted into is replaced when it is still empty.
      const target = s.rows[a.index];
      const replace = target && !target.role.trim() && target.birthYear === null && target.age === null ? 1 : 0;
      const add = a.rows.slice(0, room + replace);
      if (!add.length) return s;
      const rows = [...s.rows.slice(0, a.index), ...add, ...s.rows.slice(a.index + replace)];
      return { ...changed(s, rows), focusRow: a.index, undo: saveUndo(s, 'undoPasted', add.length) };
    }
    case 'update':
      return changed(s, s.rows.map((r, i) => (i === a.index ? { ...r, ...a.patch } : r)));
    case 'remove': {
      const removed = s.rows[a.index];
      if (!removed) return s;
      const keepUndo = removed.role.trim() || removed.birthYear !== null || removed.age !== null;
      return { ...changed(s, s.rows.filter((_, i) => i !== a.index)), undo: keepUndo ? saveUndo(s, 'undoRemoved') : s.undo };
    }
    case 'calculate':
      return { ...s, snapshot: s.rows, stale: false, showErrors: true, runId: s.runId + 1 };
    case 'showErrors':
      return { ...s, showErrors: true };
    case 'error':
      return { ...s, error: a.error, notes: a.notes ?? s.notes };
    case 'toggleFull':
      return { ...s, full: !s.full };
    case 'settings':
      return { ...s, settings: a.settings };
    case 'resetSettings':
      return { ...s, settings: defaultSettings() };
    case 'restore':
      return { ...s, rows: a.rows.slice(0, MAX_PEOPLE), example: isExampleList(a.rows), settings: a.settings, label: a.label, notes: [], error: null, snapshot: null, stale: false, showErrors: false, undo: null };
    case 'undo': {
      const u = s.undo;
      if (!u) return s;
      return { ...s, rows: u.rows, snapshot: u.snapshot, stale: u.stale, label: u.label, notes: u.notes, example: u.example, error: null, undo: null };
    }
    case 'dismissUndo':
      return { ...s, undo: null };
    case 'focused':
      return { ...s, focusRow: null };
  }
}
