import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BadgeCheck, CalendarCheck, MapPin, Star } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { formatPaise } from '@/features/wallet/money';
import { getStateLabel } from '@/lib/indiaLocations';
import { CATEGORY_ICONS, normalizeLocalCat } from './constants';
import BookServiceDialog from './BookServiceDialog';

export default function HelperCard({ helper, category }) {
  const { t, i18n } = useTranslation();
  const [bookOpen, setBookOpen] = useState(false);
  const Icon = CATEGORY_ICONS[category || normalizeLocalCat(helper.categories[0])] || MapPin;
  const state = getStateLabel(helper.serviceLocation?.state, i18n.language);
  const place = [helper.serviceLocation?.city, state].filter(Boolean).join(', ');
  const canBook = (!helper.isSample || helper.isPractice) && helper.isAvailable;
  const path = '/local/helpers/' + helper._id;

  return (
    <article className="surface-card-hover flex min-w-0 flex-col p-5">
      <Link to={path} className="group flex items-start gap-3">
        {helper.photoUrl ? (
          <img src={helper.photoUrl} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" loading="lazy" />
        ) : (
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#fdf1da] text-[#a34c1f]">
            <Icon size={22} aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          <h3 className="flex items-start gap-1.5 text-[17px] font-bold leading-tight tracking-tight group-hover:text-primary">
            <span>{helper.displayName}</span>
            {!helper.isSample && <BadgeCheck size={18} className="mt-0.5 shrink-0 fill-primary text-white" aria-label={t('local.verification.VERIFIED')} />}
          </h3>
          <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin size={14} className="shrink-0" />
            {[place, typeof helper.distanceM === 'number' && t('local.radiusKm', { km: (helper.distanceM / 1000).toFixed(1) })].filter(Boolean).join(' · ')}
          </p>
        </div>
      </Link>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {helper.isPractice ? <span className="chip">{t('practice.title')}</span> : helper.servesBitMesra && <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">{t('campus.serves')}</span>}
        {helper.categories.map(key => (
          <span key={key} className="rounded-lg bg-secondary px-2.5 py-1 text-xs font-semibold text-primary">
            {t(`local.categories.${normalizeLocalCat(key)}`)}
          </span>
        ))}
      </div>
      <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pb-4 pt-4 text-sm">
        <div className="space-y-1 text-muted-foreground">
          {helper.ratingCount > 0 ? (
            <p className="flex items-center gap-1">
              <Star size={15} className="fill-amber-500 text-amber-500" />
              <strong className="text-foreground">{helper.ratingAvg.toFixed(1)}</strong>
              <span>({helper.ratingCount})</span>
            </p>
          ) : <p>{t('local.noReviews')}</p>}
          {!!helper.experienceYears && <p className="text-xs">{t('local.experience', { years: helper.experienceYears })}</p>}
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">{t('bookings.estimatedFee')}</p>
          <p className="text-lg font-bold tabular-nums">{formatPaise(helper.basePricePaise, i18n.language)}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button asChild variant="outline" className="flex-1"><Link to={path}>{t('maps.viewProfile')}</Link></Button>
        <Button type="button" disabled={!canBook} onClick={() => setBookOpen(true)} className="flex-1">
          {canBook && <CalendarCheck aria-hidden="true" />}
          {helper.isSample && !helper.isPractice ? t('local.sample') : canBook ? t('bookings.bookNow') : t('local.unavailable')}
        </Button>
      </div>
      {bookOpen && <BookServiceDialog helper={helper} initialCategory={category} open onClose={() => setBookOpen(false)} />}
    </article>
  );
}
