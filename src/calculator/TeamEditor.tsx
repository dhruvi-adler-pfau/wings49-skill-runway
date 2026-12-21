import { memo, useEffect, useMemo, useRef, useState, type ClipboardEvent, type Dispatch, type DragEvent, type KeyboardEvent } from 'react';
import { ageOf, rowIssues } from '../core/calc';
import { parsePasted, teamCsv } from '../core/exporter';
import { csvToRecords, excelToRecords, mapRecords, templateCsv, templateXlsx, type ImportWarning } from '../core/importer';
import { MAX_FILE_MB, MAX_PEOPLE } from '../core/settings';
import type { Importance, PersonInput, Settings } from '../core/types';
import { BA_DATA, matcher, sample50, sampleSmall } from '../data';
import { monthNames, Rich, useI18n, type TextKey } from '../i18n';
import { IconAlert, IconCalc, IconClipboard, IconDownload, IconPlus, IconShield, IconUpload, IconX } from '../components/Icons';
import { downloadBlob, downloadText } from './download';
import type { Action, CalcState } from './state';

/** Long lists show the first rows only until the user expands them (keeps the page short on phones). */
const ROWS_COLLAPSE_FROM = 12;
const ROWS_COLLAPSED = 10;

interface Props {
  state: CalcState;
  dispatch: Dispatch<Action>;
  onCalculate: () => void;
  remember: boolean;
  onRemember: (on: boolean) => void;
}

/** Decode CSV bytes: UTF-8 first, Windows-1252 as fallback (German Excel default). */
async function readCsvText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

export function useWarningText() {
  const { t } = useI18n();
  return (w: ImportWarning): string => {
    const [key, ...args] = w;
    if (key === 'fMissing') return t('fMissing', (args[0] as string[]).map(k => t(k as TextKey)).join(', '));
    return t(key as TextKey, ...(args as (string | number)[]));
  };
}

