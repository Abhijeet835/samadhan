import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight } from 'lucide-react';

import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/features/global/StatusBadge';
import TierBadge from '@/features/global/TierBadge';
import { pickIssueText } from '@/features/global/localizeIssue';
import { formatTxnDate } from '@/features/wallet/money';

const statuses = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'REJECTED'];

export default function AdminIssuesPage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [response, setResponse] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const q = (params.get('q') || '').slice(0, 120);
  const status = statuses.includes(params.get('status')) ? params.get('status') : '';
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1);
  const reviewRequested = params.get('reviewRequested') === 'true';
  const flagged = params.get('flagged') === 'true';
  const exploded = params.get('exploded') === 'true';
  const hasFailedActions = params.get('hasFailedActions') === 'true';

  function change(key, value) {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  useEffect(() => {
    const ctl = new AbortController();
    setResponse(null);
    setFailed(false);
    const timer = setTimeout(() => {
      api.get('/admin/issues', {
        signal: ctl.signal,
        params: {
          page, q: q.trim() || undefined, status: status || undefined, flagged: flagged || undefined, reviewRequested: reviewRequested || undefined,
          exploded: exploded || undefined, hasFailedActions: hasFailedActions || undefined,
        },
      }).then(({ data }) => { if (!ctl.signal.aborted) setResponse(data); })
        .catch(() => { if (!ctl.signal.aborted) setFailed(true); });
    }, q ? 300 : 0);
    return () => { ctl.abort(); clearTimeout(timer); };
  }, [page, q, status, flagged, reviewRequested, exploded, hasFailedActions, retry]);

  return (
    <section>
      <h1 className="section-title">{t('admin.tabs.issues')}</h1>
      <div className="mt-5 grid gap-2 sm:grid-cols-[1fr_auto]">
        <input className="field-input" aria-label={t('admin.searchIssues')} value={q} maxLength={120} type="search"
          placeholder={t('admin.searchIssues')} onChange={e => change('q', e.target.value)} />
        <select className="field-input" aria-label={t('admin.allStatuses')} value={status} onChange={e => change('status', e.target.value)}>
          <option value="">{t('admin.allStatuses')}</option>
          {statuses.map(s => <option key={s} value={s}>{t(`issues.statuses.${s}`)}</option>)}
        </select>
      </div>
      <div className="my-4 flex flex-wrap gap-2">
        <button type="button" className="chip" aria-pressed={reviewRequested} onClick={() => change('reviewRequested', !reviewRequested)}>{t('general.queue')}</button>
        <button type="button" className="chip" aria-pressed={flagged} onClick={() => change('flagged', !flagged)}>{t('admin.flaggedOnly')}</button>
        <button type="button" className="chip" aria-pressed={exploded} onClick={() => change('exploded', !exploded)}>{t('ops.target')}</button>
        <button type="button" className="chip" aria-pressed={hasFailedActions} onClick={() => change('hasFailedActions', !hasFailedActions)}>{t('ops.failed')}</button>
        {params.size > 0 && <button type="button" className="text-link px-2" onClick={() => setParams({})}>{t('local.reset')}</button>}
      </div>
      {failed ? <div className="inline-notice" role="alert">{t('admin.loadFailed')}<button className="text-link" onClick={() => setRetry(n => n + 1)}>{t('common.retry')}</button></div>
        : !response ? <p role="status">{t('common.loading')}</p>
        : !response.items.length ? <p className="quiet-panel text-center">{t('admin.empty')}</p> : (
          <ul className="space-y-2.5">
            {response.items.map(raw => {
              const issue = pickIssueText(raw, i18n.language);
              return (
                <li key={issue._id}>
                  <Link to={'/admin/issues/' + issue._id} className="surface-card-hover block p-4 sm:p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={issue.status} /><TierBadge explosionTriggered={issue.explosionTriggered} />
                      {issue.flagCount > 0 && <span className="text-xs font-semibold text-red-700">{t('ops.flags', { count: issue.flagCount })}</span>}
                      {issue.reviewRequestedAt && <span className="text-xs font-semibold text-primary">{t('issues.timeline.reviewRequested')}</span>}
                      {(issue.failedDispatch + issue.failedSocial) > 0 && <span className="text-xs font-semibold text-amber-800">{t('ops.failed')}</span>}
                      <ArrowUpRight className="ml-auto" size={18} />
                    </div>
                    <h2 className="my-2 text-lg font-bold leading-tight">{issue.title}</h2>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <span>{issue.topic || issue.city || t(`issues.categories.${issue.category}`)}</span>
                      <span>{formatTxnDate(issue.createdAt, i18n.language)}</span>
                      <b className="text-primary sm:ml-auto">{t('issues.supporters', { count: issue.supporterCount })}</b>
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      {response?.pagination.totalPages > 1 && <div className="mt-5 flex items-center justify-between gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => change('page', page - 1)}>{t('local.prev')}</Button>
        <span>{t('local.page', { page, pages: response.pagination.totalPages })}</span>
        <Button size="sm" disabled={page >= response.pagination.totalPages} onClick={() => change('page', page + 1)}>{t('local.next')}</Button>
      </div>}
    </section>
  );
}
