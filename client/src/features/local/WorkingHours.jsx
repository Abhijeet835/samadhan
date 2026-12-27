import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';

const days = [1, 2, 3, 4, 5, 6, 0];

export default function WorkingHours({ helper, slots, onChange }) {
  const { t, i18n } = useTranslation();
  const [hours, setHours] = useState(helper.schedule?.hours ?? slots.map(s => s.hour));
  const [weekdays, setWeekdays] = useState(helper.schedule?.weekdays ?? days);
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const dayName = new Intl.DateTimeFormat(i18n.language, { weekday: 'short', timeZone: 'UTC' });

  function toggle(setter, key) {
    setChanged(true);
    setter(prev => prev.includes(key) ? prev.filter(v => v !== key) : [...prev, key]);
  }
  async function save() {
    setSaving(true);
    try {
      const { data } = await api.patch('/helpers/me', { schedule: { hours, weekdays } });
      setChanged(false);
      onChange(data.helper);
      toast.success(t('local.saved'));
    } catch (err) {
      toast.error(getErrorMessage(err, t));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="quiet-panel mt-5 space-y-4">
      <div>
        <h2 className="text-lg font-bold">{t('bookings.schedule')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('bookings.scheduleHint')}</p>
      </div>
      <fieldset disabled={saving}>
        <legend className="form-label">{t('bookings.weekdays')}</legend>
        <div className="flex flex-wrap gap-2">
          {days.map(day => <button key={day} type="button" className="chip" aria-pressed={weekdays.includes(day)}
            onClick={() => toggle(setWeekdays, day)}>{dayName.format(Date.UTC(2023, 0, 1 + day))}</button>)}
        </div>
      </fieldset>
      <fieldset disabled={saving}>
        <legend className="form-label">{t('bookings.slotLabel')}</legend>
        <div className="flex flex-wrap gap-2">
          {slots.map(({ hour, label }) => <button key={hour} type="button" className="chip" aria-pressed={hours.includes(hour)}
            onClick={() => toggle(setHours, hour)}>{label.replaceAll(':00', '').replace(' - ', ' – ')}</button>)}
        </div>
      </fieldset>
      <Button type="button" disabled={saving || !changed || !hours.length || !weekdays.length} onClick={save}>{t('profile.save')}</Button>
    </section>
  );
}