export function TeamEditor({ state, dispatch, onCalculate, remember, onRemember }: Props) {
  const { t, lang } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [allRows, setAllRows] = useState(false);
  const [tplBusy, setTplBusy] = useState(false);
  const warnText = useWarningText();
  const { rows, settings: S } = state;

  const issues = useMemo(() => rows.map(r => rowIssues(r, S)), [rows, S]);
  const validCount = issues.filter(i => i.length === 0).length;
  const incomplete = issues.filter(i => i.includes('role') || i.includes('year')).length;
  const badYear = issues.filter(i => i.includes('yearRange')).length;
  const collapsed = rows.length > ROWS_COLLAPSE_FROM && !allRows;

  // Focus a new or pasted row once it is rendered; expand the list if the row is hidden.
  useEffect(() => {
    if (state.focusRow === null) return;
    if (collapsed && state.focusRow >= ROWS_COLLAPSED) { setAllRows(true); return; }
    const input = bodyRef.current?.querySelectorAll<HTMLInputElement>('tr')[state.focusRow]?.querySelector('input');
    input?.focus();
    dispatch({ type: 'focused' });
  }, [state.focusRow, collapsed, dispatch]);

  async function handleFile(file: File | undefined) {
    if (!file || busy) return;
    if (!/\.(csv|xlsx|xls)$/i.test(file.name)) return dispatch({ type: 'error', error: ['fType'] });
    if (file.size > MAX_FILE_MB * 1024 * 1024) return dispatch({ type: 'error', error: ['fTooBig', MAX_FILE_MB] });
    setBusy(true);
    try {
      let recs: Record<string, unknown>[];
      if (/\.csv$/i.test(file.name)) recs = csvToRecords(await readCsvText(file));
      else {
        try {
          recs = await excelToRecords(await file.arrayBuffer());
        } catch (e) {
          // A failed lazy load of the Excel reader (offline, blocked) gets the "save as CSV" hint.
          if (/dynamically imported module|Failed to fetch|Importing a module script failed|error loading/i.test(String((e as Error)?.message))) throw new Error('xlsx');
          throw e;
        }
      }
      const m = mapRecords(recs);
      if (!m.rows.length) {
        dispatch({ type: 'error', error: ['fCouldNot', file.name], notes: m.warns });
        return;
      }
      setAllRows(false);
      dispatch({ type: 'load', rows: m.rows, label: ['lblLoaded', file.name.slice(0, 120)], notes: m.warns, calculate: true });
    } catch (e) {
      dispatch({ type: 'error', error: [(e as Error)?.message === 'xlsx' ? 'fXlsx' : 'fFail'] });
    } finally {
      setBusy(false);
    }
  }

  /** Excel template with an instructions sheet. Falls back to the CSV template if the Excel writer cannot be loaded. */
  async function downloadXlsx() {
    setTplBusy(true);
    try {
      const buf = await templateXlsx(lang, {
        sheet: t('tplSheet'),
        title: t('tplTitle'),
        lines: (['tplL1', 'tplL2', 'tplL7', 'tplL3', 'tplL4', 'tplL5', 'tplL6'] as const).map(k => t(k)),
      });
      downloadBlob(buf, t('tplXlsxFile'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } catch {
      downloadText(templateCsv(lang), t('tplFile'), 'text/csv');
    } finally {
      setTplBusy(false);
    }
  }

  // A file picked before the page finished loading (React not yet attached) would otherwise be lost.
  useEffect(() => {
    const input = fileRef.current;
    const early = input?.files?.[0];
    if (input && early) { void handleFile(early); input.value = ''; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDrag = (e: DragEvent, on: boolean) => {
    if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
    e.preventDefault();
    setDragging(on);
  };

  /** Add pasted rows at a position; an empty row there is filled instead of pushed down. */
  const pasteRows = (parsed: PersonInput[], index: number) => {
    if (!parsed.length) { dispatch({ type: 'error', error: ['pasteNone'] }); return; }
    dispatch({ type: 'insert', index: Math.max(0, index), rows: parsed });
  };
  /** Pasting outside the table adds the rows at the end (filling a trailing empty row). */
  const endIndex = () => {
    const last = rows[rows.length - 1];
    return last && !last.role.trim() && last.birthYear === null && last.age === null ? rows.length - 1 : rows.length;
  };

  /** Rows copied from Excel or Google Sheets are added at the row the user pasted into. */
  const onPaste = (e: ClipboardEvent<HTMLTableSectionElement>) => {
    const tr = (e.target as HTMLElement).closest('tr');
    if (!tr || !bodyRef.current) return;
    const parsed = parsePasted(e.clipboardData.getData('text/plain'), S.year);
    if (parsed === null) return; // a single value: normal paste into the field
    e.preventDefault();
    pasteRows(parsed, Array.from(bodyRef.current.children).indexOf(tr));
  };

  // Ctrl+V anywhere on the page (not while typing in another field) also works, even with an empty list.
  const pasteRef = useRef({ pasteRows, endIndex, year: S.year });
  pasteRef.current = { pasteRows, endIndex, year: S.year };
  useEffect(() => {
    const onDocPaste = (e: globalThis.ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], dialog[open]')) return;
      const parsed = parsePasted(e.clipboardData?.getData('text/plain') ?? '', pasteRef.current.year);
      if (parsed === null) return;
      e.preventDefault();
      sectionRef.current?.scrollIntoView({ block: 'nearest' });
      pasteRef.current.pasteRows(parsed, pasteRef.current.endIndex());
    };
    document.addEventListener('paste', onDocPaste);
    return () => document.removeEventListener('paste', onDocPaste);
  }, []);

  // The paste button needs the asynchronous clipboard API; shown only where the browser has it.
  const [canReadClipboard, setCanReadClipboard] = useState(false);
  useEffect(() => { setCanReadClipboard(typeof navigator !== 'undefined' && !!navigator.clipboard?.readText); }, []);
  async function pasteFromClipboard() {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      dispatch({ type: 'error', error: ['pasteBlocked'] });
      return;
    }
    pasteRows(parsePasted(text, S.year) ?? [], endIndex());
  }

  const warnings: string[] = [];
  if (incomplete) warnings.push(t(incomplete === 1 ? 'wInc1' : 'wIncN', incomplete));
  if (badYear) warnings.push(t(badYear === 1 ? 'wYear1' : 'wYearN', badYear));
  state.notes.forEach(w => warnings.push(warnText(w)));

  const noun = (n: number) => (n === 1 ? t('person') : t('people'));
  const status = validCount
    ? t(state.snapshot && !state.stale ? 'stCounted' : 'stAdded', validCount, noun(validCount)) + (state.label ? ' ' + warnText(state.label) : '')
    : t('stNone');
  const visible = collapsed ? rows.slice(0, ROWS_COLLAPSED) : rows;
  const hasRows = rows.length > 0;

  return (
    <section
      ref={sectionRef}
      className={'card team' + (dragging ? ' dragging' : '')}
      aria-labelledby="sr-team-h"
      onDragEnter={e => onDrag(e, true)}
      onDragOver={e => onDrag(e, true)}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={e => { onDrag(e, false); void handleFile(e.dataTransfer.files[0]); }}
    >
      <div className="drop-overlay" aria-hidden="true"><IconUpload width={28} height={28} /> {t('dropHere')}</div>

      <div className="team-head">
        <div>
          <h3 id="sr-team-h">{t('teamH')}</h3>
          <p className="note">{t('teamP')}</p>
        </div>
      </div>

      <ol className="stepper reveal" aria-label={t('gStepsH')}>
        <li className="step">
          <span className="step-n" aria-hidden="true">1</span>
          <h4>{t('g1h')}</h4>
          <p>{t('g1p')}</p>
          <div className="step-act">
            <button type="button" className="btn primary" onClick={() => void downloadXlsx()} disabled={tplBusy}><IconDownload width={18} height={18} /> {t('tplXlsx')}</button>
            <button type="button" className="link small" onClick={() => downloadText(templateCsv(lang), t('tplFile'), 'text/csv')}>{t('tplOrCsv')}</button>
          </div>
        </li>
        <li className="step">
          <span className="step-n" aria-hidden="true">2</span>
          <h4>{t('g2h')}</h4>
          <p>{t('g2p')}</p>
          <div className="step-act">
            <div className="sheet-prev" aria-hidden="true">
              <div className="sheet-row head">
                <span className="req">{t('thRole')}</span><span className="req">{t('thYear')}</span><span>{t('thMonth')}</span><span className="more">…</span>
              </div>
              <div className="sheet-row"><span /><span /><span /><span className="more" /></div>
              <div className="sheet-row"><span /><span /><span /><span className="more" /></div>
            </div>
            <span className="sheet-key"><i aria-hidden="true" /> {t('gNeeded')}</span>
          </div>
        </li>
        <li className="step">
          <span className="step-n" aria-hidden="true">3</span>
          <h4>{t('g3h')}</h4>
          <p>{t('g3p')}</p>
          <div className="step-act">
            <div className="dropzone">
              <button type="button" className="btn primary" onClick={() => fileRef.current?.click()} disabled={busy} aria-describedby="sr-upload-hint">
                <IconUpload width={18} height={18} /> {busy ? t('reading') : t('impBtn')}
              </button>
              <input ref={fileRef} type="file" tabIndex={-1} aria-hidden="true" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" hidden onChange={e => { void handleFile(e.target.files?.[0]); e.target.value = ''; }} />
              <span id="sr-upload-hint">{t('impDrop')}</span>
            </div>
          </div>
        </li>
      </ol>

      <p className="privacy-line"><IconShield width={16} height={16} /> <span>{t('privacyNote')} {t('dataLocal')} <a href="#privacy">{t('privMore')}</a></span></p>

      <div className="or-divider"><span>{t('gDivider')}</span></div>
      <div className="paste-row">
        {/* Keyboard hint on computers, a tap hint on touchscreens (switched in CSS, so it is right from the first paint). */}
        <p className="note cols-hint"><span className="hint-keys">{t('pasteHint')}</span><span className="hint-touch">{t('pasteHintTouch')}</span></p>
        {canReadClipboard && <button type="button" className="chip-btn" onClick={() => void pasteFromClipboard()}><IconClipboard width={15} height={15} /> {t('pasteBtn')}</button>}
      </div>

      {hasRows ? (
        <div className={'entry-wrap' + (state.full ? ' full' : '')}>
          <table className="entry">
            <thead>
              <tr>
                <th className="c-n" scope="col">#</th>
                <th scope="col">{t('thRole')}</th>
                <th scope="col">{t('thYear')}</th>
                <th scope="col">{t('thMonth')}</th>
                <th scope="col" className="c-dept">{t('thDept')}</th>
                <th scope="col">{t('thImp')}</th>
                <th scope="col" className="c-exp">{t('thExp')}</th>
                <th scope="col" className="c-certs">{t('thCerts')}</th>
                <th scope="col" className="c-del"><span className="sr-only">{t('remove')}</span></th>
              </tr>
            </thead>
            <tbody ref={bodyRef} onPaste={onPaste}>
              {visible.map((r, i) => (
                <PersonRow key={r.uid} row={r} index={i} issues={issues[i]} showErrors={state.showErrors} S={S} dispatch={dispatch} lang={lang} isLast={i === rows.length - 1} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-team">
          <p>{t('emptyTeam')}</p>
          <button type="button" className="btn primary" onClick={() => dispatch({ type: 'add' })}><IconPlus width={18} height={18} /> {t('add').replace(/^\+\s*/, '')}</button>
        </div>
      )}
      {rows.length > ROWS_COLLAPSE_FROM && (
        <button type="button" className="link rows-toggle" aria-expanded={!collapsed} onClick={() => setAllRows(!allRows)}>
          {collapsed ? t('rowsAll', rows.length) : t('rowsFew')}
        </button>
      )}
      <RoleLists rows={rows} />

      <p className="note imp-note">{t('impNote')}</p>

      <div className="calc-row">
        <div className="calc-row-left">
          <button type="button" className="btn ghost" onClick={() => dispatch({ type: 'add' })} disabled={rows.length >= MAX_PEOPLE}>
            <IconPlus width={18} height={18} /> {t('add').replace(/^\+\s*/, '')}
          </button>
          <button type="button" className="btn ghost" aria-pressed={state.full} onClick={() => dispatch({ type: 'toggleFull' })}>
            {state.full ? t('lessDet') : t('moreDet')}
          </button>
        </div>
        <button type="button" className="btn primary big" onClick={onCalculate}>
          <IconCalc width={20} height={20} /> {t('calc')}
        </button>
      </div>

      {state.stale && <div className="stale-note" role="status"><IconAlert width={18} height={18} /> <span><Rich text={t('stale')} /></span></div>}
      {state.error && (
        <div className="error-box" role="alert"><IconAlert width={18} height={18} /> <span>{warnText(state.error)}</span></div>
      )}
      <p className="status" id="sr-status" role="status" aria-live="polite">{status}</p>
      {warnings.length > 0 && <ul className="warns">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}

      <div className="team-foot">
        <div className="examples">
          <span className="note">{t('orLbl')}</span>
          <button type="button" className="chip-btn" onClick={() => { setAllRows(false); dispatch({ type: 'load', rows: sampleSmall(), label: ['lblEx'] }); }}>{t('exSmall')}</button>
          <button type="button" className="chip-btn" onClick={() => { setAllRows(false); dispatch({ type: 'load', rows: sample50(), label: ['lblEx'], calculate: true }); }}>{t('ex50')}</button>
          {hasRows && <button type="button" className="chip-btn" onClick={() => dispatch({ type: 'load', rows: [], label: null })}>{t('clear')}</button>}
          {validCount > 0 && <button type="button" className="chip-btn" onClick={() => downloadText(teamCsv(rows, lang, S.year), t('teamFile'), 'text/csv')}><IconDownload width={14} height={14} /> {t('exportTeam')}</button>}
        </div>
        <div className="remember-box">
        <label className="remember">
          <input type="checkbox" checked={remember} onChange={e => onRemember(e.target.checked)} aria-describedby="sr-remember-hint" />
          <span>
            <span className="remember-l">{t('remember')}</span>
            <span className="note" id="sr-remember-hint">{t('rememberHint')}</span>
          </span>
        </label>
        <details className="remember-more">
          <summary>{t('rememberWhat')}</summary>
          <p className="note">{t('rememberMore')}</p>
        </details>
        </div>
      </div>
    </section>
  );
}

interface RowProps {
  row: PersonInput;
  index: number;
  issues: string[];
  showErrors: boolean;
  S: Settings;
  dispatch: Dispatch<Action>;
  lang: 'de' | 'en';
  isLast: boolean;
}

const PersonRow = memo(function PersonRow({ row: r, index: i, issues, showErrors, S, dispatch, lang, isLast }: RowProps) {
  const { t } = useI18n();
  const touched = !!String(r.role).trim() || r.birthYear !== null || r.age !== null;
  const show = showErrors || touched;
  const roleErr = show && issues.includes('role');
  const yearErr = show && (issues.includes('year') || issues.includes('yearRange'));
  const a = ageOf(r, S);
  const yearValue = r.birthYear !== null ? String(r.birthYear) : r.age !== null && a !== null ? String(S.year - a) : '';
  const errId = `sr-row-err-${i}`;
  const errText = [roleErr ? t('errRole') : '', yearErr ? (issues.includes('year') ? t('errYearMissing') : t('errYear')) : ''].filter(Boolean).join(' · ');
  const up = (patch: Partial<PersonInput>) => dispatch({ type: 'update', index: i, patch });
  // Enter in the last row starts a new one (fast keyboard entry).
  const onEnter = (e: KeyboardEvent) => { if (e.key === 'Enter' && isLast) { e.preventDefault(); dispatch({ type: 'add' }); } };

  return (
    <tr className={roleErr || yearErr ? 'has-err' : undefined}>
      <td className="c-n num" data-label={t('rowN', i + 1)}><span>{i + 1}</span></td>
      <td className="c-role" data-label={t('thRole')}>
        <input
          type="text" list="sr-dl-role" value={r.role} maxLength={120} autoComplete="off" enterKeyHint="next"
          placeholder={t('rolePh')} aria-label={t('aRole', i + 1)} aria-invalid={roleErr || undefined} aria-describedby={errText ? errId : undefined}
          onChange={e => up({ role: e.target.value })}
        />
        {errText && <span className="row-err" id={errId}>{errText}</span>}
      </td>
      <td className="c-year" data-label={t('thYear')}>
        <input
          type="text" inputMode="numeric" pattern="[0-9]*" maxLength={4} value={yearValue} placeholder={t('yearPh')} autoComplete="off"
          aria-label={t('aYear', i + 1)} aria-invalid={yearErr || undefined} aria-describedby={errText ? errId : undefined}
          onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); up({ birthYear: v === '' ? null : +v, age: null }); }}
          onKeyDown={onEnter}
        />
      </td>
      <td className="c-month" data-label={t('thMonth')}>
        <select value={r.birthMonth ?? ''} aria-label={t('aMonth', i + 1)} onChange={e => up({ birthMonth: e.target.value ? +e.target.value : null })}>
          <option value="">{t('month')}</option>
          {monthNames(lang).map((m, k) => <option key={k} value={k + 1}>{m}</option>)}
        </select>
      </td>
      <td className="c-dept" data-label={t('thDept')}>
        <input type="text" list="sr-dl-dept" value={r.dept} maxLength={120} autoComplete="off" placeholder={t('deptPh')} aria-label={t('aDept', i + 1)} onChange={e => up({ dept: e.target.value })} />
      </td>
      <td className="c-imp" data-label={t('thImp')}>
        <select value={r.importance} aria-label={t('aImp', i + 1)} onChange={e => up({ importance: e.target.value as Importance })}>
          {(['High', 'Medium', 'Low'] as const).map(c => <option key={c} value={c}>{t(c)}</option>)}
        </select>
      </td>
      <td className="c-exp" data-label={t('thExp')}>
        <input
          type="text" inputMode="numeric" pattern="[0-9]*" maxLength={2} value={r.exp ?? ''} placeholder={t('expPh')} autoComplete="off"
          aria-label={t('aExp', i + 1)}
          onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); up({ exp: v === '' ? null : Math.min(60, +v) }); }}
        />
      </td>
      <td className="c-certs" data-label={t('thCerts')}>
        <input type="text" value={r.certs ?? ''} maxLength={200} autoComplete="off" placeholder={t('certsPh')} aria-label={t('aCerts', i + 1)} onChange={e => up({ certs: e.target.value })} />
      </td>
      <td className="c-del">
        <button type="button" className="icon-btn del" aria-label={t('aDel', i + 1)} onClick={() => dispatch({ type: 'remove', index: i })}><IconX width={18} height={18} /></button>
      </td>
    </tr>
  );
});

