import { useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChartNoAxesCombined, ChevronDown, ChevronLeft, ChevronRight, Map, Plus, TrendingUp } from 'lucide-react';

import { Button } from '@/components/ui/button';
import IssueResults from '@/features/global/IssueResults';
import IssueFilters from '@/features/global/IssueFilters';
import { categoriesFor, ISSUE_STATUSES } from '@/features/global/constants';
import { useIssuesFeed } from '@/features/global/useIssuesFeed';
import { pickIssueText } from '@/features/global/localizeIssue';
import { CategoryBadge } from '@/features/global/StatusBadge';

function ComplaintExamples({ examples }) {
  const { t, i18n } = useTranslation();
  if (!examples?.length) return null;
  return (
    <section aria-labelledby="examples-title" className="mt-10 border-t pt-7">
      <h2 id="examples-title" className="font-display text-2xl font-semibold">{t('examples.title')}</h2>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{t('examples.notice')}</p>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {examples.map(row => {
          const example = pickIssueText(row, i18n.language);
          return (
            <details key={row.title} className="group rounded-2xl border bg-card open:border-primary/40">
              <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl p-5 hover:bg-secondary/50 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <CategoryBadge category={row.category} />
                  <span className="mt-2 block text-base font-semibold leading-snug">{example.title}</span>
                </span>
                <ChevronDown size={20} aria-hidden="true" className="shrink-0 text-primary group-open:rotate-180" />
              </summary>
              <div className="px-5 pb-5 text-sm leading-relaxed">
                <p>{example.description}</p>
                <p className="mb-1 mt-4 font-semibold text-primary">{t('general.outcome')}</p>
                <p>{example.desiredOutcome}</p>
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

function readFilters(params) {
  const filters = {};
  for (const key of ['q', 'state', 'city']) {
    if (params.get(key)) filters[key] = params.get(key).slice(0, 100);
  }
  if (['GENERAL', 'LOCAL'].includes(params.get('scope'))) filters.scope = params.get('scope');
  if (filters.scope === 'GENERAL') { delete filters.city; delete filters.state; }
  if (categoriesFor(filters.scope).includes(params.get('category'))) filters.category = params.get('category');
  if (['true', 'false'].includes(params.get('resolvedOnly'))) filters.resolvedOnly = params.get('resolvedOnly');
  else if (ISSUE_STATUSES.includes(params.get('status')) && params.get('status') !== 'REJECTED') filters.status = params.get('status');
  if (params.get('sort') === 'supporters') filters.sort = 'supporters';
  const page = Number(params.get('page'));
  if (Number.isInteger(page) && page > 1 && page <= 10000) filters.page = page;
  return filters;
}

export default function IssuesPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const filters = useMemo(() => readFilters(search), [search]);
  const feed = useIssuesFeed({ ...filters, includeExamples: true });
  const { pagination } = feed;

  const update = useCallback((patch, replace = false) => {
    const next = { ...filters, page: '', ...patch };
    for (const [k, v] of Object.entries(next)) if (!v || v === 'latest' || (k === 'page' && v === 1)) delete next[k];
    setSearch(next, { replace });
  }, [filters, setSearch]);

  const go = (page) => {
    update({ page });
    window.scrollTo({ top: 0 });
  };
  const clear = () => setSearch({});
  return (
    <div className="wrap py-7 sm:py-10">
      <div className="section-band mb-5 flex flex-wrap items-center gap-4">
        <img width="100" height="100" alt="" src="/conversation.webp" className="hidden w-24 shrink-0 sm:block" />
        <div className="flex-1 basis-[18rem]">
          <h1 className="section-title">{t('issues.feed.title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('issues.feed.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link to="/map"><Map aria-hidden="true" />{t('nav.map')}</Link></Button>
          <Button asChild><Link to={filters.scope === 'GENERAL' ? '/report?scope=GENERAL' : '/report'}><Plus aria-hidden="true" />{t('issues.feed.reportCta')}</Link></Button>
        </div>
      </div>
      <IssueFilters filters={filters} set={update} clear={clear} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-muted-foreground" aria-live="polite">
          {pagination && !feed.loading && t('home.results', { count: pagination.total })}
        </p>
        <div className="flex flex-wrap gap-4">
          <Link to="/states" className="text-link"><ChartNoAxesCombined aria-hidden="true" />{t('nav.states')}</Link>
          <Link to="/trending" className="text-link"><TrendingUp aria-hidden="true" />{t('nav.trending')}</Link>
        </div>
      </div>
      <IssueResults feed={feed} size={6} clear={Object.keys(filters).length ? clear : undefined} />
      {pagination?.totalPages > 1 && (
        <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
          <Button variant="outline" size="sm" disabled={pagination.page <= 1 || feed.loading} onClick={() => go(pagination.page - 1)}>
            <ChevronLeft />{t('issues.feed.prev')}
          </Button>
          <span className="text-sm">{t('issues.feed.page', { page: pagination.page, total: pagination.totalPages })}</span>
          <Button variant="outline" size="sm" disabled={pagination.page >= pagination.totalPages || feed.loading} onClick={() => go(pagination.page + 1)}>
            {t('issues.feed.next')}<ChevronRight />
          </Button>
        </div>
      )}
      {!feed.loading && <ComplaintExamples examples={feed.examples} />}
    </div>
  );
}
