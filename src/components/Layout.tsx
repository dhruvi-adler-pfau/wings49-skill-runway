import { useEffect, useState } from 'react';
import { Rich, useI18n, type Lang } from '../i18n';
import markUrl from '../assets/adler-mark.webp';
import { LEGAL_PAGES, pathFor, type Page } from '../routes';
import { IconMail } from './Icons';

/** Adler & Pfau emblem. Decorative: the brand name is always written next to it. */
export function BrandMark({ size = 40, className = '' }: { size?: number; className?: string }) {
  return <img className={'brand-mark ' + className} src={markUrl} alt="" width={size} height={size} decoding="async" />;
}

export const CONTACT = { email: 'support@wings49.com', web: 'https://wings49.com', webLabel: 'wings49.com' };

function LangSwitch() {
  const { lang, setLang, t } = useI18n();
  const opts: [Lang, string, string][] = [['de', 'DE', 'Deutsch'], ['en', 'EN', 'English']];
  return (
    <div className="lang" role="group" aria-label={t('langLabel') + ' / ' + (lang === 'de' ? 'Language' : 'Sprache')}>
      {opts.map(([l, short, long]) => (
        <button key={l} type="button" lang={l} aria-pressed={lang === l} onClick={() => setLang(l)}>
          <span aria-hidden="true">{short}</span><span className="sr-only">{long}</span>
        </button>
      ))}
    </div>
  );
}

export function SiteHeader({ page }: { page: Page }) {
  const { t, lang } = useI18n();
  const home = pathFor(lang, 'calculator');
  const anchor = (id: string) => (page === 'calculator' ? '#' + id : home + '#' + id);
  // A soft shadow once the page scrolls under the sticky bar.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <header className={'nav' + (scrolled ? ' scrolled' : '')}>
      <div className="wrap nav-in">
        <a className="logo" href={page === 'calculator' ? '#top' : home} title={t('homeAria')}>
          <BrandMark />
          <span className="logo-t"><b>Wings49 HR</b><small>Skill Runway</small></span>
        </a>
        <nav className="links" aria-label={t('navAria')}>
          <a href={anchor('how')}>{t('navHow')}</a>
          <a href={anchor('privacy')}>{t('navPriv')}</a>
          <a href={anchor('calculator')}>{t('navCalc')}</a>
          <a href={anchor('report')}>{t('navReport')}</a>
        </nav>
        <LangSwitch />
      </div>
    </header>
  );
}

export function SiteFooter() {
  const { t, lang } = useI18n();
  const copyright = <span suppressHydrationWarning>© {new Date().getFullYear()} Wings49 · Adler &amp; Pfau</span>;
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div className="foot-brand">
          <BrandMark size={48} className="light" />
          <div><b>Wings49 HR</b><br />Skill Runway</div>
        </div>
        <div className="foot-text">
          <p className="foot-help">
            <IconMail width={18} height={18} />{' '}
            <span>
              <Rich
                text={t('foot2')}
                args={[
                  <a key="m" href={'mailto:' + CONTACT.email}>{CONTACT.email}</a>,
                  <a key="w" href={CONTACT.web} target="_blank" rel="noopener noreferrer">{CONTACT.webLabel}</a>,
                ]}
              />
            </span>
          </p>
          <p>{t('foot1')}</p>
          {LEGAL_PAGES ? (
            <nav className="foot-legal" aria-label={t('footLegal')}>
              <a href={pathFor(lang, 'privacy')}>{t('legalPrivacy')}</a>
              <a href={pathFor(lang, 'imprint')}>{t('legalImprint')}</a>
              {copyright}
            </nav>
          ) : (
            <div className="foot-legal">{copyright}</div>
          )}
        </div>
      </div>
    </footer>
  );
}
