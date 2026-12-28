import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Activity, BriefcaseBusiness, ChevronDown, LogOut, MapPinned, Menu, ShieldCheck, TrendingUp, UserRound, X } from 'lucide-react';

import LanguageToggle from '@/components/LanguageToggle';
import Logo from '@/components/Logo';
import NotificationBell from '@/features/notifications/NotificationBell';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const mainLinks = [
  ['/', 'home'], ['/issues', 'feed'], ['/map', 'map'], ['/local', 'localServices'],
];

export default function Navbar() {
  const { t } = useTranslation();
  const location = useLocation();
  const { user, isAuthenticated, logout, loading } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const menu = useRef(null);
  const trigger = useRef(null);
  const provider = user?.role === 'PROVIDER' || user?.hasHelperProfile;

  useEffect(() => { setExpanded(false); }, [location]);
  useEffect(() => {
    if (!expanded) return;
    const outside = (event) => {
      if (!menu.current?.contains(event.target)) setExpanded(false);
    };
    const escape = (event) => {
      if (event.key === 'Escape') {
        setExpanded(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [expanded]);

  const accountLinks = [
    ...(isAuthenticated ? [
      ['/my-activity', 'nav.myActivity', Activity],
      ['/profile', 'nav.profile', UserRound],
    ] : [['/login', 'nav.login', UserRound]]),
    ...(user?.role === 'ADMIN' ? [['/admin', 'nav.admin', ShieldCheck]] : [
      [provider ? '/local/dashboard' : '/local/register', provider ? 'nav.providerHub' : 'nav.offer', BriefcaseBusiness],
    ]),
    ['/states', 'nav.states', MapPinned], ['/trending', 'nav.trending', TrendingUp],
  ];

  return (
    <header className="sticky top-0 z-[1000] border-b border-[#183b31]/10 bg-white/95 backdrop-blur-lg">
      <div className="wrap flex h-16 items-center justify-between gap-2 max-[380px]:gap-1 max-[380px]:px-3 sm:h-[76px]">
        <Logo className="shrink-0 max-[359px]:[&>span]:text-lg max-[359px]:[&>img]:w-7" />
        <nav aria-label={t('nav.main')} className="hidden items-stretch gap-6 self-stretch lg:flex xl:gap-9">
          {mainLinks.map(([to, key]) => (
            <NavLink key={key} to={to} end={to === '/'}
              className={({ isActive }) => cn('relative flex items-center whitespace-nowrap rounded-sm text-[15px] font-semibold transition-colors hover:text-primary',
                isActive ? 'text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-t-full after:bg-primary' : 'text-[#4b5a52]')}>
              {t(`nav.${key}`)}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-0.5 sm:gap-2">
          <LanguageToggle className="max-[359px]:px-1 max-[359px]:[&>svg]:hidden" />
          <span className="mx-1 hidden h-5 w-px bg-border sm:block" />
          {loading ? <div className="w-10 sm:w-20" /> : isAuthenticated ? (
            <>
              <NotificationBell />
              <Button asChild size="sm" className="hidden lg:inline-flex">
                <Link to="/report">{t('issues.feed.reportCta')}</Link>
              </Button>
            </>
          ) : (
            <>
              <Link to="/login" className="hidden rounded-md px-3 py-2 text-sm font-semibold text-primary hover:underline sm:block">{t('nav.login')}</Link>
              <Button asChild size="sm" className="hidden sm:inline-flex"><Link to="/register">{t('nav.register')}</Link></Button>
              <Link to="/login" className="whitespace-nowrap rounded-full bg-primary px-3 py-2 text-xs font-bold text-white sm:hidden">{t('nav.login')}</Link>
            </>
          )}
          <div className={cn('relative', !isAuthenticated && 'lg:hidden')} ref={menu}>
            <button type="button" onClick={() => setExpanded(!expanded)} ref={trigger}
              className="inline-flex min-h-10 min-w-9 items-center justify-center gap-1 rounded-full text-primary hover:bg-muted sm:px-1"
              aria-label={t('nav.menu')} aria-expanded={expanded} aria-controls={expanded ? 'account-nav' : undefined}>
              {isAuthenticated ? (
                <>
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-[#f9e2b2] font-bold">{user.name?.[0]}</span>
                  <ChevronDown className="hidden h-4 w-4 sm:block" aria-hidden="true" />
                </>
              ) : expanded ? <X size={21} /> : <Menu size={21} />}
            </button>
            {expanded && (
              <nav id="account-nav" aria-label={t('nav.menu')}
                className="absolute right-0 top-full mt-2 max-h-[75vh] w-[min(17rem,90vw)] overflow-auto rounded-2xl border bg-white p-2 text-sm shadow-xl">
                {user && <div className="mb-1 truncate border-b px-3 py-3 font-bold">{user.name}</div>}
                {accountLinks.map(([to, label, Icon]) => (
                  <Link key={to} to={to} className="flex items-center gap-3 rounded-xl px-3 py-3 font-medium hover:bg-muted">
                    <Icon className="h-4 w-4 text-primary" aria-hidden="true" />{t(label)}
                  </Link>
                ))}
                {isAuthenticated ? (
                  <button className="mt-1 flex w-full items-center gap-3 rounded-xl border-t px-3 py-3 font-semibold text-red-700 hover:bg-red-50"
                    type="button" onClick={() => { setExpanded(false); logout(); }}>
                    <LogOut className="h-4 w-4" aria-hidden="true" />{t('auth.logout')}
                  </button>
                ) : (
                  <Button asChild className="mt-1 w-full"><Link to="/register">{t('nav.register')}</Link></Button>
                )}
              </nav>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
