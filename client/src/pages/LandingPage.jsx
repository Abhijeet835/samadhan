import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, BadgeCheck, BriefcaseBusiness, CheckCircle2, Clock3, UsersRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import Hero from '@/components/landing/Hero';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import IssueResults from '@/features/global/IssueResults';
import { useIssuesFeed } from '@/features/global/useIssuesFeed';
import { CATEGORY_ICONS } from '@/features/local/constants';

const sections = {
  latest: { icon: Clock3, params: { sort: 'latest' } },
  popular: { icon: UsersRound, params: { sort: 'supporters', resolvedOnly: 'false' } },
  resolved: { icon: CheckCircle2, params: { resolvedOnly: 'true' } },
};
const services = [
  ['PLUMBER_ELECTRICIAN', 'bg-[#f9ead3] text-[#9c4c18]'],
  ['APPLIANCE_REPAIR', 'bg-[#e0efef] text-[#205767]'],
  ['HOUSE_CLEANING', 'bg-[#f3e8e5] text-[#9c4b46]'],
  ['CARPENTER', 'bg-[#e8eddb] text-[#4f6424]'],
  ['PAINTER', 'bg-[#ede7f8] text-[#5e438f]'],
  ['PACKERS_MOVERS', 'bg-[#f9edd1] text-[#8b5414]'],
];

const shortcuts = [
  ['map', '/map', 'map'],
  ['general', '/report?scope=GENERAL', 'conversation'],
  ['activity', '/my-activity', 'checklist'],
];

function Shortcuts() {
  const { t } = useTranslation();
  return (
    <nav className="wrap shortcuts" aria-label={t('home.paths')}>
      {shortcuts.map(([key, href, art]) => (
        <Link key={key} to={href} className={'shortcut shortcut-' + key}>
          <img alt="" src={'/' + art + '.webp'} width="96" height="96" />
          <span className="min-w-0">
            <span className="shortcut-title">{t(`home.${key}Head`)}</span>
            <span className="shortcut-copy">{t(`home.${key}Body`)}</span>
          </span>
          <ArrowUpRight size={18} aria-hidden="true" />
        </Link>
      ))}
    </nav>
  );
}

function Board() {
  const { t } = useTranslation();
  const [active, setActive] = useState('latest');
  const feed = useIssuesFeed({ ...sections[active].params, limit: 3 });
  const link = `/issues?${new URLSearchParams(sections[active].params)}`;
  return (
    <section className="wrap py-10 sm:py-12" aria-labelledby="board-title">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h2 id="board-title" className="section-title">{t('home.board')}</h2>
        <div className="order-last flex w-full flex-wrap gap-2 text-sm lg:order-none lg:ml-auto lg:mr-6 lg:w-auto" role="group" aria-label={t('issues.feed.sortLabel')}>
          {Object.entries(sections).map(([key, { icon: Icon }]) => (
            <button key={key} type="button" aria-pressed={active === key} onClick={() => setActive(key)} className="chip max-sm:gap-1.5 max-sm:px-3 max-sm:text-xs">
              <Icon className="hidden h-4 w-4 sm:block" aria-hidden="true" />
              {t(`home.${key}`)}
            </button>
          ))}
        </div>
        <Link to={link} className="text-link">{t('home.all')}<ArrowRight aria-hidden="true" /></Link>
      </div>
      <IssueResults feed={feed} clear={active === 'latest' ? undefined : () => setActive('latest')} />
    </section>
  );
}

export default function LandingPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const provider = user?.hasHelperProfile || user?.role === 'PROVIDER';

  return (
    <>
      <Hero />
      <Shortcuts />
      <Board />
      <section className="border-y border-border/60 bg-[#eef3ea] py-10 sm:py-14" aria-labelledby="services-title">
        <div className="wrap">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 id="services-title" className="section-title">{t('home.services')}</h2>
            <Link to="/local" className="text-link">{t('home.allServices')}<ArrowRight aria-hidden="true" /></Link>
          </div>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">{t('home.servicesBody')}</p>
          <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {services.map(([key, tone]) => {
              const Icon = CATEGORY_ICONS[key];
              return (
                <Link key={key} to={`/local?category=${key}`} className="surface-card-hover flex flex-col items-center gap-3 px-2 py-5 text-center text-sm font-bold">
                  <span className={`grid h-12 w-12 place-items-center rounded-full ${tone}`}><Icon strokeWidth={1.7} aria-hidden="true" /></span>
                  {t(`local.categories.${key}`)}
                </Link>
              );
            })}
          </div>
          {user?.role !== 'ADMIN' && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#104d40] p-5 text-white sm:p-6">
              <p className="flex items-center gap-3 font-semibold"><BadgeCheck className="shrink-0 text-[#f8c575]" aria-hidden="true" />
                {t(provider ? 'home.manage' : 'home.provider')}
              </p>
              <Button asChild variant="outline" size="sm"><Link to={provider ? '/local/dashboard' : '/local/register'}>
                <BriefcaseBusiness aria-hidden="true" />{t(provider ? 'nav.providerHub' : 'nav.offer')}
              </Link></Button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
