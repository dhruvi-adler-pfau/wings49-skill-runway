import { createContext, Fragment, useContext, type ReactNode } from 'react';
import de from './de.json';
import en from './en.json';

export type Lang = 'de' | 'en';
export const LANGS: Lang[] = ['de', 'en'];
export const DEFAULT_LANG: Lang = 'de';

type Dict = typeof de;
export type TextKey = { [K in keyof Dict]: Dict[K] extends string ? K : never }[keyof Dict];

const DICTS: Record<Lang, Dict> = { de, en: en as Dict };

export const isLang = (v: unknown): v is Lang => v === 'de' || v === 'en';

/** Text lookup with {0} {1} … placeholders. German is the fallback. */
export function translate(lang: Lang, key: TextKey, ...args: (string | number)[]): string {
  let s = (DICTS[lang][key] ?? DICTS.de[key] ?? key) as string;
  args.forEach((a, i) => { s = s.split('{' + i + '}').join(String(a)); });
  return args.length ? singular(s) : s;
}

const ONE: Record<string, string> = { months: 'month', years: 'year', Monate: 'Monat', Monaten: 'Monat', Jahre: 'Jahr', Jahren: 'Jahr' };
/** "1 months" → "1 month", "in 1 Monaten" → "in 1 Monat"; 11, 21 or 1,5 are left alone. */
export const singular = (s: string): string =>
  s.replace(/(^|[^\d.,])1 (months|Monaten|Monate|years|Jahren|Jahre)(?![\p{L}])/gu, (_, pre: string, w: string) => pre + '1 ' + ONE[w]);

export const monthNames = (lang: Lang): string[] => DICTS[lang].mons;

/** Number with one decimal in the language's style: 2,7 (DE) or 2.7 (EN). */
export function fmt1(n: number, lang: Lang): string {
  if (!Number.isFinite(n)) return '–';
  return (Math.round((n + 1e-9) * 10) / 10).toFixed(1).replace('.', DICTS[lang].dec);
}
export function fmt2(n: number, lang: Lang): string {
  return (Math.round(n * 100) / 100).toFixed(2).replace('.', DICTS[lang].dec);
}

export interface I18n {
  lang: Lang;
  t: (key: TextKey, ...args: (string | number)[]) => string;
  setLang: (l: Lang) => void;
}

export const I18nContext = createContext<I18n>({ lang: DEFAULT_LANG, t: (k, ...a) => translate(DEFAULT_LANG, k, ...a), setLang: () => {} });
export const useI18n = () => useContext(I18nContext);

/**
 * Renders a text that may contain <b>…</b> and {0}… placeholders that are React nodes.
 * No HTML from texts is ever injected, so texts cannot break the page or open an XSS hole.
 */
export function Rich({ text, args = [] }: { text: string; args?: ReactNode[] }) {
  const parts: ReactNode[] = [];
  let key = 0;
  // Without args, {0} in user text (e.g. a job title) is shown as typed.
  const withArgs = (s: string): ReactNode[] =>
    !args.length ? [<Fragment key={key++}>{s}</Fragment>] : s.split(/(\{\d\})/).map(p => {
      const m = /^\{(\d)\}$/.exec(p);
      return <Fragment key={key++}>{m ? args[+m[1]] : p}</Fragment>;
    });
  text.split(/(<b>[\s\S]*?<\/b>)/).forEach(seg => {
    const m = /^<b>([\s\S]*)<\/b>$/.exec(seg);
    if (m) parts.push(<strong key={key++}>{withArgs(m[1])}</strong>);
    else if (seg) parts.push(...withArgs(seg));
  });
  return <>{parts}</>;
}
