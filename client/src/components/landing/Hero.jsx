import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, MapPin, Megaphone, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function Hero() {
  const { t } = useTranslation();
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <div className="wrap relative">
        <div className="welcome-copy">
          <p className="inline-flex items-center gap-2 text-[13px] font-bold tracking-wide text-primary">
            <MapPin className="h-[17px] w-[17px] text-[#c9501b]" strokeWidth={2.5} aria-hidden="true" />
            {t('home.eyebrow')}
          </p>
          <h1 id="welcome-title" className="welcome-title font-display">
            {t('home.lead')}<br />
            {t('home.middle')}{' '}<em>{t('home.accent')}</em>
          </h1>
          <p className="mt-5 max-w-[29rem] text-pretty text-base leading-relaxed text-[#42584e] sm:text-[18px]">
            {t('home.description')}
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-2.5 sm:gap-3">
            <Button asChild size="lg" className="max-sm:px-4 max-sm:text-sm">
              <Link to="/report"><Megaphone aria-hidden="true" />{t('issues.feed.reportCta')}</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="border-primary/40 bg-transparent shadow-none hover:bg-white max-sm:px-4 max-sm:text-sm">
              <Link to="/local"><Wrench aria-hidden="true" />{t('home.findHelp')}</Link>
            </Button>
          </div>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
          <Link to="/report?scope=GENERAL" className="text-link text-sm">{t('general.cta')} <ArrowUpRight aria-hidden="true" size={16} /></Link>
          <Link to="/map" className="inline-flex items-center gap-1.5 rounded text-sm font-semibold text-primary underline-offset-4 hover:underline">
            {t('home.viewMap')} <ArrowUpRight aria-hidden="true" size={16} />
          </Link>
          </div>
        </div>
      </div>
      <img src="/neighbourhood.webp" width="1536" height="1024" alt="" className="welcome-art" fetchpriority="high" />
    </section>
  );
}
