import { useLayoutEffect, useRef, useState } from 'react';
import { marketGroups, metrics, priorityList } from '../core/analysis';
import { routes } from '../core/calc';
import type { Band, PersonResult, Settings } from '../core/types';
import { fmt1, Rich, useI18n } from '../i18n';
import { IconChart, IconChevron, IconInfo, IconRepeat, IconSliders } from '../components/Icons';
import { levelLabel, retLabel, scoreText, timingClass, timingText } from './helpers';

export type ToolDialog = 'how' | 'chart' | 'more' | 'turn';

interface Props {
  M: PersonResult[];
  S: Settings;
  stale: boolean;
  runId: number;
  onSelect: (n: number) => void;
  onOpen: (d: ToolDialog) => void;
}

export function Results({ M, S, stale, runId, onSelect, onOpen }: Props) {
  const { t } = useI18n();
  return (
    <div className={'results' + (stale ? ' is-stale' : '')} id="sr-results" tabIndex={-1} aria-labelledby="sr-over-h">
      <Summary M={M} S={S} runId={runId} />
      <div className="tool-links" role="group" aria-label={t('moreH')}>
        <button type="button" className="tool-link" onClick={() => onOpen('chart')}><IconChart /> {t('lnkChart')}</button>
        <button type="button" className="tool-link" onClick={() => onOpen('turn')}><IconRepeat /> {t('lnkTurn')}</button>
        <button type="button" className="tool-link" onClick={() => onOpen('more')}><IconSliders /> {t('lnkMore')}</button>
        <button type="button" className="tool-link" onClick={() => onOpen('how')}><IconInfo /> {t('lnkHow')}</button>
      </div>
      <PriorityList M={M} S={S} onSelect={onSelect} />
      <MarketTable M={M} />
    </div>
  );
}

function Summary({ M, S, runId }: { M: PersonResult[]; S: Settings; runId: number }) {
  const { t } = useI18n();
  const m = metrics(M);
  const n = m.people;
  const pc = (k: number) => (n ? t('mPct', Math.round((k / n) * 100)) : '');
  const tiles: [number, string, string, boolean][] = [
    [n, t('mPeople'), t('mPeopleS'), false],
    [m.r2, t('mR2'), pc(m.r2), false],
    [m.r5, t('mR5'), pc(m.r5), false],
    [m.r10, t('mR10'), pc(m.r10), false],
    [m.high, t('mHi'), t('mHiS'), true],
  ];
  let mean = t('meanEmpty');
  let w2 = '';
  let mkt = '';
  if (n) {
    mean = t('mean1', m.r10, n, n === 1 ? t('person') : t('people'), Math.round((m.r10 / n) * 100), m.r5, m.r2)
      + (m.high === 1 ? t('meanHi1') : m.high > 1 ? t('meanHiN', m.high) : '') + t('meanTail');
    if (m.within2.length) {
      const list = m.within2.slice(0, 6).map(e => e.role + ' (' + (e.yearsLeft === 0 ? t('now') : e.yearsLeft === 1 ? t('inY1') : t('inYN', e.yearsLeft)) + ')').join(', ');
      w2 = t('w2', list + (m.within2.length > 6 ? t('andMore', m.within2.length - 6) : ''));
    }
    if (m.topTight) mkt = t(m.topTight === 1 ? 'mktSum1' : 'mktSum', m.topTight, m.topCount);
  }
  return (
    <section className="res summary" aria-labelledby="sr-over-h">
      <div className="res-head">
        <h2 id="sr-over-h">{t('overH')}</h2>
        <p className="note">{t('overSub', S.year, S.ret)}</p>
      </div>
      <div className="metrics">
        {tiles.map(([v, l, s, hi], i) => (
          <div className={'metric' + (hi ? ' hi' : '')} key={i}>
            <div className="v num"><CountUp value={v} runId={runId} /></div>
            <div className="l">{l}</div>
            <div className="s">{s}</div>
          </div>
        ))}
      </div>
      <div className="mean">
        <p><Rich text={mean} /></p>
        {w2 && <p><Rich text={w2} /></p>}
        {mkt && <p><Rich text={mkt} /></p>}
      </div>
    </section>
  );
}

