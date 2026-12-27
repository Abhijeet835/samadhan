import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MailCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { useEmailOptions } from './useEmailOptions';
import api from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

export default function EmailPreferences() {
  const { t } = useTranslation();
  const { user, updateProfile, refreshUser } = useAuth();
  const available = useEmailOptions();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function action(kind) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (kind === 'toggle') {
        await updateProfile({ emailUpdates: !user.emailUpdates });
      } else if (kind === 'request') {
        await api.post('/auth/email/request');
        setSent(true);
        toast.success(t('accountMail.sent'));
      } else {
        await api.post('/auth/email/verify', { code });
        await refreshUser();
        setSent(false);
        toast.success(t('accountMail.success'));
      }
    } catch (err) {
      setError(getErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (!available && !user.emailUpdates) return null;
  return (
    <section id="email" className="quiet-panel mb-6 space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-bold"><MailCheck className="text-primary" size={21} />{t('accountMail.title')}</h2>
      <p className="text-sm leading-relaxed text-muted-foreground">{t('accountMail.body', { email: user.email })}</p>
      {user.isEmailVerified || user.emailUpdates ? (
        <Button size="sm" variant={user.emailUpdates ? 'outline' : 'default'} disabled={busy} onClick={() => action('toggle')}>
          {user.emailUpdates ? t('accountMail.disable') : t('accountMail.enable')}
        </Button>
      ) : !sent ? (
        <Button size="sm" onClick={() => action('request')} disabled={busy}>{t('accountMail.request')}</Button>
      ) : (
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); action('verify'); }}>
          <p className="text-sm">{t('accountMail.sent')}</p>
          <label className="form-label">{t('accountMail.code')}
            <input value={code} onChange={e => setCode(e.target.value)} required pattern="[0-9]{6}" maxLength={6}
              inputMode="numeric" autoComplete="one-time-code" className="field-input mt-1 block max-w-44 tracking-widest" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" type="submit" disabled={busy}>{t('accountMail.verify')}</Button>
            <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => action('request')}>{t('accountMail.resend')}</Button>
          </div>
        </form>
      )}
      {error && <p className="inline-notice" role="alert">{error}</p>}
    </section>
  );
}
