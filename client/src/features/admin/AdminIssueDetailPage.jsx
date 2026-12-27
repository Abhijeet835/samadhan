import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { ArrowLeft, ArrowUpRight, Flag } from 'lucide-react';

import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/features/global/StatusBadge';
import TierBadge from '@/features/global/TierBadge';
import Timeline from '@/features/global/Timeline';
import TransitionPanel from '@/features/global/TransitionPanel';
import { formatTxnDate } from '@/features/wallet/money';
import { pickIssueText } from '@/features/global/localizeIssue';
import { getErrorMessage } from '@/lib/errors';
import ReviewBrief from './ReviewBrief';

function ModerationPage({ issueId }) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [authorities, setAuthorities] = useState(null);
  const [assignment, setAssignment] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const endpoint = '/admin/issues/' + issueId;
  const request = useRef(null);
  const load = useCallback(async () => {
    request.current?.abort();
    const ctl = new AbortController();
    request.current = ctl;
    setError(false);
    try {
      const res = await api.get(endpoint, { signal: ctl.signal });
      if (ctl.signal.aborted) return;
      setData(res.data);
      setAssignment(res.data.authority?._id || '');
    } catch {
      if (!ctl.signal.aborted) setError(true);
    }
  }, [endpoint]);

  useEffect(() => {
    const ctl = new AbortController();
    load();
    api.get('/admin/authorities', { signal: ctl.signal }).then(({ data }) => setAuthorities(data.authorities)).catch(() => {});
    return () => { ctl.abort(); request.current?.abort(); };
  }, [load]);

  async function act(fn) {
    if (busy) return { success: false, error: t('common.loading') };
    setBusy(true);
    try {
      await fn();
      toast.success(t('admin.done'));
      await load();
      return { success: true };
    } catch (err) {
      const message = getErrorMessage(err, t);
      toast.error(message);
      return { success: false, error: message };
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div role="alert" className="inline-notice">{t('admin.loadFailed')} <button className="text-link" onClick={load}>{t('common.retry')}</button></div>;
  if (!data) return <p role="status">{t('common.loading')}</p>;

  const { flags, timeline, authority, dispatch, social } = data;
  const issue = pickIssueText(data.issue, i18n.language);
  const openFlags = flags.filter(f => !f.dismissed);
  const final = ['CLOSED', 'REJECTED'].includes(issue.status);
  const name = item => i18n.language === 'hi' && item.nameHi ? item.nameHi : item.nameEn;
  return (
    <div className="space-y-4">
      <Link to="/admin/issues" className="text-link"><ArrowLeft />{t('admin.tabs.issues')}</Link>
      <section className="quiet-panel">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={issue.status} />
          <TierBadge explosionTriggered={issue.explosionTriggered} />
          <span className="text-sm text-muted-foreground">{t(`issues.categories.${issue.category}`)}</span>
        </div>
        <h1 className="mb-2 mt-4 font-display text-[28px] font-semibold leading-tight tracking-tight">{issue.title}</h1>
        {issue.scope === 'GENERAL' && <div className="space-y-2 rounded-xl bg-secondary p-4 text-sm">
          <p className="font-semibold">{issue.reviewRequestedAt ? t('issues.timeline.reviewRequested') : t('general.noRequest')}</p>
          <p>{t('general.outcome')} · {issue.desiredOutcome}</p>
          <p>{issue.allowSocial ? t('general.socialYes') : t('general.socialNo')}</p>
        </div>}
        <p className="text-sm text-muted-foreground">{[issue.topic, issue.location?.address, issue.location?.city, issue.location?.state, formatTxnDate(issue.createdAt, i18n.language)].filter(Boolean).join(' · ')}</p>
        <p className="my-4 whitespace-pre-line leading-relaxed">{issue.description}</p>
        {!!issue.photos?.length && <div className="mb-4 flex flex-wrap gap-2">
          {issue.photos.map((url, index) => <a key={url} href={url} target="_blank" rel="noreferrer">
            <img alt={t('review.photo', { number: index + 1 })} className="h-24 w-32 rounded-lg object-cover" src={url} />
          </a>)}
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="font-semibold text-primary">{issue.thresholdTarget ? t('review.support', { count: issue.supporterCount, target: issue.thresholdTarget }) : t('issues.supporters', { count: issue.supporterCount })}</p>
          <Link className="text-link" to={'/issues/' + issueId}>{t('review.open')}<ArrowUpRight /></Link>
        </div>
      </section>
      {!final && <ReviewBrief key={issue.updatedAt + i18n.language + flags.length + openFlags.length} issueId={issueId} />}
      {flags.length > 0 && (
        <section className="quiet-panel">
          <h2 className="flex items-center gap-2 font-bold"><Flag size={17} />{t('admin.flags')}</h2>
          <ul className="my-3 space-y-2 text-sm">{flags.map(flag => (
            <li key={flag._id} className="rounded-lg bg-muted p-3">
              <strong>{t(`issues.flag.reasons.${flag.reason}`)}</strong>
              {flag.dismissed && <span className="text-muted-foreground"> · {t('admin.dismissed')}</span>}
              {flag.comment && <p className="mt-1">{flag.comment}</p>}
            </li>
          ))}</ul>
          {openFlags.length > 0 && <><p className="mb-2 text-sm text-muted-foreground">{t('review.resume')}</p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => api.post(endpoint + '/flags/dismiss'))}>{t('admin.dismissFlags')}</Button></>}
        </section>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <TransitionPanel key={issue.status} issue={issue} viewer={{ isAdmin: true }}
            onTransition={(status, note) => act(() => api.post(endpoint + '/transition', { status, note }))} />
          <section className="quiet-panel">
            <h2 className="font-bold">{t('admin.authority')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{authority ? name(authority) : t('admin.unassigned')}</p>
            {!final && (
              <>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <select className="field-input min-w-0 flex-1 basis-52" value={assignment} disabled={busy || !authorities}
                    aria-label={t('admin.authority')} onChange={e => setAssignment(e.target.value)}>
                    <option value="">{t('admin.unassigned')}</option>
                    {authorities?.filter(a => a.isActive && !a.isFallback && !a.sampleInbox && (issue.scope === 'GENERAL'
                      ? a.scope === 'GENERAL' && (a.categories.includes(issue.category) || a.categories.includes('*'))
                      : a.scope !== 'GENERAL')).map(a => <option key={a._id} value={a._id}>{name(a)}</option>)}
                  </select>
                  <Button variant="outline" disabled={busy || assignment === (authority?._id || '')}
                    onClick={() => act(() => api.patch(endpoint + '/authority', { authorityId: assignment || null }))}>{t('common.save')}</Button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{issue.scope === 'GENERAL' ? t('general.routing') : t('review.routing')}</p>
                {authority && <div className="mt-5 border-t pt-4">
                  <label className="form-label">{t('admin.replyPlaceholder')}
                    <textarea className="field-input mt-2 font-normal" value={reply} rows={3} maxLength={1000} onChange={e => setReply(e.target.value)} />
                  </label>
                  <p className="mb-3 text-xs text-muted-foreground">{t('admin.replyDisclaimer')}</p>
                  <Button size="sm" disabled={busy || reply.trim().length < 10 || assignment !== authority._id} onClick={() => act(async () => {
                    await api.post(endpoint + '/authority-reply', { message: reply.trim(), authorityId: authority._id });
                    setReply('');
                  })}>{t('admin.recordReply')}</Button>
                </div>}
              </>
            )}
          </section>
        </div>
        <div className="space-y-4">
          <section className="quiet-panel">
            <h2 className="mb-3 font-bold">{t('review.delivery')}</h2>
            {dispatch.length + social.length === 0 && <p className="text-sm text-muted-foreground">{t('review.notQueued')}</p>}
            {[...dispatch, ...social].map(row => (
              <div key={row._id} className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm last:border-0">
                <span>{row.platform ? t(`channels.${row.platform}`) : t(`channels.${row.channel}`)}</span>
                <span className="font-semibold">{t(`delivery.${row.status}`)}</span>
              </div>
            ))}
            <div className="mt-4 flex flex-wrap gap-4">
              <Link className="text-link" to={'/admin/dispatch?issueId=' + issueId}>{t('review.emailLog')}<ArrowUpRight /></Link>
              <Link className="text-link" to={'/admin/social?issueId=' + issueId}>{t('admin.tabs.social')}<ArrowUpRight /></Link>
            </div>
          </section>
          <section className="quiet-panel">
            <h2 className="mb-4 font-bold">{t('issues.detail.timelineTitle')}</h2>
            <Timeline updates={timeline} />
          </section>
        </div>
      </div>
    </div>
  );
}

export default function AdminIssueDetailPage() {
  const { issueId } = useParams();
  return <ModerationPage key={issueId} issueId={issueId} />;
}
