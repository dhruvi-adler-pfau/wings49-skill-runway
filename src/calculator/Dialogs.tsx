import { useEffect, useRef, useState } from 'react';
import { isTight } from '../core/ba';
import { departments, retirementByYear, scenario, turnover } from '../core/analysis';
import { routes } from '../core/calc';
import { clamp, scenarioLimits, SETTING_LIMITS } from '../core/settings';
import type { PersonResult, Settings } from '../core/types';
import { fmt1, fmt2, Rich, useI18n, type TextKey } from '../i18n';
import { levelLabel, retLabel, scoreText, timingClass, timingText } from './helpers';
import { MarketMeter } from './Results';

/* ---------------- Role detail ---------------- */

export function RoleDetail({ e, S }: { e: PersonResult; S: Settings }) {
  const i18n = useI18n();
  const { t, lang } = i18n;
  const rs = routes(e, S);
  const tight = isTight(e.market);
  const steps: [string, string][] = [
    [t('st1'), e.importance === 'High' ? t('st1a') : t('st1b')],
    [t('st2'), e.importance === 'High' ? t('st2a', S.transfer) : t('st2b', S.ramp)],
    [t('st3'), tight ? t('st3a') : e.ba ? t('st3b') : t('st3c')],
    [t('st4'), t('st4a')],
  ];
  const routeName = { local: t('rLocal'), abroad: t('rAbroad'), train: t('rTrain') };
  return (
    <div className="role-detail">
      <ul className="facts">
        <li>{e.dept}</li>
        <li className="num">{t('pAge', e.ageNow)}</li>
        <li className="num">{t('pRet', retLabel(e, lang))}</li>
        <li>{t('pImp', t(e.importance))}</li>
        <li className={'pill ' + e.band}>{t('pUrg', t(e.band))}</li>
      </ul>

      <div className={'mkt-box ' + e.market}>
        {e.ba ? (
          <>
            <p><strong>{t('hMkt')}:</strong> <span className={'pill ' + e.market}>{t(e.market)}</span> {e.ba.name} <span className="sub">({levelLabel(e.ba, lang)})</span></p>
            {lang === 'en' && e.ba.en && <p className="sub">{t('occEn', e.ba.en)}</p>}
            {e.ba.score !== null ? <MarketMeter score={e.ba.score} status={e.market} label={scoreText(e.ba, i18n)} lang={lang} /> : <p className="sub">{scoreText(e.ba, i18n)}</p>}
            {e.ba.closest && e.ba.score !== null && <p className="sub">{t('approxT')}</p>}
            <p>{t(`mean_${e.market}` as TextKey)}</p>
          </>
        ) : (
          <p><Rich text={t('mktLineNo')} /></p>
        )}
      </div>

      <table className="data routes">
        <thead><tr><th scope="col">{t('rWay')}</th><th scope="col">{t('rTime')}</th><th scope="col">{t('rWhen')}</th></tr></thead>
        <tbody>
          {rs.map(r => (
            <tr key={r.kind}>
              <td>{routeName[r.kind]}</td>
              <td className="num" data-label={t('rTime')}>{t('rMonths', r.need)}</td>
              <td data-label={t('rWhen')}><span className={'timing ' + timingClass(r)}>{timingText(r, t)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        {(e.importance === 'High' ? t('rNoteHand', S.transfer) : '') + (e.yearsLeft === 1 ? t('rNoteY1') : t('rNoteYN', e.yearsLeft)) + t('rNoteM', e.monthsLeft) + (e.birthMonth ? t('rNoteBm') : t('rNoteNoBm'))}
      </p>

      <h3 className="steps-h">{t('stepsSum')}</h3>
      <ol className="pillars">
        {steps.map(([h, p]) => <li key={h}><strong>{h}</strong><p>{p}</p></li>)}
      </ol>
    </div>
  );
}

/* ---------------- Chart ---------------- */

const HORIZONS = [2, 5, 10, 15] as const;

export function ChartView({ M, S, horizon, setHorizon, onPick }: { M: PersonResult[]; S: Settings; horizon: number; setHorizon: (h: number) => void; onPick: (n: number) => void }) {
  const { t } = useI18n();
  const bars = retirementByYear(M, S);
  // Draw at the real pixel width so the labels stay readable on phones.
  const box = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([en]) => { const w = Math.round(en.contentRect.width); if (w > 0) setCw(w); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const W = Math.max(240, cw), H = W < 480 ? 210 : 240, L = 30, R = 6, T = 18, B = 36;
  const max = Math.max(3, ...bars.map(b => b.count));
  const bw = (W - L - R) / bars.length;
  const gap = bw < 24 ? 3 : 8;
  const labelEvery = bw < 22 ? 2 : 1;
  const within = M.filter(e => e.yearsLeft <= horizon).length;
  const ticks = Array.from({ length: max + 1 }, (_, k) => k).filter(k => max <= 8 || k % Math.ceil(max / 6) === 0);

  return (
    <div className="chart-view">
      <div className="chart-top">
        <p className="note">{t('chartP')}</p>
        <div className="seg" role="group" aria-label={t('horAria')}>
          {HORIZONS.map(h => <button type="button" key={h} aria-pressed={horizon === h} onClick={() => setHorizon(h)}>{t(`h${h}y` as TextKey)}</button>)}
        </div>
      </div>
      {bars.every(b => b.count === 0) ? (
        <p className="empty">{t('chartEmpty')}</p>
      ) : (
        <div ref={box} className="chart-box">
        <p className="chart-cap" aria-hidden="true">{t('chartTitle')}</p>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-label={t('chartAria')}>
          {ticks.map(k => {
            const y = T + (H - T - B) * (1 - k / max);
            return (
              <g key={k}>
                <line x1={L} x2={W - R} y1={y} y2={y} className="grid" />
                <text x={L - 6} y={y + 4} textAnchor="end">{k}</text>
              </g>
            );
          })}
          {bars.map((b, i) => {
            const h = ((H - T - B) * b.count) / max;
            const x = L + i * bw + gap / 2, y = H - B - h, w = bw - gap;
            const on = b.offset <= horizon;
            const label = b.offset === 0 ? t('nowLbl') : String(b.year);
            const who = b.people.slice(0, 6).map(p => p.role).join(', ');
            return (
              <g key={b.offset}>
                {b.count > 0 && (
                  <>
                    <rect
                      x={x} y={y} width={w} height={h} rx={3} className={'bar' + (on ? ' on' : '')}
                      tabIndex={0} role="button" aria-label={t('barTip', label, who)}
                      onClick={() => onPick(b.people[0].n)}
                      onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onPick(b.people[0].n); } }}
                    >
                      <title>{t('barTip', label, who)}</title>
                    </rect>
                    <text x={x + w / 2} y={y - 6} textAnchor="middle" className="val">{b.count}</text>
                  </>
                )}
                {i % labelEvery === 0 && <text x={x + w / 2} y={H - B + 18} textAnchor="middle">{b.offset === 0 ? t('nowLbl') : "'" + String(b.year).slice(2)}</text>}
              </g>
            );
          })}
          <text x={W - R} y={H - 2} textAnchor="end">{t('year')}</text>
        </svg>
        </div>
      )}
      <p className="note">{t(within === 1 ? 'chartNote1' : 'chartNote', within, M.length ? Math.round((within / M.length) * 100) : 0, S.year + horizon)}</p>
    </div>
  );
}

/* ---------------- More tools ---------------- */

export type Tab = 'dept' | 'turn' | 'scen' | 'set';

/** Turnover inputs: leavers in the last 12 months per role (groupKey), and the rate assumed for roles without a number. */
export interface TurnoverInput {
  leavers: Record<string, number>;
  fallback: number;
}

export function MoreTools({ M, S, horizon, onSettings, onReset, turn, onTurn, initialTab = 'dept' }: { M: PersonResult[]; S: Settings; horizon: number; onSettings: (s: Settings) => void; onReset: () => void; turn: TurnoverInput; onTurn: (t: TurnoverInput) => void; initialTab?: Tab }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>(initialTab);
  const tabs: [Tab, TextKey][] = [['dept', 'tabDept'], ['turn', 'tabTurn'], ['scen', 'tabScen'], ['set', 'tabSet']];
  return (
    <div className="more-tools">
      <div className="tabs" role="tablist" aria-label={t('moreH')}>
        {tabs.map(([k, label]) => (
          <button
            key={k} type="button" role="tab" id={'sr-tab-' + k} aria-controls={tab === k ? 'sr-panel-' + k : undefined} aria-selected={tab === k} tabIndex={tab === k ? 0 : -1}
            onClick={() => setTab(k)}
            onKeyDown={e => {
              const i = tabs.findIndex(x => x[0] === tab);
              const next = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : -1;
              if (next >= 0) { e.preventDefault(); setTab(tabs[next][0]); document.getElementById('sr-tab-' + tabs[next][0])?.focus(); }
            }}
          >{t(label)}</button>
        ))}
      </div>
      <div role="tabpanel" id={'sr-panel-' + tab} aria-labelledby={'sr-tab-' + tab} className="tab-panel">
        {tab === 'dept' && <Departments M={M} S={S} horizon={horizon} />}
        {tab === 'turn' && <TurnoverView M={M} turn={turn} onTurn={onTurn} />}
        {tab === 'scen' && <Scenario M={M} S={S} onSettings={onSettings} />}
        {tab === 'set' && <SettingsForm S={S} onSettings={onSettings} onReset={onReset} />}
      </div>
    </div>
  );
}

function Departments({ M, S, horizon }: { M: PersonResult[]; S: Settings; horizon: number }) {
  const { t } = useI18n();
  const rows = departments(M, S, horizon);
  return (
    <>
      <h3 className="tab-h">{t('deptSum')}</h3>
      <p className="note">{t('deptP')}</p>
      <div className="dept-list">
        {rows.map(d => (
          <div className="dept-row" key={d.dept}>
            <div className="dept-name">{d.dept}<small>{t('deptSub', d.people, d.leaving, horizon, d.people === 1 ? t('person') : t('people'))}</small></div>
            <div className="track" aria-hidden="true"><div className={'fill ' + d.band} style={{ width: Math.min(100, Math.round(d.avg)) + '%' }} /></div>
            <div className="num dept-v">{Math.round(d.avg)}</div>
          </div>
        ))}
      </div>
    </>
  );
}

const TURN_YEARS = [1, 3, 5, 10] as const;

function TurnoverView({ M, turn, onTurn }: { M: PersonResult[]; turn: TurnoverInput; onTurn: (t: TurnoverInput) => void }) {
  const { t, lang } = useI18n();
  const [years, setYears] = useState(5);
  const r = turnover(M, turn.leavers, years, turn.fallback);
  const yl = years === 1 ? t('y1') : t('yN', years);
  const pc = (v: number) => fmt1(v, lang) + (lang === 'de' ? ' %' : '%');
  const setLeavers = (key: string, raw: string) => {
    const v = raw.replace(/\D/g, '').slice(0, 3);
    const leavers = { ...turn.leavers };
    if (v === '') delete leavers[key];
    else leavers[key] = +v;
    onTurn({ ...turn, leavers });
  };
  return (
    <>
      <h3 className="tab-h">{t('turnH')}</h3>
      <p className="note">{t('turnP')}</p>
      <div className="turn-top">
        <div className="seg" role="group" aria-label={t('turnHor')}>
          {TURN_YEARS.map(y => <button key={y} type="button" aria-pressed={years === y} onClick={() => setYears(y)}>{y === 1 ? t('y1') : t('yN', y)}</button>)}
        </div>
        <NumberField id="sr-turn-fb" label={t('turnFall')} value={turn.fallback} min={0} max={60} integer onChange={v => onTurn({ ...turn, fallback: v })} />
      </div>
      <p className="turn-sum" aria-live="polite"><Rich text={t('tSum', yl, fmt1(r.replace, lang), fmt1(r.retiring, lang), fmt1(r.leaving, lang))} /></p>
      {r.rate !== null && <p className="note">{t('tRate', fmt1(r.rate, lang))}</p>}
      <div className="tbl-wrap">
        <table className="data turn">
          <thead>
            <tr>
              <th scope="col">{t('hRole')}</th><th scope="col">{t('hCount')}</th><th scope="col">{t('tHLeft')}</th><th scope="col">{t('tHRate')}</th>
              <th scope="col">{t('tHRet')}</th><th scope="col">{t('tHLeave')}</th><th scope="col">{t('tHRepl')}</th>
            </tr>
          </thead>
          <tbody>
            {r.rows.map(row => (
              <tr key={row.key}>
                <td className="c-role-r"><strong>{row.role}</strong></td>
                <td className="num" data-label={t('hCount')}>{row.people}</td>
                <td data-label={t('tHLeft')}>
                  <input className="turn-in" type="text" inputMode="numeric" pattern="[0-9]*" maxLength={3} placeholder="0" autoComplete="off"
                    value={row.leavers ?? ''} aria-label={t('tLeftAria', row.role)} onChange={e => setLeavers(row.key, e.target.value)} />
                </td>
                <td className="num" data-label={t('tHRate')}>{pc(row.rate)}{row.assumed && row.rate > 0 && <div className="sub">{t('tAssumed')}</div>}</td>
                <td className="num" data-label={t('tHRet')}>{row.retiring}</td>
                <td className="num" data-label={t('tHLeave')}>{fmt1(row.leaving, lang)}</td>
                <td className="num" data-label={t('tHRepl')}><strong>{fmt1(row.replace, lang)}</strong></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t('tTotal')}</th>
              <td className="num" data-label={t('hCount')}>{r.people}</td>
              <td className="num" data-label={t('tHLeft')}>{r.leavers || ''}</td>
              <td className="num" data-label={t('tHRate')}>{r.rate !== null ? pc(r.rate) : ''}</td>
              <td className="num" data-label={t('tHRet')}>{fmt1(r.retiring, lang)}</td>
              <td className="num" data-label={t('tHLeave')}>{fmt1(r.leaving, lang)}</td>
              <td className="num" data-label={t('tHRepl')}><strong>{fmt1(r.replace, lang)}</strong></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="note">{t('tNote')}</p>
    </>
  );
}

/**
 * Number input that never fights the user: the typed text is kept as is, the value is applied
 * only while it is inside [min, max], and on leaving the field it is clamped and shown cleanly.
 */
function NumberField({ id, label, value, min, max, step = 1, integer = false, onChange }: { id: string; label: string; value: number; min: number; max: number; step?: number; integer?: boolean; onChange: (v: number) => void }) {
  const { lang } = useI18n();
  // German shows a decimal comma (0,25), English a dot (0.25); both are accepted when typing.
  const show = (v: number) => (lang === 'de' ? String(v).replace('.', ',') : String(v)).replace('-', '−');
  const [text, setText] = useState(show(value));
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : show(value);
  const parse = (raw: string) => { const v = parseFloat(raw.replace(',', '.').replace('−', '-')); return isNaN(v) ? NaN : integer ? Math.round(v) : v; };
  const out = focused && text.trim() !== '' && (isNaN(parse(text)) || parse(text) < min || parse(text) > max);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" inputMode={integer && min >= 0 ? 'numeric' : 'decimal'} value={shown} aria-invalid={out || undefined} data-step={step}
        onFocus={() => { setText(show(value)); setFocused(true); }}
        onChange={e => { setText(e.target.value); const v = parse(e.target.value); if (!isNaN(v) && v >= min && v <= max) onChange(v); }}
        onBlur={() => { const v = parse(text); if (!isNaN(v)) onChange(clamp(v, min, max)); setFocused(false); }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
      <span className="field-range">{show(min)} – {show(max)}</span>
    </div>
  );
}

function Scenario({ M, S, onSettings }: { M: PersonResult[]; S: Settings; onSettings: (s: Settings) => void }) {
  const { t, lang } = useI18n();
  const r = scenario(M, S);
  const lim = scenarioLimits;
  const set = (k: keyof Settings['sc']) => (v: number) => onSettings({ ...S, sc: { ...S.sc, [k]: v } });
  const fields: [keyof Settings['sc'], TextKey][] = [['growth', 'scG'], ['prod', 'scPr'], ['sage', 'scA'], ['loss', 'scL'], ['app', 'scAp'], ['intl', 'scI'], ['dom', 'scD']];
  const out: [string, number][] = [
    [t('sc1'), r.addDemand], [t('sc2'), r.netGrowth], [t('sc3', S.sc.sage), r.retiring], [t('sc4'), r.buffer],
    [t('sc5'), r.apprentices], [t('sc6'), r.intl], [t('sc7'), r.dom],
  ];
  return (
    <>
      <h3 className="tab-h">{t('scSum')}</h3>
      <p className="note">{t('scP')}</p>
      <div className="sc-grid">
        <div className="fields">
          {fields.map(([k, l]) => <NumberField key={k} id={'sr-sc-' + k} label={t(l)} value={S.sc[k]} min={lim(k)[0]} max={lim(k)[1]} integer onChange={set(k)} />)}
        </div>
        <div className="sc-out" aria-live="polite">
          {out.map(([l, v]) => <div key={l}><span>{l}</span><span className="num">{fmt1(v, lang)}</span></div>)}
          <div className="big"><span>{t('sc8')}</span><span className="num">{fmt1(r.gap, lang)}</span></div>
        </div>
      </div>
    </>
  );
}

function SettingsForm({ S, onSettings, onReset }: { S: Settings; onSettings: (s: Settings) => void; onReset: () => void }) {
  const { t, lang } = useI18n();
  type K = 'year' | 'ret' | 'hi' | 'med' | 'dom' | 'intl' | 'transfer' | 'ramp';
  const set = (k: K) => (v: number) => onSettings({ ...S, [k]: v });
  const setW = (i: number) => (v: number) => { const w = [...S.w] as Settings['w']; w[i] = v; onSettings({ ...S, w }); };
  const fields: [K, TextKey][] = [['year', 'sYear'], ['ret', 'sRet'], ['hi', 'sHi'], ['med', 'sMed'], ['dom', 'sDom'], ['intl', 'sIntl'], ['transfer', 'sTr'], ['ramp', 'sRamp']];
  const wKeys: TextKey[] = ['sW0', 'sW1', 'sW2', 'sW3', 'sW4'];
  const wsum = Math.round(S.w.reduce((a, b) => a + b, 0) * 100) / 100;
  return (
    <>
      <h3 className="tab-h">{t('setSum')}</h3>
      <p className="note">{t('setP')}</p>
      <div className="fields">
        {fields.map(([k, l]) => <NumberField key={k} id={'sr-s-' + k} label={t(l)} value={S[k]} min={SETTING_LIMITS[k][0]} max={SETTING_LIMITS[k][1]} integer onChange={set(k)} />)}
      </div>
      <div className="fields weights">
        {wKeys.map((l, i) => <NumberField key={l} id={'sr-w-' + i} label={t(l)} step={0.05} value={S.w[i]} min={0} max={1} onChange={setW(i)} />)}
      </div>
      <p className={'note' + (wsum === 1 ? '' : ' warn')}>{t('wsum', fmt2(wsum, lang)) + (wsum === 1 ? '' : t('wsumBad'))}</p>
      {S.hi <= S.med && <p className="note warn" role="alert">{t('sHiMed')}</p>}
      <button type="button" className="btn ghost" onClick={onReset}>{t('reset')}</button>
    </>
  );
}

/* ---------------- How it is calculated ---------------- */

export function HowCalculated() {
  const { t } = useI18n();
  return (
    <div className="how-calc">
      <ol>
        {(['how1', 'how2', 'how3', 'how4', 'how5'] as const).map(k => <li key={k}><Rich text={t(k)} /></li>)}
      </ol>
      <p className="note">{t('foot1')}</p>
    </div>
  );
}
