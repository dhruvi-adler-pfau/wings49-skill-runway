import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Rich, useI18n } from '../i18n';
import { IconPlay, IconX } from './Icons';
import { Scene } from './Scene';

/**
 * Hero visual: the animated runway picture, which can be turned into the game "SkillRun".
 * One action: a colleague walks towards retirement, and the player taps "Hire now" when they reach
 * the green zone. Six levels add real-life twists (shortage jobs, surprise exits, fog, candidates who
 * drop out); being too late costs one of three lives. It teaches the core idea of the calculator:
 * start hiring early enough for a handover, but not so early that you pay two salaries.
 * Rendered only after a click (never on the server), so the inline positions are set through the
 * DOM and are allowed by the strict CSP.
 */
export function HeroVisual() {
  const { t } = useI18n();
  const [play, setPlay] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (!play && wasPlaying.current) btn.current?.focus();
    wasPlaying.current = play;
  }, [play]);
  return (
    <div className="hero-visual">
      {play ? <RunwayGame onClose={() => setPlay(false)} /> : (
        <>
          <Scene />
          <button ref={btn} type="button" className="btn-game" onClick={() => setPlay(true)} aria-label={t('gameBtnAria')}>
            <span className="btn-game-icon" aria-hidden="true"><IconPlay width={18} height={18} /></span>
            <span className="btn-game-t">{t('gameBtn')}</span>
          </button>
        </>
      )}
    </div>
  );
}

/* ---------------- rules ---------------- */

type LevelKey = 'warm' | 'short' | 'surprise' | 'fog' | 'risky' | 'boss';
interface Level { key: LevelKey; lead: 'normal' | 'short' | 'mix'; zone: number; speed: number; fog?: boolean; surprise?: boolean; dropout?: boolean }

/** Each level adds one twist from real hiring life. Speed is in months per second, zone in months. */
const LEVELS: Level[] = [
  { key: 'warm', lead: 'normal', zone: 4, speed: 4 },
  { key: 'short', lead: 'short', zone: 3, speed: 5 },
  { key: 'surprise', lead: 'mix', zone: 3, speed: 5, surprise: true },
  { key: 'fog', lead: 'short', zone: 3, speed: 5.5, fog: true },
  { key: 'risky', lead: 'short', zone: 2, speed: 6, dropout: true },
  { key: 'boss', lead: 'mix', zone: 2, speed: 6.5, fog: true, surprise: true },
];
const PER_LEVEL = 2;
const LIVES = 3;
/** Months a surprise exit moves retirement forward, and months a dropped-out candidate adds. */
const JUMP = 6;
const DROPOUT = 4;
/** Combo multiplier for 1, 2, 3, 4, 5+ hits in a row. */
const MULT = [1, 1.5, 2, 2.5, 3];

/** Best score of this visit. Kept in memory only, like everything else on the page. */
let bestScore = 0;

interface Round {
  level: number;
  role: { de: string; en: string };
  shortage: boolean;
  lead: number;
  zone: number;
  start: number;
  speed: number;
  fog: boolean;
  /** Months left at which the surprise exit happens; null = none. */
  surpriseAt: number | null;
  /** Extra months because the first candidate drops out (0 = none). */
  dropout: number;
}

type Kind = 'bull' | 'zone' | 'early' | 'late';
interface Outcome { kind: Kind; points: number; months: number; mult: number }

const NORMAL = [
  { de: 'Büroleitung', en: 'Office manager' },
  { de: 'Buchhalter/in', en: 'Accountant' },
  { de: 'Lagerleitung', en: 'Warehouse lead' },
  { de: 'Vertriebsassistenz', en: 'Sales assistant' },
  { de: 'Personalreferent/in', en: 'HR officer' },
  { de: 'Einkäufer/in', en: 'Buyer' },
];
const SHORT = [
  { de: 'Elektromeister/in', en: 'Master electrician' },
  { de: 'Schweißer/in', en: 'Welder' },
  { de: 'Berufskraftfahrer/in', en: 'Truck driver' },
  { de: 'Pflegefachkraft', en: 'Nurse' },
  { de: 'Anlagenmechaniker/in SHK', en: 'Heating engineer' },
  { de: 'Mechatroniker/in', en: 'Mechatronics technician' },
  { de: 'Bauleiter/in Tiefbau', en: 'Site manager' },
  { de: 'Fachinformatiker/in', en: 'IT specialist' },
];

