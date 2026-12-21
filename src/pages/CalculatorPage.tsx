import { Calculator } from '../calculator/Calculator';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { IconCheck, IconEyeOff, IconLock, IconShield, IconUserX } from '../components/Icons';
import { HeroVisual } from '../components/RunwayGame';
import { useI18n } from '../i18n';

export function CalculatorPage() {
  const { t } = useI18n();
  return (
    <>
      <section className="hero" id="top">
        <div className="wrap hero-in">
          <div className="hero-copy">
            <p className="eyebrow">{t('eyebrow')}</p>
            <h1>{t('h1')}</h1>
            <p className="big">{t('heroP')}</p>
            <div className="hero-btns">
              <a className="btn-light" href="#calculator">{t('heroTry')}</a>
              <a className="btn-line" href="#how">{t('heroHow')}</a>
            </div>
            <ul className="chips">
              <li><IconCheck width={16} height={16} /> {t('chip1')}</li>
              <li><IconCheck width={16} height={16} /> {t('chip2')}</li>
              <li><a href="#privacy"><IconShield width={16} height={16} /> {t('chip3')}</a></li>
            </ul>
          </div>
          <HeroVisual />
        </div>
      </section>

      <section className="sect how" id="how" aria-labelledby="sr-how-h">
        <div className="wrap">
          <div className="sect-head reveal">
            <h2 id="sr-how-h">{t('howT')}</h2>
            <p>{t('howSub')}</p>
          </div>
          <ol className="steps3">
            <li className="reveal"><span className="n">1</span><h3>{t('s1h')}</h3><p>{t('s1p')}</p></li>
            <li className="reveal"><span className="n">2</span><h3>{t('s2h')}</h3><p>{t('s2p')}</p></li>
            <li className="reveal"><span className="n">3</span><h3>{t('s3h')}</h3><p>{t('s3p')}</p></li>
          </ol>
        </div>
      </section>

      <section className="sect privacy" id="privacy" aria-labelledby="sr-priv-h">
        <div className="wrap">
          <div className="sect-head reveal">
            <h2 id="sr-priv-h"><IconShield width={30} height={30} /> {t('privH')}</h2>
            <p>{t('privSub')}</p>
          </div>
          <ul className="priv-grid">
            <li className="reveal"><span className="pv-ico" aria-hidden="true"><IconLock width={24} height={24} /></span><h3>{t('priv1h')}</h3><p>{t('priv1p')}</p></li>
            <li className="reveal"><span className="pv-ico" aria-hidden="true"><IconEyeOff width={24} height={24} /></span><h3>{t('priv2h')}</h3><p>{t('priv2p')}</p></li>
            <li className="reveal"><span className="pv-ico" aria-hidden="true"><IconUserX width={24} height={24} /></span><h3>{t('priv3h')}</h3><p>{t('priv3p')}</p></li>
            <li className="reveal"><span className="pv-ico" aria-hidden="true"><IconCheck width={24} height={24} /></span><h3>{t('priv4h')}</h3><p>{t('priv4p')}</p></li>
          </ul>
        </div>
      </section>

      <section className="sect calc" id="calculator" aria-labelledby="sr-calc-h">
        <div className="wrap">
          <div className="sect-head reveal">
            <h2 id="sr-calc-h">{t('calcT')}</h2>
            <p>{t('calcSub')}</p>
          </div>
          <ErrorBoundary>
            <Calculator />
          </ErrorBoundary>
        </div>
      </section>
    </>
  );
}
