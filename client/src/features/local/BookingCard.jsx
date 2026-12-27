import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarDays, MapPin, Phone } from 'lucide-react';
import toast from 'react-hot-toast';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import api from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { formatPaise } from '@/features/wallet/money';
import { getStateLabel } from '@/lib/indiaLocations';

const labels = {
  ACCEPTED: 'accept', REJECTED: 'reject', CANCELLED: 'cancel', IN_PROGRESS: 'start',
  AWAITING_CONFIRMATION: 'requestConfirmation', COMPLETED: 'complete',
};
const tones = {
  ACCEPTED: 'bg-blue-50 text-blue-800', IN_PROGRESS: 'bg-indigo-50 text-indigo-800',
  AWAITING_CONFIRMATION: 'bg-orange-50 text-orange-900', PENDING: 'bg-amber-50 text-amber-900',
  COMPLETED: 'bg-secondary text-primary',
};
const needsConfirmation = ['REJECTED', 'CANCELLED', 'COMPLETED', 'AWAITING_CONFIRMATION'];

export default function BookingCard({ booking, provider = false, onChange }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const { serviceAddress, helperId, startsAt, respondBy, status, actions = [] } = booking;
  const start = Date.parse(startsAt);
  const expired = status === 'PENDING' && Date.parse(respondBy ?? startsAt) <= now;
  const early = status === 'ACCEPTED' && start > now;
  const locale = i18n.language.startsWith('hi') ? 'hi-IN' : 'en-IN';
  const dateLabel = new Date(booking.scheduledDate + 'T12:00:00+05:30').toLocaleDateString(locale, {
    dateStyle: 'medium', timeZone: 'Asia/Kolkata',
  });
  const address = [serviceAddress?.address, serviceAddress?.city, getStateLabel(serviceAddress?.state, i18n.language), serviceAddress?.pincode].filter(Boolean).join(', ');
  const label = next => t('bookings.actions.' + (next === 'IN_PROGRESS' && !provider ? 'rework' : labels[next]));
  const rework = action === 'IN_PROGRESS' && !provider;
  const allowNote = rework || ['CANCELLED', 'REJECTED'].includes(action);

  useEffect(() => {
    const at = Date.parse(status === 'PENDING' ? respondBy ?? startsAt : startsAt);
    if (!Number.isFinite(at) || at <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(at - now + 50, 86_400_000));
    return () => clearTimeout(timer);
  }, [startsAt, respondBy, status, now]);

  async function transition(next) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/bookings/' + booking._id + '/transition', { status: next, note: note.trim() });
      toast.success(t('bookings.statusUpdated'));
      setAction('');
      setNote('');
      await onChange();
    } catch (err) {
      setError(getErrorMessage(err, t));
      if (['INVALID_TRANSITION', 'BOOKING_EXPIRED'].includes(err.response?.data?.error?.code)) {
        setAction('');
        await onChange();
      }
    } finally {
      setBusy(false);
    }
  }

  function close() {
    if (!busy) { setAction(''); setNote(''); setError(''); }
  }

  return (
    <article className="quiet-panel space-y-4">
      <div className="flex flex-wrap justify-between gap-2">
        <div className="min-w-0">
          <span className={'inline-block rounded-full px-2.5 py-1 text-xs font-bold ' + (tones[expired ? 'EXPIRED' : status] || 'bg-muted text-muted-foreground')}>
            {t('bookings.statuses.' + (expired ? 'EXPIRED' : status))}
          </span>
          <h2 className="mt-2 text-lg font-bold">{t('local.categories.' + booking.category, { defaultValue: booking.serviceTitle })}</h2>
          {provider ? <p className="text-sm">{booking.consumerName}</p> : helperId?._id &&
            <Link className="text-link" to={'/local/helpers/' + helperId._id}>{helperId.displayName}</Link>}
        </div>
        <div>
          <p className="font-bold tabular-nums">{formatPaise(booking.amountPaise, i18n.language)}</p>
          <p className="text-xs text-muted-foreground">{t('bookings.paymentStatuses.' + booking.paymentStatus)}</p>
        </div>
      </div>
      <div className="space-y-2 text-sm">
        <p className="flex items-start gap-2"><CalendarDays size={17} className="shrink-0 text-primary" />{dateLabel} · {booking.timeSlot} {t('bookings.ist')}</p>
        {address && <p className="flex items-start gap-2"><MapPin size={17} className="shrink-0 text-primary" />{address}</p>}
        {booking.contactPhone && <a className="text-link" href={'tel:+91' + booking.contactPhone}><Phone />+91 {booking.contactPhone}</a>}
        {booking.notes && <p className="whitespace-pre-line rounded-xl bg-muted/60 p-3">{booking.notes}</p>}
        {booking.statusNote && <p className="whitespace-pre-line"><strong>{t('bookings.updateNote')}</strong> {booking.statusNote}</p>}
      </div>
      {status === 'PENDING' && respondBy && !expired && <p className="text-sm text-muted-foreground">{t('bookings.respondBy', { date: new Date(respondBy).toLocaleString(locale, { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) })}</p>}
      {early && provider && <p className="text-sm text-muted-foreground">{t('bookings.waitForStart')}</p>}
      {status === 'AWAITING_CONFIRMATION' && <p className="text-sm text-muted-foreground">{provider ? t('bookings.waitForCustomer') : t('bookings.checkWork')}</p>}
      {!action && error && <p className="inline-notice" role="alert">{error}</p>}
      {!expired && actions.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t pt-4">
          {actions.map((next, index) => (
            <Button key={next} size="sm" variant={index || next === 'CANCELLED' ? 'outline' : 'default'}
              disabled={busy || (next === 'IN_PROGRESS' && early)}
              onClick={() => needsConfirmation.includes(next) || !provider ? setAction(next) : transition(next)}>
              {label(next)}
            </Button>
          ))}
        </div>
      )}
      {!provider && status === 'COMPLETED' && helperId?._id && <Button asChild variant="outline" size="sm">
        <Link to={'/local/helpers/' + helperId._id + '#review'}>{t('myActivity.leaveReview')}</Link>
      </Button>}
      <Dialog open={!!action} title={action ? label(action) : ''} onClose={close}>
        <p className="text-sm">{t('bookings.confirmChange', { date: dateLabel, time: booking.timeSlot })}</p>
        {allowNote && <label className="form-label mt-4">{t('bookings.reason')}
          <textarea maxLength={300} className="field-input mt-2" value={note} onChange={e => setNote(e.target.value)} />
        </label>}
        {error && <p className="inline-notice mt-3" role="alert">{error}</p>}
        <div className="mt-5 flex flex-wrap gap-3">
          <Button disabled={busy} onClick={() => transition(action)}>{action && label(action)}</Button>
          <Button variant="outline" disabled={busy} onClick={close}>{t('report.back')}</Button>
        </div>
      </Dialog>
    </article>
  );
}