const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
};

function makeRounds(): Round[] {
  const n = shuffle(NORMAL), s = shuffle(SHORT);
  let ni = 0, si = 0;
  const out: Round[] = [];
  LEVELS.forEach((L, level) => {
    for (let k = 0; k < PER_LEVEL; k++) {
      const shortage = L.lead === 'short' || (L.lead === 'mix' && k === 1);
      const lead = shortage ? 12 : 6;
      const start = lead + L.zone + 20;
      // The second person of a level walks a little faster.
      const speed = L.speed + k * 0.5;
      // A surprise comes before the zone and still leaves the zone reachable afterwards.
      const lo = lead + L.zone + JUMP + 3, hi = start - 3;
      const surpriseAt = L.surprise ? lo + Math.random() * (hi - lo) : null;
      out.push({
        level, shortage, lead, start, speed, zone: L.zone, fog: !!L.fog, surpriseAt,
        role: shortage ? s[si++ % s.length] : n[ni++ % n.length],
        dropout: L.dropout ? DROPOUT : 0,
      });
    }
  });
  return out;
}

/** Months of handover (months left when the newcomer arrives) → result. Negative = the job was empty. */
function judge(handover: number, zone: number): { kind: Kind; base: number; months: number } {
  if (handover < -0.5) { const g = Math.max(1, Math.round(-handover)); return { kind: 'late', base: Math.max(0, 40 - 10 * g), months: g }; }
  if (handover <= zone + 0.5) return Math.abs(handover - zone / 2) <= 0.6 ? { kind: 'bull', base: 150, months: 0 } : { kind: 'zone', base: 100, months: 0 };
  const e = Math.max(1, Math.round(handover - zone));
  return { kind: 'early', base: Math.max(10, 60 - 10 * e), months: e };
}
const isHit = (k: Kind) => k === 'bull' || k === 'zone';

/* ---------------- scene geometry (SVG units) ---------------- */

const ROAD_X = 36;
const EXIT_X = 446;
const ROAD_Y = 196;
const FEET_Y = 204;

/* ---------------- game ---------------- */

type Phase = 'intro' | 'level' | 'run' | 'result' | 'end';
type Flash = 'surprise' | 'dropout' | null;