/** Number that counts up when results are calculated (skipped with reduced motion). */
function CountUp({ value, runId }: { value: number; runId: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  // Runs before the browser paints, so the final number never flashes before the count-up starts.
  useLayoutEffect(() => {
    const start = from.current;
    from.current = value;
    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || start === value || document.hidden) { setShown(value); return; }
    setShown(start);
    let raf = 0;
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, Math.max(0, (performance.now() - t0) / 600));
      setShown(Math.round(start + (value - start) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // Safety net: the exact number is always shown, even if the browser draws no frames
    // (a tab in the background, a page embedded out of view, a very busy device).
    const done = window.setTimeout(() => { cancelAnimationFrame(raf); setShown(value); }, 900);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(done); };
  }, [value, runId]);
  return <>{shown}</>;
}

function PriorityList({ M, S, onSelect }: { M: PersonResult[]; S: Settings; onSelect: (n: number) => void }) {
  const { t, lang } = useI18n();
  const [band, setBand] = useState<Band | 'All'>('All');
  const [all, setAll] = useState(false);
  const list = priorityList(M, band);
  const shown = all ? list : list.slice(0, 5);
  const counts = { All: M.length, High: 0, Medium: 0, Low: 0 } as Record<Band | 'All', number>;
  M.forEach(e => counts[e.band]++);

  return (
    <section className="res" aria-labelledby="sr-risk-h">
      <div className="res-head split">
        <div>
          <h2 id="sr-risk-h">{t('riskH')}</h2>
          <p className="lead">{t('riskP')}</p>
        </div>
        <div className="seg" role="group" aria-label={t('bandAria')}>
          {(['All', 'High', 'Medium', 'Low'] as const).map(b => (
            <button type="button" key={b} aria-pressed={band === b} onClick={() => { setBand(b); setAll(false); }}>
              {t(b)} <span className="seg-n">{counts[b]}</span>
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="empty">{t('empty')}</p>
      ) : (
        <div className="tbl-wrap">
          <table className="data prio">
            <thead>
              <tr>
                <th scope="col">{t('hRole')}</th><th scope="col">{t('hAge')}</th><th scope="col">{t('hRet')}</th><th scope="col" className="c-imp">{t('hImp')}</th>
                <th scope="col">{t('hUrg')}</th><th scope="col">{t('hMkt')}</th><th scope="col">{t('hStart')}</th><th scope="col" className="c-go"><span className="sr-only">{t('hDetails')}</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map(e => {
                const r = routes(e, S)[0];
                return (
                  <tr key={e.uid + e.n} onClick={() => onSelect(e.n)} className="clickable">
                    <td className="c-role-r">
                      <button type="button" className="rolebtn" onClick={ev => { ev.stopPropagation(); onSelect(e.n); }} aria-label={t('openDetails', e.role)}>{e.role}</button>
                      <div className="sub">{e.dept}</div>
                    </td>
                    <td className="num" data-label={t('hAge')}>{e.ageNow}</td>
                    <td className="num" data-label={t('hRet')}>{retLabel(e, lang)}</td>
                    <td className="c-imp" data-label={t('hImp')}>{t(e.importance)}</td>
                    <td data-label={t('hUrg')}><UrgencyGauge band={e.band} score={e.risk} /></td>
                    <td data-label={t('hMkt')}><span className={'pill ' + e.market}>{t(e.market)}</span></td>
                    <td data-label={t('hStart')}><span className={'timing ' + timingClass(r)}>{timingText(r, t)}</span></td>
                    <td className="c-go" aria-hidden="true"><IconChevron width={18} height={18} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="note">{t('riskNote')}</p>
      <details className="cols-help">
        <summary>{t('colsH')}</summary>
        <ul>
          <li><Rich text={t('colAge')} /></li>
          <li><Rich text={t('colRet', S.ret)} /></li>
          <li><Rich text={t('colImp')} /></li>
          <li><Rich text={t('colUrg')} /></li>
          <li><Rich text={t('colMkt')} /></li>
          <li><Rich text={t('colStart')} /></li>
        </ul>
      </details>
      {list.length > 5 && (
        <button type="button" className="link" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? t('showTop') : t('showAll', list.length)}
        </button>
      )}
    </section>
  );
}

function MarketTable({ M }: { M: PersonResult[] }) {
  const i18n = useI18n();
  const { t, lang } = i18n;
  const groups = marketGroups(M);
  const [all, setAll] = useState(false);
  const shown = all ? groups : groups.slice(0, 8);
  return (
    <section className="res" aria-labelledby="sr-mkt-h">
      <div className="res-head">
        <h2 id="sr-mkt-h">{t('mktH')}</h2>
        <p className="lead">{t('mktP')}</p>
      </div>
      {groups.length === 0 ? (
        <p className="note">{t('mktNone')}</p>
      ) : (
        <div className="tbl-wrap">
          <table className="data mkt">
            <thead>
              <tr><th scope="col">{t('mHRole')}</th><th scope="col">{t('mHYou')}</th><th scope="col">{t('mH10')}</th><th scope="col">{t('mHState')}</th><th scope="col">{t('mHMean')}</th></tr>
            </thead>
            <tbody>
              {shown.map(g => (
                <tr key={g.key}>
                  <td className="c-role-r">
                    <strong>{g.ba ? g.ba.name : g.role}</strong>
                    {g.ba && <div className="sub">{levelLabel(g.ba, lang)}{lang === 'en' && g.ba.en ? ' · ' + g.ba.en : ''}</div>}
                  </td>
                  <td className="num" data-label={t('mHYou')}>{g.people}</td>
                  <td className="num" data-label={t('mH10')}>{g.r10}</td>
                  <td data-label={t('mHState')}>
                    <div className="mkt-cell">
                      <span className={'pill ' + g.status}>{t(g.status)}</span>
                      {g.ba && g.ba.score !== null
                        ? <MarketMeter score={g.ba.score} status={g.status} label={scoreText(g.ba, i18n)} lang={lang} />
                        : <span className="sub">{g.ba ? scoreText(g.ba, i18n) : t('noRating')}</span>}
                      {g.ba?.closest && g.ba.score !== null && <span className="sub approx">{t('approxT')}</span>}
                    </div>
                  </td>
                  <td data-label={t('mHMean')}>{t(g.ba ? (`mean_${g.status}` as 'mean_None') : 'mean_Nodata')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {groups.length > 8 && (
        <button type="button" className="link" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? t('mktTop') : t('mktAll', groups.length)}
        </button>
      )}
      <p className="note src">{t('mktSrc')}</p>
      <p className="note src">{t('mktList')}</p>
    </section>
  );
}

/** Urgency as a ring that fills up to the score (0–100), with the band next to it. */
export function UrgencyGauge({ band, score }: { band: Band; score: number }) {
  const { t } = useI18n();
  const v = Math.max(0, Math.min(100, score));
  return (
    <span className={'urg ' + band} title={t('urgTitle', score)}>
      <span className="urg-ring" aria-hidden="true">
        <svg viewBox="0 0 36 36">
          <circle cx="18" cy="18" r="15" className="urg-bg" />
          <circle cx="18" cy="18" r="15" className="urg-fg" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - v} transform="rotate(-90 18 18)" />
        </svg>
        <span className="urg-n num">{score}</span>
      </span>
      <span className="urg-l">{t(band)}</span>
      <span className="sr-only">{t('urgTitle', score)}</span>
    </span>
  );
}

/** Bundesagentur shortage score (0–3) as a slim bar; the tick marks 2.0, where a shortage begins. */
export function MarketMeter({ score, status, label, lang }: { score: number; status: string; label: string; lang: 'de' | 'en' }) {
  const w = Math.max(0, Math.min(100, (score / 3) * 100));
  return (
    <span className={'mkt-meter ' + status} title={label}>
      <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
        <rect width="100" height="8" rx="4" className="mm-bg" />
        <rect width={w} height="8" rx="4" className="mm-fill" />
        <rect x="66.2" y="0" width="1.4" height="8" className="mm-tick" />
      </svg>
      <span className="mm-v num" aria-hidden="true">{fmt1(score, lang)}<small>/3</small></span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
