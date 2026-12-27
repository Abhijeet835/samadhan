import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

export default function Logo({ className }) {
  const { t } = useTranslation();
  return (
    <Link to="/" className={cn('inline-flex items-center gap-1.5 rounded-md text-primary sm:gap-2', className)}>
      <img src="/favicon.svg" alt="" width="36" height="40" className="w-8 sm:w-9" />
      <span className="font-display text-[1.35rem] font-bold tracking-[-.05em] sm:text-[1.7rem]">{t('app.name')}</span>
    </Link>
  );
}