function RunwayGame({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n();
  const [rounds, setRounds] = useState(makeRounds);
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>('intro');
  const [m, setM] = useState(0);
  const [press, setPress] = useState<number | null>(null);
  const [surprised, setSurprised] = useState(false);
  const [dropped, setDropped] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);
  const [results, setResults] = useState<Outcome[]>([]);
  const [lives, setLives] = useState(LIVES);
  const [best, setBest] = useState(bestScore);
  const head = useRef<HTMLHeadingElement>(null);
  const hireBtn = useRef<HTMLButtonElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);
  /** Exact clock, kept outside React so a press is measured at the moment it happens, not at the last render. */
  const mRef = useRef(0);
  const frameAt = useRef(0);
  const pressed = useRef(false);
  const r = rounds[idx];

  // Focus follows the action, so Space or Enter always does the obvious thing.
  useEffect(() => {
    if (phase === 'run') hireBtn.current?.focus();
    else if (phase === 'result' || phase === 'level') nextBtn.current?.focus();
    else head.current?.focus();
  }, [phase, idx]);

  // The clock: months left count down while the round runs.
  useEffect(() => {
    if (phase !== 'run') return;
    let raf = 0;
    frameAt.current = performance.now();
    // Real elapsed time, so the game keeps its speed on a slow or stuttering device. Only a very long
    // gap (the tab was in the background) is cut short, and the clock restarts when the tab is back.
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.5, (now - frameAt.current) / 1000);
      frameAt.current = now;
      mRef.current -= dt * r.speed;
      setM(mRef.current);
      raf = requestAnimationFrame(tick);
    };
    const onVisible = () => { if (!document.hidden) frameAt.current = performance.now(); };
    document.addEventListener('visibilitychange', onVisible);
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVisible); };
  }, [phase, r.speed]);

  // Short messages for the twists disappear on their own.
  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(id);
  }, [flash]);

  const effLead = r.lead + r.dropout;

  // Round rules.
  useEffect(() => {
    if (phase !== 'run') return;
    // Surprise exit: the person suddenly leaves earlier.
    if (r.surpriseAt !== null && !surprised && press === null && m <= r.surpriseAt) {
      setSurprised(true);
      setFlash('surprise');
      mRef.current -= JUMP;
      setM(mRef.current);
      return;
    }
    // Risky market: halfway through the search the candidate says no.
    if (r.dropout && press !== null && !dropped && press - m >= r.lead / 2) {
      setDropped(true);
      setFlash('dropout');
    }
    // Nobody hired by retirement: the search starts then (too late).
    if (press === null && m <= 0) { pressed.current = true; setPress(0); return; }
    // The round ends once the person has retired and the newcomer has arrived.
    if (press !== null && m <= Math.min(0, press - effLead)) {
      const j = judge(press - effLead, r.zone);
      let streak = 1;
      for (let i = results.length - 1; i >= 0 && isHit(results[i].kind); i--) streak++;
      const mult = isHit(j.kind) ? MULT[Math.min(streak, MULT.length) - 1] : 1;
      setResults(rs => [...rs, { kind: j.kind, points: Math.round(j.base * mult), months: j.months, mult }]);
      if (j.kind === 'late') setLives(v => v - 1);
      setPhase('result');
    }
  }, [m, press, phase, r, surprised, dropped, effLead, results]);

  const startRound = (i: number, rs = rounds) => {
    setIdx(i);
    mRef.current = rs[i].start;
    pressed.current = false;
    setM(rs[i].start);
    setPress(null);
    setSurprised(false);
    setDropped(false);
    setFlash(null);
    setPhase('run');
  };
  const total = results.reduce((a, o) => a + o.points, 0);
  const finish = () => {
    if (total > bestScore) bestScore = total;
    setBest(bestScore);
    setPhase('end');
  };
  /** Measures the press at this exact moment: the last frame's value minus the time since that frame. */
  const hire = () => {
    if (phase !== 'run' || pressed.current) return;
    pressed.current = true;
    const since = Math.min(0.5, (performance.now() - frameAt.current) / 1000);
    setPress(Math.max(0, mRef.current - since * r.speed));
  };
  // Mouse and touch count when the finger goes down (a click only fires on release, which felt late).
  const onPointer = (e: PointerEvent) => { if (e.button === 0) hire(); };
  // Space normally fires on key release; take it (and Enter) on key down instead.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) hire(); }
  };
  const next = () => {
    if (lives <= 0 || idx + 1 >= rounds.length) return finish();
    if (rounds[idx + 1].level !== r.level) { setIdx(idx + 1); setPhase('level'); return; }
    startRound(idx + 1);
  };
  const again = () => { const rs = makeRounds(); setRounds(rs); setResults([]); setLives(LIVES); startRound(0, rs); };

  const last = results[results.length - 1];
  let streak = 0;
  for (let i = results.length - 1; i >= 0 && isHit(results[i].kind); i--) streak++;
  const won = results.length === rounds.length && lives > 0;

  /* scene positions */
  const X = (months: number) => EXIT_X - (Math.max(0, months) / r.start) * (EXIT_X - ROAD_X);
  // Rounded to the nearest month, the same way the result is judged, so "12" really means month 12.
  const left = Math.max(0, Math.round(m));
  const arrival = press !== null ? press - effLead : null;
  const arrived = arrival !== null && m <= arrival;
  const retired = m <= 0;
  const searchLen = r.lead + (dropped ? r.dropout : 0);
  const hiringPct = press !== null && !arrived ? Math.min(100, ((press - m) / searchLen) * 100) : 0;
  const showZone = !r.fog || press !== null;
  // The zone already includes the months a dropped-out candidate costs, so hitting it is always right.
  const zoneL = X(effLead + r.zone), zoneR = X(effLead), bullL = X(effLead + r.zone / 2 + 0.6), bullR = X(effLead + r.zone / 2 - 0.6);
  const ticks: number[] = [];
  for (let k = 0; k <= r.start; k += 6) ticks.push(k);
  const minor: number[] = [];
  for (let k = 0; k <= r.start; k++) minor.push(k);

  const kindText = (o: Outcome) => (o.kind === 'bull' ? t('gBull') : o.kind === 'zone' ? t('gPerfect') : o.kind === 'early' ? t('gEarly', o.months) : t('gLate', o.months));
  const stars = won && total >= 2500 ? 3 : total >= 1200 ? 2 : 1;
  const count = (k: Kind) => results.filter(o => o.kind === k).length;
  const levelName = (i: number) => t(('lvl_' + LEVELS[i].key) as 'lvl_warm');
  const levelText = (i: number) => t(('lvlP_' + LEVELS[i].key) as 'lvlP_warm');
  const hearts = (
    <span className="game-lives" role="img" aria-label={t('gameLives', lives, LIVES)}>
      {Array.from({ length: LIVES }, (_, i) => <span key={i} className={i < lives ? 'on' : 'off'}>♥</span>)}
    </span>
  );

  return (
    <section className="game" aria-label={t('gameAria')}>
      <div className="game-top">
        <h2 ref={head} tabIndex={-1}><span className="game-logo">Skill<b>Run</b></span>{phase === 'intro' && <small>{t('gameH')}</small>}</h2>
        {phase !== 'intro' && phase !== 'end' && hearts}
        {phase !== 'intro' && phase !== 'end' && <span className="game-score num" key={total}>{total}</span>}
        <button type="button" className="game-x" onClick={onClose} aria-label={t('gameBack')} title={t('gameBack')}><IconX width={18} height={18} /></button>
      </div>

      {phase === 'intro' && (
        <div className="game-intro">
          <ol className="game-how">
            <li><HowPic kind="walk" /><span className="gh-n" aria-hidden="true">1</span><span>{t('gameHow1')}</span></li>
            <li><HowPic kind="zone" /><span className="gh-n" aria-hidden="true">2</span><span><Rich text={t('gameHow2')} /></span></li>
            <li><HowPic kind="lives" /><span className="gh-n" aria-hidden="true">3</span><span><Rich text={t('gameHow3')} /></span></li>
          </ol>
          <p className="game-levels-hint">{t('gameHowLevels', LEVELS.length)}</p>
          <button type="button" className="game-go" onClick={() => startRound(0)}><IconPlay width={18} height={18} /> {t('gameGo')}</button>
          {best > 0 && <p className="game-best">{t('gameBest', best)}</p>}
        </div>
      )}

      {phase === 'level' && (
        <div className="game-level" key={r.level}>
          <p className="game-levelup">{t('gameLevelUp')}</p>
          <p className="game-level-n">{t('gameLevel', r.level + 1, LEVELS.length)}</p>
          <h3>{levelName(r.level)}</h3>
          <p>{levelText(r.level)}</p>
          <button ref={nextBtn} type="button" className="game-hire" onClick={() => startRound(idx)}>{t('gameStartLevel')}</button>
        </div>
      )}

      {(phase === 'run' || phase === 'result') && (
        <>
          <div className="game-hud">
            <div className="game-lvl">
              <span className="game-lvl-n">{t('gameLevelShort', r.level + 1)}</span>
              <span>{levelName(r.level)}</span>
              {streak >= 2 && <span className="game-mult" key={streak}>×{MULT[Math.min(streak, MULT.length) - 1]}</span>}
            </div>
            <div className="game-who">
              <b>{r.role[lang]}</b>
              {r.shortage && <span className="game-tag">{t('gameShortTag')}</span>}
            </div>
          </div>

          <div className="game-stage" onPointerDown={onPointer}>
            <svg className={'game-svg' + (phase === 'run' ? ' running' : '') + (flash === 'surprise' ? ' shake' : '')} viewBox="0 0 520 270" aria-hidden="true">
              <defs>
                <radialGradient id="gw-sun"><stop offset=".5" stopColor="#FFE7A8" /><stop offset="1" stopColor="#FFE7A8" stopOpacity="0" /></radialGradient>
                <linearGradient id="gw-zone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4ADE80" stopOpacity=".95" /><stop offset="1" stopColor="#16A34A" stopOpacity=".75" /></linearGradient>
              </defs>
              <circle className="gw-sunglow" cx={EXIT_X + 30} cy="108" r="70" fill="url(#gw-sun)" />
              <circle cx={EXIT_X + 30} cy="108" r="30" fill="#FFD98A" />
              <g className="gw-cloud a"><ellipse cx="110" cy="58" rx="40" ry="10" fill="#fff" opacity=".14" /><ellipse cx="136" cy="50" rx="24" ry="9" fill="#fff" opacity=".14" /></g>
              <g className="gw-cloud b"><ellipse cx="300" cy="34" rx="34" ry="9" fill="#fff" opacity=".1" /></g>
              <g fill="#3A1A63">
                <rect x="20" y="120" width="40" height="80" /><rect x="66" y="96" width="34" height="104" /><rect x="106" y="132" width="46" height="68" />
                <rect x="300" y="126" width="40" height="74" /><rect x="346" y="104" width="36" height="96" />
              </g>
              <text x={EXIT_X + 30} y="62" textAnchor="middle" className="gw-exit-t">{t('gameExit')}</text>

              {/* road */}
              <rect x="10" y={ROAD_Y} width="500" height="48" rx="10" fill="#1E0B33" />
              <line className="gw-road" x1="20" y1={ROAD_Y + 24} x2="500" y2={ROAD_Y + 24} stroke="#CAAF66" strokeWidth="3" strokeDasharray="18 16" strokeLinecap="round" />
              <rect x={EXIT_X - 2} y={ROAD_Y - 64} width="4" height="112" rx="2" fill="#FFD98A" />
              <path d={`M${EXIT_X + 2} ${ROAD_Y - 64} l22 8 -22 8z`} fill="#FFD98A" />

              {/* green zone with its bullseye; hidden in fog until you hire */}
              {showZone && (
                <g className={'gw-zone' + (press !== null ? ' used' : '') + (r.fog ? ' revealed' : '')}>
                  <rect x={zoneL} y={ROAD_Y + 4} width={zoneR - zoneL} height="40" rx="8" fill="url(#gw-zone)" />
                  <rect x={bullL} y={ROAD_Y + 4} width={bullR - bullL} height="40" rx="4" className="gw-bull" />
                  {press === null && <>
                    <text x={(zoneL + zoneR) / 2} y={ROAD_Y - 72} textAnchor="middle" className="gw-zone-t">{t('gameZone')}</text>
                    <path className="gw-arrow" d={`M${(zoneL + zoneR) / 2 - 6} ${ROAD_Y - 64} h12 l-6 8z`} fill="#4ADE80" />
                  </>}
                </g>
              )}
              {r.fog && press === null && (
                <g className="gw-fog">
                  <rect x="10" y={ROAD_Y - 90} width={EXIT_X - 20} height="140" rx="20" fill="#C9B7DE" opacity=".22" />
                  <ellipse className="gw-fog-a" cx="140" cy={ROAD_Y - 10} rx="120" ry="34" fill="#E9DDF7" opacity=".28" />
                  <ellipse className="gw-fog-b" cx="320" cy={ROAD_Y + 10} rx="130" ry="30" fill="#E9DDF7" opacity=".24" />
                </g>
              )}

              {minor.map(k => <line key={'m' + k} x1={X(k)} x2={X(k)} y1={ROAD_Y + 48} y2={ROAD_Y + (k % 6 ? 52 : 55)} className="gw-mtick" />)}
              {ticks.map(k => <text key={k} x={X(k)} y="262" textAnchor="middle" className="gw-tick">{k}</text>)}

              {press !== null && <circle cx={X(press)} cy={ROAD_Y + 24} r="6" className="gw-press" />}

              {retired && !arrived && (
                <g className="gw-empty">
                  <rect x={EXIT_X - 44} y={FEET_Y - 66} width="34" height="62" rx="8" fill="none" stroke="#F87171" strokeWidth="2.5" strokeDasharray="5 5" />
                  <text x={EXIT_X - 27} y={FEET_Y - 74} textAnchor="middle" className="gw-empty-t">!</text>
                </g>
              )}

              {arrived && <Figure x={retired ? EXIT_X - 27 : X(m) - 34} hat="#fff" shirt="#F1ECF7" cls={'gw-new' + (phase === 'run' && !retired ? ' walking' : '')} />}
              {!retired && <Figure x={X(m)} hat="#CAAF66" shirt="#8B6BB5" cls={'gw-old' + (phase === 'run' ? ' walking' : '') + (flash === 'surprise' ? ' dash' : '')} />}
              {flash === 'surprise' && !retired && <text x={X(m)} y={FEET_Y - 80} textAnchor="middle" className="gw-bang">!</text>}
            </svg>

            {flash && phase === 'run' && (
              <div className={'game-flash ' + flash} role="status">{flash === 'surprise' ? t('gSurprise', JUMP) : t('gDropout', r.dropout)}</div>
            )}

            {phase === 'result' && last && (
              <div className={'game-banner ' + last.kind} role="status">
                <b>{kindText(last)}</b>
                <span className="num">+{last.points}</span>
                {last.mult > 1 && <span className="game-combo">{t('gameCombo', last.mult)}</span>}
                {last.kind === 'late' && <span className="game-lost">{lives > 0 ? t('gameLifeLost') : t('gameOver')}</span>}
              </div>
            )}
            {phase === 'result' && last && isHit(last.kind) && <Confetti key={idx} />}
          </div>

          <div className="game-controls">
            {phase === 'run' && press === null && (
              <>
                <div className="game-info">
                  <span className="game-months"><b className="num">{left}</b> {t('gameLeft')}</span>
                  <span className={'game-takes' + (r.shortage ? ' short' : '')}>{r.dropout ? t('gameTakesRisk', r.lead, r.dropout) : t('gameTakes', r.lead)}</span>
                </div>
                <button ref={hireBtn} type="button" className="game-hire" onPointerDown={e => { e.stopPropagation(); onPointer(e); }} onKeyDown={onKey} onClick={hire}>{t('gameHire')}</button>
              </>
            )}
            {phase === 'run' && press !== null && (
              <div className={'game-progress' + (flash === 'dropout' ? ' setback' : '')}>
                <span>{dropped ? t('gameHiring2') : t('gameHiring')}</span>
                <div className="gp-track"><div className="gp-fill" style={{ width: hiringPct + '%' }} /></div>
              </div>
            )}
            {phase === 'result' && (
              <button ref={nextBtn} type="button" className="game-hire" onClick={next}>
                {lives <= 0 || idx + 1 >= rounds.length ? t('gameResults') : rounds[idx + 1].level !== r.level ? t('gameNextLevel') : t('gameNext')}
              </button>
            )}
          </div>
        </>
      )}

      {phase === 'end' && (
        <div className="game-end">
          <p className="game-end-h">{won ? t('gameWin') : t('gameOver')}</p>
          <p className="game-stars" role="img" aria-label={t('gameStars', stars)}>
            {[0, 1, 2].map(i => <span key={i} className={i < stars ? 'on' : ''}>★</span>)}
          </p>
          <p className="game-final num">{t('gamePoints', total)}</p>
          <p className="game-msg">{won ? t('gameEnd3') : t('gameReached', r.level + 1, LEVELS.length)}{best === total && total > 0 ? ' ' + t('gameNewBest') : ' ' + t('gameBest', best)}</p>
          <ul className="game-stats">
            <li className="bull"><b className="num">{count('bull')}</b>{t('gStatBull')}</li>
            <li className="zone"><b className="num">{count('zone')}</b>{t('gStatZone')}</li>
            <li className="early"><b className="num">{count('early')}</b>{t('gStatEarly')}</li>
            <li className="late"><b className="num">{count('late')}</b>{t('gStatLate')}</li>
          </ul>
          <p className="game-lesson">{t('gameLesson')}</p>
          <div className="game-end-btns">
            <a className="game-go" href="#calculator" onClick={onClose}>{t('gameCta')}</a>
            <button type="button" className="game-again" onClick={again}>{t('gameAgain')}</button>
          </div>
          {won && <Confetti />}
        </div>
      )}
    </section>
  );
}

