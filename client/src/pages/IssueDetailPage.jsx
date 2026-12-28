import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { ArrowLeft, MapPin } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { CategoryBadge, StatusBadge } from '@/features/global/StatusBadge';
import Timeline from '@/features/global/Timeline';
import TransitionPanel from '@/features/global/TransitionPanel';
import GeneralIssuePanel from '@/features/global/GeneralIssuePanel';
import SupportPanel from '@/features/global/SupportPanel';
import SupportersList from '@/features/global/SupportersList';
import { useIssueSocial } from '@/features/global/useIssueSocial';
import OfficialCampaigns from '@/features/global/OfficialCampaigns';
import ResolutionCard from '@/features/global/ResolutionCard';
import { useIssueDetail } from '@/features/global/useIssueDetail';
import { formatTxnDate } from '@/features/wallet/money';
import { pickIssueText } from '@/features/global/localizeIssue';
import { getStateLabel } from '@/lib/indiaLocations';

import EscalationCard from '@/features/global/EscalationCard';
import { CategoryIcon } from '@/features/global/IssueCard';

const HelpSpread = lazy(() => import('@/features/global/HelpSpread'));
const IssueLocationMap = lazy(() => import('@/features/maps/IssueLocationMap'));

export default function IssueDetailPage() {
  const { issueId } = useParams();
  const { t, i18n } = useTranslation();
  const { data, loading, error, transition, reload, applySupport } = useIssueDetail(issueId);

  const general = data?.issue?.scope === 'GENERAL';
  const shareable = (!general || data.issue.allowSocial) && data?.issue?.explosionTriggered && ['ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(data.issue.status);
  const publicPosts = useIssueSocial(shareable ? issueId : null);

  async function handleTransition(status, note) {
    const result = await transition(status, note);
    if (result.success) {
      toast.success(t('issues.transitions.success', { status: t(`issues.statuses.${status}`) }));
    }
    return result;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 py-8" aria-label={t('common.loading')}>
        <div className="mx-auto max-w-4xl space-y-4 px-4">
          <div className="h-8 w-2/3 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-50 py-16 text-center">
        <p className="text-slate-600">{error ?? t('issues.errors.notFound')}</p>
        <Button asChild variant="outline" className="mt-4"><Link to="/issues">{t('issues.detail.backToFeed')}</Link></Button>
      </div>
    );
  }

  const { issue: rawIssue, updates, viewer, escalation } = data;
  const issue = pickIssueText(rawIssue, i18n.language);
  const { state, city, address, pincode } = issue.location ?? {};
  const place = [address, city, getStateLabel(state, i18n.language), pincode].filter(Boolean).join(', ');
  const visible = issue.status !== 'REJECTED';

  return (
    <div className="wrap max-w-[1170px] py-8 lg:py-11">
      <Link to="/issues" className="text-link mb-6"><ArrowLeft />{t('issues.detail.backToFeed')}</Link>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_350px] lg:gap-x-8">
        <article className="quiet-panel min-w-0 space-y-5 break-words sm:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <CategoryIcon category={issue.category} />
            <CategoryBadge category={issue.category} />
            {issue.exampleKey ? <span className="chip">{t('examples.badge')}</span> : <StatusBadge status={issue.status} />}
          </div>
          <h1 className="section-title text-balance">{issue.title}</h1>
          <p className="text-sm text-muted-foreground">
            {general ? t('general.label') : t('issues.detail.reportedBy', { name: issue.reporterId?.name || '—' })} · {formatTxnDate(issue.createdAt, i18n.language)}
          </p>
          <p className="whitespace-pre-line leading-relaxed">{issue.description}</p>
          {general && <div className="space-y-3 rounded-xl bg-secondary p-4 text-sm">
            <h2 className="font-bold text-primary">{issue.topic}</h2>
            <p className="font-semibold">{t('general.outcome')}</p>
            <p className="whitespace-pre-line">{issue.desiredOutcome}</p>
            {!issue.exampleKey && <p className="border-t pt-2 text-xs">{issue.allowSocial ? t('general.socialYes') : t('general.socialNo')}</p>}
          </div>}
          {issue.photos?.length > 0 && <div className="flex flex-wrap gap-3">
            {issue.photos.map(url => (
              <a href={url} key={url} target="_blank" rel="noopener noreferrer" className="min-w-36 flex-1">
                <img src={url} alt={issue.title} className="max-h-72 w-full rounded-xl object-cover" />
              </a>
            ))}
          </div>}
          {place && <p className="flex items-start gap-2 border-t pt-5 text-sm font-semibold">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{place}
          </p>}
        </article>
        {issue.exampleKey ? (
          <p className="quiet-panel text-sm leading-relaxed lg:col-start-2 lg:row-span-2">{t('examples.notice')}</p>
        ) : <div className="min-w-0 space-y-5 lg:col-start-2 lg:row-span-2">
          {visible && general && <GeneralIssuePanel key={issue._id} issue={issue} viewer={viewer} escalation={escalation} reload={reload} />}
          <SupportPanel key={issue._id} issue={issue} viewer={viewer} onSupported={applySupport} onReload={reload} />
          {visible && <EscalationCard escalation={escalation} language={i18n.language} />}
          {!general && <details className="quiet-panel">
            <summary className="cursor-pointer font-semibold text-primary">{t('support.supportersTitle')} ({issue.supporterCount})</summary>
            <SupportersList key={issue._id + '-' + issue.supporterCount} issueId={issue._id} />
          </details>}
        </div>}
        <div className="min-w-0 space-y-5">
          {visible && !issue.exampleKey && <ResolutionCard issue={issue} viewer={viewer} onReload={reload} />}
          <section className="quiet-panel">
            <h2 className="mb-5 font-display text-2xl font-semibold">{t('issues.detail.timelineTitle')}</h2>
            <Timeline updates={updates} />
          </section>
          {!issue.exampleKey && (viewer.isAdmin || viewer.isReporter) && <TransitionPanel issue={issue} viewer={viewer} onTransition={handleTransition} />}
          {!general && <Suspense fallback={<div className="h-[220px] animate-pulse rounded-xl bg-muted" />}>
            <IssueLocationMap issue={issue} />
          </Suspense>}
          {visible && shareable && (
            <>
              <OfficialCampaigns data={publicPosts} />
              <Suspense fallback={null}><HelpSpread issue={rawIssue} posts={publicPosts?.posts} /></Suspense>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
