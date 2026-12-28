import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Megaphone, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Neighbourhood from './Neighbourhood';
import './hero.css';

export default function Hero() {
  const { t } = useTranslation();
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <div className="wrap welcome-grid">
        <div className="welcome-copy">
          <p className="welcome-eyebrow"><span aria-hidden="true" />{t('home.eyebrow')}</p>
          <h1 id="welcome-title" className="welcome-title">
            {t('home.lead')}<br />
            {t('home.middle')}{' '}<em className="font-display">{t('home.accent')}
              <svg aria-hidden="true" viewBox="0 0 286 18" preserveAspectRatio="none">
                <path d="M4 13Q138 -4 281 11" fill="none" stroke="#ff9950" strokeWidth="5.5" strokeLinecap="round"/>
              </svg>
            </em>
          </h1>
          <p className="welcome-summary">{t('home.description')}</p>
          <div className="welcome-links">
            <Button asChild size="lg"><Link to="/report"><Megaphone aria-hidden="true" />{t('issues.feed.reportCta')}<ArrowRight className="welcome-arrow" aria-hidden="true" /></Link></Button>
            <Button asChild size="lg" variant="outline"><Link to="/local"><Search aria-hidden="true" />{t('home.findHelp')}</Link></Button>
          </div>
        </div>
        <Neighbourhood />
      </div>
    </section>
  );
}