const HEART = 'M8 14.2 2.3 8.6A3.5 3.5 0 0 1 8 4a3.5 3.5 0 0 1 5.7 4.6z';

/** Small pictures for the "how to play" steps, drawn in the same style as the game itself. */
function HowPic({ kind }: { kind: 'walk' | 'zone' | 'lives' }) {
  return (
    <svg className={'gh-pic ' + kind} viewBox="0 0 72 44" aria-hidden="true">
      {kind !== 'lives' && <>
        <rect x="2" y="30" width="68" height="10" rx="3" fill="#1E0B33" />
        <line x1="6" y1="35" x2="66" y2="35" stroke="#CAAF66" strokeWidth="1.2" strokeDasharray="4 3" opacity=".7" />
      </>}
      {kind === 'walk' && <>
        <rect x="61" y="10" width="1.6" height="22" rx=".8" fill="#FFD98A" />
        <path d="M62.6 10l7 2.6-7 2.6z" fill="#FFD98A" />
        <g className="gh-walker">
          <path d="M14 32V21a6 6 0 0 1 12 0v11z" fill="#8B6BB5" />
          <circle cx="20" cy="11" r="4" fill="#E8B88E" />
          <path d="M15.5 10a4.5 4.5 0 0 1 9 0z" fill="#CAAF66" />
        </g>
      </>}
      {kind === 'zone' && <>
        <rect className="gh-zone" x="16" y="31" width="40" height="8" rx="2.5" fill="#4ADE80" />
        <rect x="31" y="31" width="10" height="8" rx="1.5" fill="#BBF7D0" />
        <circle className="gh-tap" cx="36" cy="18" r="7" fill="none" stroke="#fff" strokeWidth="1.6" />
        <circle cx="36" cy="18" r="2.6" fill="#fff" />
      </>}
      {kind === 'lives' && <>
        {/* Outer groups place the hearts; the CSS animation moves only the inner shape. */}
        {/* Each slot: a dashed outline (the empty life) under a full heart; hearts 3, then 2 fade away, one is left. */}
        {[6, 26, 46].map((x, i) => (
          <g key={x} transform={`translate(${x} 10) scale(1.35)`}>
            {i > 0 && <path className="gh-lost" d={HEART} fill="none" stroke="#F87171" strokeWidth="1.1" strokeDasharray="1.8 1.3" />}
            <path className={'gh-heart h' + (i + 1)} d={HEART} fill="#F87171" stroke="#F87171" strokeWidth="1.3" strokeLinejoin="round" />
          </g>
        ))}
      </>}
    </svg>
  );
}

