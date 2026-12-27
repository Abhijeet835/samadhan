import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Sparkles } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { currentLang } from '@/features/global/localizeIssue';

export default function ReviewBrief({ issueId }) {
  const { t, i18n } = useTranslation();
  const [brief, setBrief] = useState(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function generate() {
    setPending(true);
    setFailed(false);
    try {
      const res = await api.post('/admin/issues/' + issueId + '/brief', { language: currentLang(i18n.language) });
      setBrief(res.data);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[#d0e3d5] bg-[#edf5ec] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-bold"><Sparkles size={18} />{t('review.title')}</h2>
        {!brief && <Button type="button" size="sm" disabled={pending} onClick={generate}>
          {pending && <Loader2 className="animate-spin" />}{t('review.prepare')}
        </Button>}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{t('review.hint')}</p>
      {failed && <p role="alert" className="mt-2 text-sm text-red-800">{t('admin.actionFailed')}</p>}
      {brief && (
        <div aria-live="polite" className="mt-4 space-y-3 text-sm">
          <p className="font-bold text-primary">{brief.source === 'GEMINI' ? t('assistant.generated') : t('assistant.rules')}</p>
          {brief.source === 'GEMINI' && <p>{brief.summary}</p>}
          <ul className="ml-5 list-disc space-y-1">
            {brief.questions.map(q => <li key={q}>{q}</li>)}
            {brief.checks.missing.map(key => <li key={key}>{t(`assistant.detail.${key}`)}</li>)}
            {!brief.questions.length && !brief.checks.missing.length && <li>{brief.checks.general ? t('general.routing') : t('review.verify')}</li>}
            {brief.checks.flags > 0 && <li>{t('ops.flags', { count: brief.checks.flags })}</li>}
            {!brief.checks.general && !brief.checks.assigned && <li>{t('review.noAuthority')}</li>}
            {brief.checks.remaining > 0 && <li>{t('review.remaining', { count: brief.checks.remaining })}</li>}
          </ul>
          <p className="font-semibold">{brief.checks.general && !brief.checks.requested ? t('general.noRequest')
            : brief.checks.general && brief.checks.policy === 'TARGET_PENDING' ? t('general.waitContact')
            : t(`outreach.${brief.checks.policy}`)}</p>
        </div>
      )}
    </section>
  );
}
