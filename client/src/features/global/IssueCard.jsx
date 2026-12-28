import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, Construction, Droplets, GraduationCap, Landmark, MapPin, PawPrint, Sprout, Trash2, UsersRound, Waves } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { getStateLabel } from '@/lib/indiaLocations';
import { formatRelative } from '@/lib/format';
import { normalizeCategoryKey } from './constants';
import { StatusBadge } from './StatusBadge';
import { pickIssueText } from './localizeIssue';
import { cn } from '@/lib/utils';

const themes = {
  BROKEN_ROADS: [Construction, 'bg-[#ffeedb] text-[#9d4c1a]'],
  SEWAGE_DRAINAGE: [Waves, 'bg-blue-50 text-blue-800'],
  GARBAGE_MANAGEMENT: [Trash2, 'bg-lime-50 text-lime-800'],
  EDUCATION_ADMIN: [GraduationCap, 'bg-teal-50 text-teal-800'],
  SCHOLARSHIPS_BENEFITS: [GraduationCap, 'bg-orange-50 text-orange-800'],
  GOVERNMENT_SERVICES: [Landmark, 'bg-sky-50 text-sky-800'],
  PUBLIC_POLICY: [Landmark, 'bg-violet-50 text-violet-800'],
  WATER_ELECTRICITY: [Droplets, 'bg-sky-50 text-sky-800'],
  STRAY_ANIMALS: [PawPrint, 'bg-amber-50 text-amber-800'],
  EDUCATION_INFRA: [GraduationCap, 'bg-violet-50 text-violet-800'],
  PUBLIC_FACILITIES: [Landmark, 'bg-[#e6f1e6] text-[#206146]'],
  OTHER: [Sprout, 'bg-teal-50 text-teal-800'],
};

export function CategoryIcon({ category }) {
  const [Icon, style] = themes[normalizeCategoryKey(category)] ?? themes.OTHER;
  return (
    <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-[14px]', style)}>
      <Icon size={23} strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

export default function IssueCard({ issue: rawIssue, featured = false }) {
  const { t, i18n } = useTranslation();
  const [failedPhoto, setFailedPhoto] = useState(false);
  const issue = pickIssueText(rawIssue, i18n.language);
  const general = issue.scope === 'GENERAL';
  const place = general ? issue.topic : [issue.location?.city, getStateLabel(issue.location?.state, i18n.language)].filter(Boolean).join(', ') || issue.location?.address;
  const resolved = ['RESOLVED', 'CLOSED'].includes(issue.status);
  const count = issue.supporterCount ?? 0;
  const target = issue.thresholdTarget;
  const showTarget = !general && !resolved && issue.status !== 'REJECTED' && target > 0 && issue.issueType !== 'POOL_FUNDS';
  const photo = issue.photos?.[0];
  return (
    <Link to={`/issues/${issue._id}`} className={cn('surface-card-hover group flex min-w-0 flex-col p-5 sm:p-[22px]', featured && 'issue-feature')}>
      <div className="flex items-center gap-3">
        {photo && !failedPhoto ? (
          <img src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedPhoto(true)}
            className="h-12 w-12 shrink-0 rounded-xl object-cover" />
        ) : <CategoryIcon category={issue.category} />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{t(`issues.categories.${normalizeCategoryKey(issue.category)}`)}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{formatRelative(issue.createdAt, i18n.language)}</p>
        </div>
        <StatusBadge status={issue.status} />
      </div>
      <h3 className="mb-2 mt-5 line-clamp-2 text-[1.18rem] font-bold leading-snug tracking-[-.022em] group-hover:text-primary">{issue.title}</h3>
      {place && <p className="mb-5 flex items-center gap-1.5 text-sm text-muted-foreground">
        {general ? <Landmark size={15} className="shrink-0" aria-hidden="true" /> : <MapPin size={15} className="shrink-0" aria-hidden="true" />}<span className="truncate">{place}</span>
      </p>}
      {featured && general && !resolved && !issue.reviewRequestedAt && <p className="mb-4 max-w-xl text-sm leading-relaxed text-muted-foreground">{t('home.reviewHint')}</p>}
      <div className="mt-auto pt-2">
        {showTarget && <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-[#e8eee9]" aria-hidden="true">
          <div className="h-full rounded-full bg-[#248365]" style={{ width: `${Math.min(100, count * 100 / target)}%` }} />
        </div>}
        <div className="flex items-center justify-between gap-1 text-sm font-semibold text-primary">
          {resolved && issue.resolution?.organizationName ? (
            <span className="flex min-w-0 items-center gap-2"><CheckCircle2 size={17} className="shrink-0" />
              <span className="truncate">{t('resolution.solvedByInline', { org: issue.resolution.organizationName })}</span>
            </span>
          ) : (
            <span className="flex items-center gap-2"><UsersRound size={17} aria-hidden="true" />
              {showTarget && count < target ? t('home.progress', { count, target }) : t('issues.supporters', { count })}
            </span>
          )}
          <ArrowUpRight size={18} className="shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
        </div>
      </div>
    </Link>
  );
}