/** A worker on the road. The outer group places it, the inner group carries the CSS animation. */
function Figure({ x, hat, shirt, cls }: { x: number; hat: string; shirt: string; cls: string }) {
  return (
    <g transform={`translate(${x - 15} ${FEET_Y - 68})`}>
      <g className={'gw-fig ' + cls}>
        <path d="M4 68V41a11 11 0 0 1 22 0v27z" fill={shirt} />
        <rect x="4" y="49" width="22" height="4" fill="#CAAF66" opacity=".85" />
        <circle cx="15" cy="23" r="7" fill="#E8B88E" />
        <path d="M7 21a8 8 0 0 1 16 0z" fill={hat} />
        <rect x="4" y="20" width="22" height="3" rx="1.5" fill={hat} />
      </g>
    </g>
  );
}

const CONFETTI_COLORS = ['#CAAF66', '#FFD98A', '#4ADE80', '#fff', '#C4A5F0', '#F9A8D4'];

/** Decorative burst for perfect timing. Hidden with reduced motion (all animations stop there). */
function Confetti() {
  const [bits] = useState(() => Array.from({ length: 36 }, (_, i) => ({
    left: 30 + Math.random() * 40,
    dx: (Math.random() - 0.5) * 360,
    dy: 160 + Math.random() * 160,
    r: (Math.random() - 0.5) * 900,
    delay: Math.random() * 0.15,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    round: i % 3 === 0,
  })));
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <i key={i} className={b.round ? 'round' : ''} style={{ left: b.left + '%', background: b.color, animationDelay: b.delay + 's', '--dx': b.dx + 'px', '--dy': b.dy + 'px', '--r': b.r + 'deg' } as CSSProperties} />
      ))}
    </div>
  );
}
