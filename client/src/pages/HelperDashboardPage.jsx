import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { AlertTriangle, CalendarCheck, CheckCircle2, Clock, Star, Users } from 'lucide-react';

import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import ProviderForm from '@/features/local/ProviderForm';
import WorkingHours from '@/features/local/WorkingHours';
import BookingCard from '@/features/local/BookingCard';
import { formatTxnDate } from '@/features/wallet/money';
import { getErrorMessage } from '@/lib/errors';
import { useNotifications } from '@/features/notifications/useNotifications';

const DASHBOARD_TABS = ['bookings', 'contacts', 'profile', 'reviews'];


export default function HelperDashboardPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { unreadCount } = useNotifications();
  const lastUnread = useRef(null);
  const [data, setData] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [bookingSummary, setBookingSummary] = useState({});
  const [slots, setSlots] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const request = useRef(null);
  const requestedTab = searchParams.get('tab');
  const [tab, setTab] = useState(() => (DASHBOARD_TABS.includes(requestedTab) ? requestedTab : 'bookings'));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    request.current?.abort();
    const ctl = new AbortController();
    request.current = ctl;
    setError(false);
    try {
      const [dashRes, bookRes, metaRes] = await Promise.all([
        api.get('/helpers/me/dashboard', { signal: ctl.signal, params: { limit: 50 } }),
        api.get('/bookings/provider', { signal: ctl.signal, params: { page } }),
        api.get('/helpers/meta', { signal: ctl.signal }).catch(() => null),
      ]);
      if (ctl.signal.aborted) return;
      setSlots(metaRes?.data?.serviceSlots ?? []);
      setPages(bookRes.data.pagination.totalPages);
      setData(dashRes.data);
      setBookings(bookRes.data.items ?? []);
      setBookingSummary(bookRes.data.summary ?? {});
    } catch (err) {
      if (ctl.signal.aborted) return;
      if (err.response?.status === 404) navigate('/local/register', { replace: true });
      else setError(true);
    } finally {
      if (!ctl.signal.aborted) setLoading(false);
    }
  }, [navigate, page]);

  useEffect(() => { load(); return () => request.current?.abort(); }, [load]);

  // A new contact/booking notification should refresh this page so the
  // "who contacted me" list and its New badges stay current without a reload.
  useEffect(() => {
    if (lastUnread.current === null) {
      lastUnread.current = unreadCount;
      return;
    }
    if (unreadCount > lastUnread.current) load();
    lastUnread.current = unreadCount;
  }, [unreadCount, load]);

  // Deep links (e.g. a HELPER_NEW_CONNECT notification) can change ?tab while
  // this page is already mounted, so keep the active tab in sync with the URL.
  useEffect(() => {
    if (requestedTab && DASHBOARD_TABS.includes(requestedTab) && requestedTab !== tab) setTab(requestedTab);
  }, [requestedTab, tab]);

  function selectTab(next) {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  }

  async function toggleAvailable() {
    try {
      const res = await api.patch('/helpers/me', { isAvailable: !data.helper.isAvailable });
      setData((prev) => ({ ...prev, helper: res.data.helper }));
    } catch (err) {
      toast.error(getErrorMessage(err, t));
    }
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <div className="surface-card border-dashed py-12 text-center">
          <p className="text-slate-600">{t('local.loadFailed')}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={load}>{t('common.retry')}</Button>
        </div>
      </div>
    );
  }

  if (loading || !data) {
    return <div className="mx-auto max-w-4xl px-4 py-8"><div className="h-96 animate-pulse rounded-2xl bg-teal-100/50" aria-label={t('common.loading')} /></div>;
  }

  const { helper, stats, connections, reviews } = data;
  const status = helper.verificationStatus;
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const newContacts = connections.items.filter((c) => new Date(c.connectedAt).getTime() >= dayAgo).length;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="section-title">{t('local.dashboardTitle')}</h1>

      <div
        className={cn(
          'mt-4 flex items-start gap-3 rounded-2xl border p-4',
          status === 'VERIFIED' && 'border-emerald-200 bg-emerald-50 text-emerald-800',
          status === 'PENDING' && 'border-amber-200 bg-amber-50 text-amber-800',
          status === 'REJECTED' && 'border-red-200 bg-red-50 text-red-800',
        )}
        role="status"
      >
        {status === 'VERIFIED' ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> : status === 'PENDING' ? <Clock className="mt-0.5 h-5 w-5 shrink-0" /> : <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />}
        <div>
          <p className="font-bold">{helper.isPractice ? helper.displayName : t(`local.verification.${status}`)}</p>
          <p className="text-sm opacity-90">{helper.isPractice ? t('practice.provider') : t(`local.verificationHint.${status}`)}</p>
          {status === 'REJECTED' && helper.rejectionReason && <p className="mt-1 text-sm font-medium">{helper.rejectionReason}</p>}
        </div>
      </div>

      {helper.isHidden && (
        <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
          <AlertTriangle className="mr-1 inline h-4 w-4" />
          {t('local.hiddenWarning')}
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: t('bookings.completedTitle'), value: bookingSummary.completedCount ?? helper.bookingCount ?? 0, icon: CalendarCheck },
          { label: t('bookings.requests'), value: bookingSummary.counts?.PENDING ?? 0, icon: Clock },
          { label: t('local.statRating'), value: stats.ratingAvg ? `${stats.ratingAvg.toFixed(1)} (${stats.ratingCount})` : '—', icon: Star },
          { label: t('local.statConnects'), value: stats.connectCount, icon: Users },
        ].map(({ label, value, icon: Icon }) => (
          <Card key={label}>
            <CardContent className="pt-4 text-center">
              <Icon className="mx-auto h-4 w-4 text-teal-700" aria-hidden="true" />
              <p className="mt-1 text-xl font-extrabold tabular-nums text-slate-900">{value}</p>
              <p className="text-xs text-slate-500">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-4">
        <CardContent className="flex items-center justify-between pt-5">
          <div>
            <p className="font-semibold text-slate-900">{t('local.availableNow')}</p>
            <p className="text-xs text-slate-500">{t('local.availableHint')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label={t('local.availableNow')}
            aria-checked={helper.isAvailable}
            onClick={toggleAvailable}
            className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors', helper.isAvailable ? 'bg-teal-600' : 'bg-slate-300')}
          >
            <span className={cn('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all', helper.isAvailable ? 'left-6' : 'left-1')} />
          </button>
        </CardContent>
      </Card>

      <div className="tab-bar mt-6 grid grid-cols-2 sm:flex" aria-label={t('local.dashboardTitle')} role="tablist">
        {DASHBOARD_TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => selectTab(key)}
            className={cn('tab-pill relative', tab === key ? 'tab-pill-active' : 'tab-pill-idle')}
          >
            {t(`bookings.providerTab.${key}`)}
            {key === 'contacts' && newContacts > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-600 px-1 text-[10px] font-bold text-white">
                {newContacts}
              </span>
            )}
          </button>
        ))}
      </div>

      {error && <div className="inline-notice mt-4">{t('local.loadFailed')}<button onClick={load} className="text-link">{t('common.retry')}</button></div>}
      {tab === 'bookings' && (
        <div className="mt-5 space-y-4">
          <p className="text-sm text-muted-foreground">{t('bookings.direct')}</p>
          {bookings.length === 0 && <p className="quiet-panel text-center text-muted-foreground">{t('bookings.emptyProvider')}</p>}
          {bookings.map(b => <BookingCard key={b._id} provider booking={b} onChange={load} />)}
          {pages > 1 && <div className="flex items-center justify-between gap-2">
            <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('bookings.previousPage')}</Button>
            <p className="text-sm">{page} / {pages}</p>
            <Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('bookings.nextPage')}</Button>
          </div>}
        </div>
      )}

      {tab === 'profile' && slots.length > 0 && (
        <WorkingHours helper={helper} slots={slots} onChange={fresh => setData(prev => ({ ...prev, helper: fresh }))} />
      )}

      {tab === 'profile' && !helper.isPractice && <ProviderForm helper={helper} onSaved={fresh => setData(prev => ({ ...prev, helper: fresh }))} />}

      {tab === 'contacts' && (
        <Card className="mt-5">
          <CardContent className="pt-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-bold text-slate-900">{t('local.contactsTitle')}</p>
                <p className="mt-0.5 text-xs text-slate-500">{t('local.contactsHint')}</p>
              </div>
              <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-800">
                {t('local.contactsTotal', { count: connections.pagination?.total ?? connections.items.length })}
              </span>
            </div>
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {connections.items.map((c) => {
                const isNew = new Date(c.connectedAt).getTime() >= dayAgo;
                return (
                  <li key={c._id ?? `${c.seekerName}-${c.connectedAt}`} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-50 text-teal-700">
                        <Users className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="truncate font-medium text-slate-800">{c.seekerName}</span>
                      {isNew && (
                        <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                          {t('local.contactNew')}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-xs text-slate-400">{formatTxnDate(c.connectedAt, i18n.language)}</span>
                  </li>
                );
              })}
              {connections.items.length === 0 && (
                <li className="py-8 text-center text-sm text-slate-400">{t('local.contactsEmpty')}</li>
              )}
            </ul>
            {newContacts > 0 && (
              <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                {t('local.contactsNewHint', { count: newContacts })}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'reviews' && (
        <Card className="mt-5">
          <CardContent className="pt-5">
            <p className="font-bold text-slate-900">{t('local.recentReviews')}</p>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {reviews.map((r, i) => (
                <li key={i} className="py-2">
                  <div className="flex justify-between">
                    <span className="font-semibold text-slate-800">{r.reviewerName}</span>
                    <span className="font-bold text-amber-600">{r.rating}★</span>
                  </div>
                  {r.comment && <p className="mt-0.5 text-slate-600">{r.comment}</p>}
                </li>
              ))}
              {reviews.length === 0 && <p className="py-3 text-slate-400">{t('local.noReviews')}</p>}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
