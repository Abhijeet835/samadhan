import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { CalendarCheck, Loader2, ShieldCheck } from 'lucide-react';

import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { formatPaise } from '@/features/wallet/money';
import { getErrorMessage } from '@/lib/errors';
import { getStateLabel } from '@/lib/indiaLocations';

function BookingForm({ helper, initialCategory, onBooked, saving, setSaving }) {
  const { t, i18n } = useTranslation();
  const [day, setDay] = useState();
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState('');
  const [category, setCategory] = useState(initialCategory || '');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const request = useRef({});
  const { city, state } = helper.serviceLocation;
  const area = [city, getStateLabel(state, i18n.language)].filter(Boolean).join(', ');

  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    setSlot('');
    setError('');
    api.get('/bookings/availability', {
      params: { helperId: helper._id, scheduledDate: date || undefined }, signal: ctl.signal,
    }).then(({ data }) => {
      if (ctl.signal.aborted) return;
      setDay(data);
      setCategory(prev => data.categories.includes(prev) ? prev : data.categories[0]);
    }).catch(err => {
      if (!ctl.signal.aborted) setError(getErrorMessage(err, t));
    }).finally(() => {
      if (!ctl.signal.aborted) setLoading(false);
    });
    return () => ctl.abort();
  }, [date, retry, helper._id, t]);

  async function submit(event) {
    event.preventDefault();
    if (!slot || loading || saving || !day || error || address.trim().length < 3) return;
    setSaving(true);
    setWarning('');
    const body = {
      helperId: helper._id, category, serviceTitle: t('local.categories.' + category),
      scheduledDate: day.scheduledDate, timeSlot: slot, serviceAddress: { address: address.trim(), city, state },
      notes: notes.trim(), amountPaise: day.amountPaise,
    };
    const signature = JSON.stringify(body);
    if (request.current.signature !== signature) request.current = { key: 'booking:' + crypto.randomUUID(), signature };
    try {
      const { data } = await api.post('/bookings', { ...body, idempotencyKey: request.current.key });
      toast.success(t('bookings.createdSuccess'));
      onBooked(data.booking);
    } catch (err) {
      setWarning(getErrorMessage(err, t));
      if (['BOOKING_SLOT_TAKEN', 'BOOKING_SLOT_INVALID', 'BOOKING_PRICE_CHANGED', 'BOOKING_CATEGORY_INVALID'].includes(err.response?.data?.error?.code)) {
        setRetry(n => n + 1);
      }
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary p-4">
        <div>
          <p className="font-bold">{helper.displayName}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{area}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold text-primary">{formatPaise(day?.amountPaise ?? helper.basePricePaise, i18n.language)}</p>
          <p className="text-xs text-muted-foreground">{t('bookings.estimatedFee')}</p>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{helper.isPractice ? t('practice.visit') : t('bookings.direct')}</p>
      <fieldset disabled={saving} className="space-y-4">
        {day && <div className="grid gap-3 sm:grid-cols-2">
          <label className="form-label">{t('bookings.serviceLabel')}
            <select value={category} onChange={e => setCategory(e.target.value)} className="field-input mt-1.5">
              {day.categories.map(id => <option key={id} value={id}>{t('local.categories.' + id)}</option>)}
            </select>
          </label>
          <label className="form-label">{t('bookings.dateLabel')}
            <input type="date" min={day.today} max={day.lastDate} value={date || day.scheduledDate} required className="field-input mt-1.5"
              onChange={e => { setDate(e.target.value); setWarning(''); setSlot(''); }} />
          </label>
        </div>}
        {loading ? <p role="status" className="text-sm">{t('common.loading')}</p> : error ? (
          <div className="inline-notice" role="alert">{error}
            <button type="button" className="text-link" onClick={() => setRetry(n => n + 1)}>{t('common.retry')}</button>
          </div>
        ) : day && (
          <fieldset>
            <legend className="form-label">{t('bookings.slotLabel')}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {day.slots.map(s => (
                <button key={s.label} type="button" disabled={!s.available} aria-pressed={slot === s.label}
                  className="chip rounded-xl px-1 py-2 text-xs disabled:cursor-not-allowed disabled:bg-muted disabled:font-normal disabled:line-through"
                  onClick={() => setSlot(s.label)}>
                  {s.label.replaceAll(':00', '').replace(' - ', ' – ')}
                </button>
              ))}
            </div>
            {!day.slots.some(s => s.available) && <p className="mt-2 text-sm text-amber-900">{t('bookings.noTimes')}</p>}
          </fieldset>
        )}
        <label className="form-label">{t('bookings.addressLabel', { area })}
          <input required minLength={3} maxLength={300} className="field-input mt-1.5" autoComplete="street-address"
            placeholder={t('bookings.addressPlaceholder')} value={address} onChange={e => setAddress(e.target.value)} />
        </label>
        <label className="form-label">{t('bookings.notesLabel')}
          <textarea rows={2} maxLength={500} className="field-input mt-1.5" placeholder={t('bookings.notesPlaceholder')}
            value={notes} onChange={e => setNotes(e.target.value)} />
        </label>
      </fieldset>
      <p className="flex gap-2 text-xs leading-relaxed text-muted-foreground"><ShieldCheck size={16} className="shrink-0" />{helper.isPractice ? t('practice.address') : t('bookings.private')}</p>
      {warning && <p className="inline-notice" role="alert">{warning}</p>}
      <Button type="submit" disabled={!slot || !category || saving || loading || !!error || address.trim().length < 3} className="w-full">
        {saving ? <Loader2 className="animate-spin" /> : <CalendarCheck />}{t('bookings.confirmCta')}
      </Button>
    </form>
  );
}

export default function BookServiceDialog({ helper, initialCategory, open, onClose, onBooked }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  return (
    <Dialog open={open} onClose={() => !saving && onClose()} title={t('bookings.dialogTitle')} maxWidth="max-w-xl">
      {isAuthenticated ? <BookingForm helper={helper} initialCategory={initialCategory} onBooked={booking => {
        onBooked?.(booking);
        navigate('/my-activity?tab=bookings');
      }} saving={saving} setSaving={setSaving} /> : (
        <>
          <p className="mb-5 text-muted-foreground">{t('bookings.loginRequired')}</p>
          <Button asChild><Link to="/login" state={{ from: '/local/helpers/' + helper._id }}>{t('nav.login')}</Link></Button>
        </>
      )}
    </Dialog>
  );
}
