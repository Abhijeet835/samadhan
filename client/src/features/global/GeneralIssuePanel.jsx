import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clipboard, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import api from '@/lib/api';

export default function GeneralIssuePanel({ issue, viewer, escalation, reload }) {
  const { t, i18n } = useTranslation();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [error, setError] = useState('');
  const draft = [issue.topic, issue.title, '', issue.description, '', t('general.outcome'), issue.desiredOutcome,
    '', window.location.origin + '/issues/' + issue._id].join('\n');
  const open = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(issue.status);
  const pending = issue.reviewRequestedAt && !escalation && open;
  if (!pending && !viewer.isReporter) return null;

  async function send() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/issues/' + issue._id + '/escalate', { confirm: true });
      toast.success(t('general.queued'));
      setConfirm(false);
      reload();
    } catch (err) {
      const code = err.response?.data?.error?.code;
      setError(code && i18n.exists('errors.' + code) ? t('errors.' + code) : t('general.failed'));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      toast.success(t('general.copied'));
    } catch { setManual(true); }
  }

  return (
    <section className="quiet-panel space-y-3">
      <h2 className="font-display text-2xl font-semibold">{t('general.follow')}</h2>
      {pending && <p role="status" className="rounded-xl bg-secondary p-3 text-sm font-semibold text-primary">
        {issue.status === 'ACTIVE' ? t('general.waitReview') : !issue.authorityId ? t('general.waitContact') : t('general.waitChecks')}
      </p>}
      {viewer.canEscalate && <>
        <p className="text-sm leading-relaxed">{t('general.guide')}</p>
        <Button className="w-full" onClick={() => setConfirm(true)}><Send />{t('general.request')}</Button>
      </>}
      {viewer.isReporter && <>
        <Button variant="outline" className="w-full" onClick={copy}><Clipboard />{t('general.copy')}</Button>
        {manual && <textarea className="field-input" aria-label={t('general.copy')} rows={6} readOnly value={draft} onFocus={e => e.target.select()} />}
        <p className="text-xs leading-relaxed text-muted-foreground">{t('general.manual')}</p>
      </>}
      <Dialog open={confirm} onClose={() => !busy && setConfirm(false)} title={t('general.request')}>
        <p className="text-sm leading-relaxed">{t('general.consentEmail', { topic: issue.topic })}</p>
        {issue.outreachDemo && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{t('general.demo')}</p>}
        {error && <p role="alert" className="inline-notice">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>{t('common.cancel')}</Button>
          <Button disabled={busy} onClick={send}>{t('general.send')}</Button>
        </div>
      </Dialog>
    </section>
  );
}
