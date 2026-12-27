import { Activity, ClipboardList, House, MapPinned, Plus, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

export default function BottomNav() {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const items = [
    ['/', House, 'home'], ['/issues', ClipboardList, 'shortIssues'], ['/report', Plus, 'report'],
    ['/local', Wrench, 'shortServices'],
    isAuthenticated ? ['/my-activity', Activity, 'shortActivity'] : ['/map', MapPinned, 'shortMap'],
  ];
  return (
    <nav aria-label={t('nav.mobile')} className="fixed inset-x-0 bottom-0 z-[995] border-t border-border bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      <div className="mx-auto grid max-w-xl grid-cols-5">
        {items.map(([to, Icon, key]) => (
          <NavLink key={key} to={to} end={to === '/'}
            className={({ isActive }) => cn('flex min-h-[65px] flex-col items-center justify-end gap-1 pb-2 text-[11px] font-semibold',
              isActive ? 'text-primary' : 'text-muted-foreground')}>
            <span className={cn('grid place-items-center', key === 'report' && '-mt-3 h-10 w-10 rounded-full bg-primary text-white ring-4 ring-white')}>
              <Icon className="h-[21px] w-[21px]" aria-hidden="true" />
            </span>
            {t(`nav.${key}`)}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
