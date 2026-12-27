import { useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { Check, Heart, Loader2, LogIn, Share2 } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import IssueFlagDialog from './IssueFlagDialog';

export default function SupportPanel({ issue, viewer, onSupported, onReload }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showUrl, setShowUrl] = useState(false);
  const request = useRef(null);
  const open = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(issue.status);
  const active = open && issue.issueType !== 'POOL_FUNDS';
  const count = issue.supporterCount;
  const target = issue.thresholdTarget;
  const reached = issue.explosionTriggered;
  const url = window.location.origin + '/issues/' + issue._id;

  async function support() {
    if (busy || !viewer.canSupport) return;
    setError('');
    setBusy(true);
    request.current ??= 'support:' + crypto.randomUUID();
    try {
      const { data } = await api.post('/issues/' + issue._id + '/support', { idempotencyKey: request.current });
      onSupported(data);
      toast.success(t('support.success'));
    } catch (err) {
      const code = err.response?.data?.error?.code;
      if (['ALREADY_SUPPORTED', 'ISSUE_NOT_SUPPORTABLE'].includes(code)) onReload({ silent: true });
      else setError(t(code === 'RATE_LIMITED' ? 'errors.RATE_LIMITED' : 'support.failed'));
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: issue.title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success(t('support.copied'));
      }
    } catch (err) {
      if (err.name !== 'AbortError') setShowUrl(true);
    }
  }

  return (
    <section className="quiet-panel space-y-4">
      <div>
        <h2 className="font-display text-2xl font-semibold tracking-tight">{t('issues.supporters', { count })}</h2>
        {active && target > 0 && (
          <>
            <div className="my-3 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full rounded-full bg-[#248365]" style={{ width: Math.min(100, count * 100 / target) + '%' }} />
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">{issue.scope === 'GENERAL' ? t('general.support', { count, target }) : reached ? t('support.reached', { target }) : t('support.target', { target, left: Math.max(0, target - count) })}</p>
          </>
        )}
      </div>
      {active && (viewer.hasSupported ? (
        <p className="flex items-center gap-2 text-sm font-bold text-primary"><Check size={18} />{viewer.isReporter ? t('support.reporterCounts') : t('support.youSupported')}</p>
      ) : !viewer.isAuthenticated ? (
        <Button asChild className="w-full"><Link to="/login" state={{ from: location.pathname }}><LogIn />{t('support.loginToSupport')}</Link></Button>
      ) : viewer.canSupport && (
        <>
          <Button type="button" className="w-full" disabled={busy} onClick={support}>
            {busy ? <Loader2 className="animate-spin" /> : <Heart />}{busy ? t('support.pending') : t('support.cta')}
          </Button>
          <p className="text-xs text-muted-foreground">{issue.scope === 'GENERAL' ? t('general.vote') : t('support.disclosure')}</p>
        </>
      ))}
      {error && <p role="alert" className="inline-notice">{error}</p>}
      {issue.status !== 'REJECTED' && (issue.scope !== 'GENERAL' || issue.allowSocial) && <Button type="button" variant="outline" className="w-full" onClick={share}><Share2 />{t('support.share')}</Button>}
      {showUrl && <input readOnly aria-label={t('support.share')} className="field-input" value={url} onFocus={e => e.target.select()} />}
      {viewer.isAuthenticated && !viewer.isReporter && !['CLOSED', 'REJECTED'].includes(issue.status) && <IssueFlagDialog issueId={issue._id} />}
    </section>
  );
}
