import { NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BarChart3, Flag, Users, Settings, ScrollText, Wrench, Radio, ShieldCheck } from 'lucide-react';

import { cn } from '@/lib/utils';

const TABS = [
  { to: '/admin', key: 'dashboard', icon: BarChart3, end: true },
  { to: '/admin/issues', key: 'issues', icon: Flag },
  { to: '/admin/helpers', key: 'helpers', icon: Wrench },
  { to: '/admin/users', key: 'users', icon: Users },
  { to: '/admin/dispatch', key: 'dispatch', icon: ShieldCheck },
  { to: '/admin/social', key: 'social', icon: Radio },
  { to: '/admin/settings', key: 'settings', icon: Settings },
  { to: '/admin/audit', key: 'audit', icon: ScrollText },
];

export default function AdminLayout() {
  const { t } = useTranslation();
  return (
    <div className="wrap py-5 lg:py-9">
      <div className="flex flex-col gap-5 lg:flex-row lg:gap-8">
        <aside className="min-w-0 lg:w-52 lg:shrink-0">
          <p className="kicker mb-4"><ShieldCheck size={17} />{t('admin.title')}</p>
          <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col" aria-label={t('admin.title')}>
          {TABS.map(({ to, key, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cn(
                'flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
                isActive ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-secondary',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t(`admin.tabs.${key}`)}
            </NavLink>
          ))}
          </nav>
        </aside>
        <div className="min-w-0 flex-1">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
