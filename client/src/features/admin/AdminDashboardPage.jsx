import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, CalendarCheck, CheckCircle2, Flag, RefreshCw, Users } from 'lucide-react';

import api from '@/lib/api';
import { Button } from '@/components/ui/button';

const AdminCharts = lazy(() => import('./AdminCharts'));

function IntegrationList({ services }) {
  const { t } = useTranslation();
  const configured = t('ops.configured');
  const off = t('ops.off');
  const rows = [
    [t('ops.writing'), services.ai.configured && services.ai.dailyLimit > 0 ?
      t('ops.budget', { used: services.ai.used, limit: services.ai.dailyLimit }) : t('ops.local')],
    [t('ops.scheduler'), services.scheduler ? t('ops.internal') : t('ops.external')],
    [t('ops.members'), services.memberEmail ? t('admin.enabled') : off],
    [t('ops.authority'), services.override ? t('ops.override') : services.resend ? t('ops.resend') : services.smtp ? configured : off],
    [t('ops.social'), services.socialMode === 'AUTO' ? t('ops.auto') : t('ops.review')],
    [t('ops.photos'), services.photos ? configured : off],
    [t('ops.webhook'), services.webhook ? configured : off],
  ];
  const mail = services.emailStates;
  return (
    <section className="quiet-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{t('ops.integrations')}</h2>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${services.live ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
          {services.live ? t('ops.live') : services.demo ? t('ops.demo') : t('ops.preview')}
        </span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('ops.rules')}</p>
      <dl className="my-5 grid gap-x-7 sm:grid-cols-2">
        {rows.map(([name, value]) => (
          <div className="flex flex-wrap justify-between gap-2 border-b py-2.5 text-sm" key={name}>
            <dt className="text-muted-foreground">{name}</dt><dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {Object.entries(services.channels).map(([channel, ready]) => (
          <span key={channel} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${ready ? 'bg-secondary text-primary' : 'bg-muted text-muted-foreground'}`}>
            <b>{t(`channels.${channel}`)}</b> · {ready ? configured : off}
          </span>
        ))}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{t('ops.deliveryHint')}</p>
      {Object.keys(mail).length > 0 && (
        <p role="status" className="inline-notice mt-4">{t('ops.mailQueue', {
          pending: (mail.QUEUED || 0) + (mail.SENDING || 0), failed: mail.FAILED || 0, uncertain: mail.UNCERTAIN || 0,
        })}</p>
      )}
    </section>
  );
}

export default function AdminDashboardPage() {
  const { t } = useTranslation();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    setError(false);
    api.get('/admin/dashboard', { params: { days }, signal: ctl.signal })
      .then(res => { if (!ctl.signal.aborted) setData(res.data); })
      .catch(() => { if (!ctl.signal.aborted) setError(true); })
      .finally(() => { if (!ctl.signal.aborted) setLoading(false); });
    return () => ctl.abort();
  }, [days, tick]);

  const refresh = () => setTick(n => n + 1);
  if (error) return <div role="alert" className="quiet-panel text-center">{t('admin.loadFailed')} <button className="text-link" onClick={refresh}>{t('common.retry')}</button></div>;
  if (!data) return <div role="status" className="h-60 animate-pulse rounded-2xl bg-muted"><span className="sr-only">{t('common.loading')}</span></div>;

  const cards = [
    [t('ops.open'), data.issues.open, t('ops.reports', { count: data.issues.total }), Flag],
    [t('ops.resolved'), data.issues.resolved, t('ops.includingClosed'), CheckCircle2],
    [t('ops.bookings'), data.local.completedBookings, t('ops.requests', { count: data.local.totalBookings }), CalendarCheck],
    [t('ops.users'), data.users.active, t('ops.listings', { count: data.helpers.available }), Users],
  ];
  const queue = data.attention;
  const work = [
    [t('general.queue'), queue.reviewRequests, '/admin/issues?reviewRequested=true'],
    [t('admin.attention.flaggedIssues'), queue.flaggedIssues, '/admin/issues?flagged=true'],
    [t('admin.attention.tier1Active'), queue.tier1PlusStillActive, '/admin/issues?exploded=true&status=ACTIVE'],
    [t('admin.attention.pendingHelpers'), queue.pendingHelperVerifications, '/admin/helpers?status=PENDING'],
    [t('admin.attention.hiddenHelpers'), queue.hiddenHelpers, '/admin/helpers?hidden=true'],
    [t('admin.attention.failedDispatch'), queue.failedDispatch, '/admin/dispatch'],
    [t('admin.attention.failedSocial'), queue.failedSocial, '/admin/social'],
  ];

  return (
    <div className="space-y-5" aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="section-title">{t('admin.tabs.dashboard')}</h1>
        <Button size="sm" variant="outline" disabled={loading} onClick={refresh}>
          <RefreshCw className={loading ? 'animate-spin' : ''} />{t('ops.refresh')}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.map(([label, value, detail, Icon]) => (
          <div key={label} className="rounded-2xl border bg-white p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground"><Icon size={16} className="shrink-0 text-primary" />{label}</p>
            <strong className="my-2 block text-3xl tabular-nums">{value}</strong>
            <p className="text-xs text-muted-foreground">{detail}</p>
          </div>
        ))}
      </div>
      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="quiet-panel min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">{t('ops.activity')}</h2>
            <select className="field-input w-auto py-1.5 text-sm" aria-label={t('ops.range')} value={days} onChange={e => setDays(Number(e.target.value))}>
              {[7, 30, 90].map(n => <option key={n} value={n}>{t('ops.lastDays', { count: n })}</option>)}
            </select>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {t('ops.recent', { reports: data.issues.newInRange, bookings: data.local.newInRange, users: data.users.newInRange })}
          </p>
          <Suspense fallback={<p>{t('common.loading')}</p>}><AdminCharts series={data.series} /></Suspense>
        </section>
        <section className="quiet-panel">
          <h2 className="mb-2 text-lg font-bold">{t('admin.attention.title')}</h2>
          {work.map(([label, count, url]) => (
            <Link key={url} to={url} className="group flex items-center gap-2 border-b py-3.5 text-sm font-medium last:border-none hover:text-primary">
              <span className="mr-auto group-hover:underline">{label}</span>
              <span className={`rounded-md px-2 font-bold tabular-nums ${count ? 'bg-orange-50 text-orange-900' : 'text-muted-foreground'}`}>{count}</span>
              <ArrowUpRight size={15} className="shrink-0" />
            </Link>
          ))}
        </section>
      </div>
      <IntegrationList services={data.integrations} />
    </div>
  );
}