/** Suggestion lists for role and department (examples only, any text allowed). */
function RoleLists({ rows }: { rows: PersonInput[] }) {
  const { t, lang } = useI18n();
  const ownRoles = rows.map(r => r.role.trim()).filter(Boolean).join('\n');
  const ownDepts = rows.map(r => r.dept.trim()).filter(Boolean).join('\n');
  const roleOptions = useMemo(() => {
    const known = new Set<string>(matcher.names);
    BA_DATA.roles.forEach(g => g.roles.forEach(r => { known.add(r.de); known.add(r.en); }));
    const own = Array.from(new Set(ownRoles.split('\n').filter(r => r && !known.has(r)))).map(r => [r, t('ownRoles')]);
    const builtin = BA_DATA.roles.flatMap(g => g.roles.map(r => [r[lang], g[lang]]));
    return own.concat(builtin, matcher.names.map(n => [n, t('baGroup')]));
  }, [ownRoles, lang, t]);
  const deptOptions = useMemo(() => {
    const known = new Set(BA_DATA.departments.flatMap(d => [d.de, d.en]));
    const own = Array.from(new Set(ownDepts.split('\n').filter(d => d && !known.has(d))));
    return own.concat(BA_DATA.departments.map(d => d[lang]));
  }, [ownDepts, lang]);
  return (
    <>
      <datalist id="sr-dl-role">{roleOptions.map(([v, l], i) => <option key={i} value={v} label={l} />)}</datalist>
      <datalist id="sr-dl-dept">{deptOptions.map((v, i) => <option key={i} value={v} />)}</datalist>
    </>
  );
}
