import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { ArrowUpRight, Eye, Loader2, RefreshCw, Send, Sparkles } from 'lucide-react';

import api from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { formatTxnDate } from '@/features/wallet/money';

const statuses = ['GENERATED', 'POSTING', 'SUBMITTED', 'POSTED', 'SIMULATED', 'UNCERTAIN', 'FAILED', 'TAKEN_DOWN'];
const platforms = ['X', 'INSTAGRAM', 'FACEBOOK', 'REDDIT', 'WHATSAPP', 'TELEGRAM'];

function postState(post) {
  const draft = ['GENERATED', 'SIMULATED', 'FAILED'].includes(post.status);
  const open = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(post.issueId?.status);
  const ready = open && ['LIVE', 'DEMO_MODE', 'PREVIEW'].includes(post.policy);
  const automaticChannel = post.platform !== 'WHATSAPP';
  return {
    regenerate: open && draft,
    publish: draft && ready && automaticChannel,
    live: post.policy === 'LIVE' && post.configured,
    reason: !draft ? null : !automaticChannel ? 'manual' : !open ? 'closed' :
      !ready ? post.policy : !post.configured ? 'unconfigured' : post.policy,
  };
}

export default function AdminSocialPage() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const issueId = params.get('issueId');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('');
  const [platform, setPlatform] = useState('');
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [reason, setReason] = useState('');
  const refresh = () => setTick(n => n + 1);

  useEffect(() => {
    const ctl = new AbortController();
    setFailed(false);
    setData(null);
    api.get('/admin/social', {
      params: { issueId: issueId || undefined, page, limit: 12, platform: platform || undefined, status: status || undefined },
      signal: ctl.signal,
    }).then(res => { if (!ctl.signal.aborted) setData(res.data); })
      .catch(() => { if (!ctl.signal.aborted) setFailed(true); });
    return () => ctl.abort();
  }, [issueId, page, status, platform, tick]);

  async function changeMode(next) {
    if (busy || next === data?.socialPublishMode) return;
    setBusy(true);
    try {
      const res = await api.patch('/admin/social/settings', { socialPublishMode: next });
      setData(old => old && { ...old, socialPublishMode: res.data.socialPublishMode });
      toast.success(t('adminSocial.modeSaved', { mode: t(`adminSocial.modes.${next}`) }));
    } catch (err) {
      toast.error(getErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  function inspect(post) {
    setPreview(post);
    setRemoving(false);
    setReason('');
  }

  async function run(action) {
    if (busy || !preview) return;
    setBusy(true);
    try {
      const { data: { post } } = await api.post('/admin/social/' + preview._id + '/' + action,
        action === 'takedown' ? { reason: reason.trim() } : {});
      const message = action === 'regenerate' ? t('adminSocial.regenerateSuccess') : t(`delivery.${post.status}`);
      if (['FAILED', 'UNCERTAIN'].includes(post.status)) toast.error(message);
      else toast.success(message);
      if (action === 'regenerate') inspect({ ...preview, ...post, issueId: preview.issueId });
      else setPreview(null);
      refresh();
    } catch (err) {
      toast.error(getErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  const action = preview && postState(preview);
  return (
    <section>
      <h1 className="section-title">{t('adminSocial.title')}</h1>
      <div className="quiet-panel my-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="font-semibold">{t('adminSocial.publishMode')}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t('adminSocial.subtitle')}</p>
        </div>
        <div className="tab-bar">
          {['REVIEW', 'AUTO'].map(key => (
            <button key={key} type="button" className={`tab-pill ${data?.socialPublishMode === key ? 'tab-pill-active' : 'tab-pill-idle'}`}
              disabled={busy || !data} aria-pressed={data?.socialPublishMode === key} onClick={() => changeMode(key)}>
              {t(`adminSocial.modes.${key}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select className="field-input w-auto" aria-label={t('adminSocial.filterStatus')} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t('adminSocial.filterStatus')}</option>
          {statuses.map(key => <option key={key} value={key}>{t(`delivery.${key}`)}</option>)}
        </select>
        <select className="field-input w-auto" aria-label={t('adminSocial.filterPlatform')} value={platform} onChange={e => { setPlatform(e.target.value); setPage(1); }}>
          <option value="">{t('adminSocial.filterPlatform')}</option>
          {platforms.map(key => <option key={key} value={key}>{t(`channels.${key}`)}</option>)}
        </select>
        {issueId && <Link to="/admin/social" onClick={() => setPage(1)} className="text-link">{t('outreach.showAll')}</Link>}
        <Button className="sm:ml-auto" variant="outline" onClick={refresh} disabled={busy}><RefreshCw />{t('ops.refresh')}</Button>
      </div>
      {failed ? <p role="alert" className="inline-notice">{t('adminSocial.loadFailed')}</p>
        : !data ? <p role="status">{t('common.loading')}</p>
        : !data.posts.length ? <p className="quiet-panel text-center">{t('adminSocial.empty')}</p>
        : <ul className="grid gap-3 xl:grid-cols-2">
          {data.posts.map(post => (
            <li key={post._id} className="quiet-panel flex min-w-0 flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <strong className="text-sm text-primary">{t(`channels.${post.platform}`)}</strong>
                <span className="rounded-full bg-secondary px-3 py-1 font-bold">{t(`delivery.${post.status}`)}</span>
              </div>
              {post.issueId && <Link className="text-link" to={'/admin/issues/' + post.issueId._id}>{post.issueId.title}<ArrowUpRight className="shrink-0" /></Link>}
              <p className="line-clamp-3 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{i18n.language === 'hi' ? post.captionHi : post.captionEn}</p>
              {post.status === 'UNCERTAIN' && <p className="inline-notice">{t('outreach.uncertain')}</p>}
              {post.removalState === 'CHECK' && <p className="inline-notice">{t('outreach.removal')}</p>}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <p className="text-xs text-muted-foreground">{post.generationSource === 'GEMINI' ? t('social.aiBadge') : t('social.templateBadge')} · {formatTxnDate(post.updatedAt, i18n.language)}</p>
                <Button variant="outline" size="sm" onClick={() => inspect(post)}><Eye />{t('common.viewDetails')}</Button>
              </div>
            </li>
          ))}
        </ul>}
      {data?.pagination.totalPages > 1 && (
        <div className="mt-5 flex items-center justify-between gap-2">
          <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('local.prev')}</Button>
          <span>{t('local.page', { page, pages: data.pagination.totalPages })}</span>
          <Button size="sm" disabled={page >= data.pagination.totalPages} onClick={() => setPage(page + 1)}>{t('local.next')}</Button>
        </div>
      )}

      <Dialog open={!!preview} onClose={() => !busy && setPreview(null)} title={removing ? t('adminSocial.takedownTitle') : t('adminSocial.previewTitle')} maxWidth="max-w-2xl">
        {preview && (
          <div className="space-y-4">
            <p className="font-semibold">{t(`channels.${preview.platform}`)} · {t(`delivery.${preview.status}`)}</p>
            {['En', 'Hi'].map(lang => (
              <div key={lang} className="rounded-xl bg-muted p-4 text-sm leading-relaxed" lang={lang.toLowerCase()}>
                {preview['title' + lang] && <b>{preview['title' + lang]}</b>}
                <p className="whitespace-pre-line">{preview['caption' + lang]}</p>
              </div>
            ))}
            {preview.status === 'POSTED' && /^https:\/\//.test(preview.externalUrl) && <a href={preview.externalUrl} className="text-link" target="_blank" rel="noreferrer">{t('social.viewPost')}<ArrowUpRight /></a>}
            {preview.status === 'UNCERTAIN' && <p className="inline-notice">{t('outreach.uncertain')}</p>}
            {preview.removalState === 'CHECK' && <p className="inline-notice">{t('outreach.removal')}</p>}
            {preview.status === 'FAILED' && <p className="inline-notice">{t('outreach.failed')}</p>}
            {action.reason && <p className="text-sm text-muted-foreground">{t(`outreach.${action.reason}`)}</p>}
            {removing ? (
              <form className="space-y-3" onSubmit={e => { e.preventDefault(); run('takedown'); }}>
                <label className="form-label">{t('adminSocial.takedownReasonLabel')}
                  <textarea className="field-input mt-1.5" value={reason} maxLength={500} required onChange={e => setReason(e.target.value)} />
                </label>
                <Button variant="destructive" disabled={busy || !reason.trim()}>{t('adminSocial.confirmTakedown')}</Button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {busy && <Loader2 size={18} className="animate-spin" />}
                {action.publish && action.live && (
                  <Button disabled={busy} onClick={() => run(preview.status === 'FAILED' ? 'retry' : 'publish')}>
                    <Send />{t('adminSocial.publish')}
                  </Button>
                )}
                {action.regenerate && <Button variant="outline" disabled={busy} onClick={() => run('regenerate')}><Sparkles />{t('adminSocial.regenerate')}</Button>}
                {preview.status !== 'TAKEN_DOWN' && <button type="button" className="text-link p-2 text-red-700 sm:ml-auto" disabled={busy} onClick={() => setRemoving(true)}>{t('adminSocial.takedown')}</button>}
              </div>
            )}
            {action.regenerate && !removing && <p className="text-xs text-muted-foreground">{t('outreach.aiDraft')}</p>}
          </div>
        )}
      </Dialog>
    </section>
  );
}
