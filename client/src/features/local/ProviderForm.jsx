import { lazy, Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, MapPin, Store, Upload } from 'lucide-react';
import toast from 'react-hot-toast';

import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { uploadPhoto } from '@/features/global/uploadPhoto';
import api from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { getCitiesForState, getStateLabel, INDIA_STATES_AND_UTS } from '@/lib/indiaLocations';
import { normalizeLocalCat } from './constants';

const LocationPicker = lazy(() => import('@/features/maps/LocationPicker'));

function initialValues(helper, user) {
  const area = helper?.serviceLocation;
  return {
    displayName: helper?.displayName ?? user?.name ?? '',
    phone: helper?.phone ?? user?.phone ?? '',
    bio: helper?.bio ?? '',
    price: helper ? helper.basePricePaise / 100 : '',
    experienceYears: helper?.experienceYears ?? 0,
    categories: (helper?.categories || []).map(normalizeLocalCat),
    photoUrl: helper?.photoUrl ?? '',
    radiusKm: helper?.radiusKm ?? 5,
    servesBitMesra: helper?.servesBitMesra === true,
    state: area?.state || '', city: area?.city || '', pincode: area?.pincode || '',
    lat: area?.coordinates?.[1] ?? '', lng: area?.coordinates?.[0] ?? '',
  };
}

export default function ProviderForm({ helper, onSaved }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [form, set] = useState(() => initialValues(helper, user));
  const [meta, setMeta] = useState(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState('');
  const patch = values => set(prev => ({ ...prev, ...values }));
  const input = name => ({ name, value: form[name], onChange: e => patch({ [name]: e.target.value }), className: 'field-input mt-1.5 font-normal' });
  const cities = getCitiesForState(form.state);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    api.get('/helpers/meta', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setMeta(data);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [retry]);

  const selected = form.categories.filter(key => meta?.categories.includes(key));
  const lat = Number(form.lat);
  const lng = Number(form.lng);
  const validPin = lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98;
  function choosePin(point) {
    set(prev => ({
      ...prev, lat: +point.lat.toFixed(6), lng: +point.lng.toFixed(6),
      state: point.state || prev.state, city: point.city || prev.city, pincode: point.pincode || prev.pincode,
    }));
  }

  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploading) return;
    setUploading(true);
    try {
      const { url } = await uploadPhoto(file);
      patch({ photoUrl: url });
    } catch {
      toast.error(t('report.photos.failed'));
    } finally {
      setUploading(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (saving || uploading) return;
    if (!selected.length) return setMessage(t('local.selectOneCategory'));
    if (!validPin) return setMessage(t('report.validation.pin'));
    if (form.bio.trim().length < 20) return setMessage(t('report.validation.description'));
    setMessage('');
    setSaving(true);
    try {
      const payload = {
        displayName: form.displayName.trim(), phone: form.phone, bio: form.bio.trim(),
        experienceYears: Number(form.experienceYears), categories: selected,
        basePricePaise: Math.round(Number(form.price) * 100),
        radiusKm: Number(form.radiusKm),
        servesBitMesra: form.state === 'Jharkhand' && form.servesBitMesra,
        ...(form.photoUrl !== helper?.photoUrl && { photoUrl: form.photoUrl }),
        serviceLocation: {
          state: form.state, city: form.city.trim(), pincode: form.pincode,
          address: helper?.serviceLocation?.address || '', coordinates: [lng, lat],
        },
      };
      const { data } = helper ? await api.patch('/helpers/me', payload) : await api.post('/helpers', payload);
      if (!helper) toast.success(t('local.registered'));
      else if (data.helper.verificationStatus === 'PENDING' && helper.verificationStatus === 'VERIFIED') {
        toast(t('local.reverifyNotice'), { duration: 6000 });
      } else toast.success(t('local.saved'));
      await onSaved(data.helper);
    } catch (err) {
      if (!helper && err.response?.data?.error?.code === 'HELPER_PROFILE_EXISTS') return onSaved();
      setMessage(getErrorMessage(err, t));
    } finally {
      setSaving(false);
    }
  }

  if (failed) return <div className="inline-notice mt-5">{t('local.loadFailed')} <button type="button" className="text-link" onClick={() => setRetry(n => n + 1)}>{t('common.retry')}</button></div>;
  if (!meta) return <p role="status" className="mt-5">{t('common.loading')}</p>;
  if (!meta.categories.length) return <p className="inline-notice mt-5">{t('local.enrolmentClosed')}</p>;

  return (
    <form onSubmit={submit} className="mt-5 space-y-5">
      <section className="quiet-panel space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-bold"><Store size={19} />{helper ? t('local.editProfile') : t('local.about')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="form-label">{t('local.displayName')}
            <input {...input('displayName')} minLength={2} maxLength={80} required />
          </label>
          <label className="form-label">{t('local.phone')}
            <input {...input('phone')} type="tel" pattern="[6-9][0-9]{9}" maxLength={10} autoComplete="tel-national" required />
            <span className="mt-1.5 block text-xs font-normal text-muted-foreground">{t('local.phonePrivacy')}</span>
          </label>
        </div>
        <fieldset>
          <legend className="form-label">{t('local.categoriesLabel')}</legend>
          <div className="flex flex-wrap gap-2">
            {meta.categories.map(key => {
              const active = selected.includes(key);
              return (
                <button key={key} type="button" className="chip disabled:opacity-50" aria-pressed={active} disabled={!active && selected.length === 4}
                  onClick={() => patch({ categories: active ? selected.filter(c => c !== key) : [...selected, key] })}>
                  {t(`local.categories.${key}`)}
                </button>
              );
            })}
          </div>
        </fieldset>
        <label className="form-label">{t('local.bio')}
          <textarea {...input('bio')} rows={3} minLength={20} maxLength={600} required placeholder={t('local.bioHint')} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="form-label">{t('bookings.basePriceLabel')}
            <input {...input('price')} type="number" min={1} step="0.01" max={50000} required />
          </label>
          <label className="form-label">{t('local.experienceYears')}
            <input {...input('experienceYears')} type="number" min={0} max={60} required />
          </label>
        </div>
        <p className="text-sm text-muted-foreground">{t('local.fees')}</p>
        {(meta.photosEnabled || form.photoUrl) && (
          <div className="flex flex-wrap items-center gap-3">
            {form.photoUrl ? (
              <>
                <img src={form.photoUrl} alt={t('common.preview')} className="h-16 w-16 rounded-xl object-cover" />
                <button className="text-link" type="button" onClick={() => patch({ photoUrl: '' })}>{t('report.photos.remove')}</button>
              </>
            ) : (
              <label className="chip cursor-pointer focus-within:ring-2 focus-within:ring-primary">
                {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}{t('local.addPhoto')}
                <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={upload} />
              </label>
            )}
          </div>
        )}
      </section>
      <section className="quiet-panel space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-bold"><MapPin size={19} />{t('local.serviceLocation')}</h2>
        <p className="text-sm text-muted-foreground">{t('local.pinHelp')}</p>
        <Suspense fallback={<p>{t('common.loading')}</p>}>
          <LocationPicker value={validPin ? { lat, lng } : null} onChange={choosePin} radiusKm={Number(form.radiusKm)} height={255} />
        </Suspense>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="form-label">{t('report.fields.stateLabel')}
            <select {...input('state')} required>
              <option value="">{t('local.chooseState')}</option>
              {INDIA_STATES_AND_UTS.map(s => <option key={s.code} value={s.nameEn}>{getStateLabel(s.nameEn, i18n.language)}</option>)}
            </select>
          </label>
          <label className="form-label">{t('report.fields.cityLabel')}
            <input {...input('city')} list="listing-cities" maxLength={100} required />
            <datalist id="listing-cities">{cities.map(c => <option key={c.nameEn} value={c.nameEn}>{c.nameHi}</option>)}</datalist>
          </label>
          <label className="form-label">{t('report.fields.pincodeLabel')}
            <input {...input('pincode')} inputMode="numeric" maxLength={6} pattern="[0-9]{6}" />
          </label>
          <label className="form-label">{t('local.radiusLabel')}
            <input {...input('radiusKm')} type="number" min={1} max={25} required />
          </label>
        </div>
        {form.state === 'Jharkhand' && (
          <div className="flex items-start gap-3 rounded-xl bg-secondary p-4 text-sm">
            <input id="mesra-coverage" aria-describedby="mesra-review" type="checkbox" checked={form.servesBitMesra} className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              onChange={event => patch({ servesBitMesra: event.target.checked })} />
            <div>
              <label htmlFor="mesra-coverage" className="font-bold">{t('campus.optIn')}</label>
              <p id="mesra-review" className="mt-1">{t('campus.review')}</p>
            </div>
          </div>
        )}
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-primary">{t('report.coordinates')}</summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="form-label">{t('report.lat')}<input {...input('lat')} type="number" step="any" /></label>
            <label className="form-label">{t('report.lng')}<input {...input('lng')} type="number" step="any" /></label>
          </div>
        </details>
      </section>
      {helper && <p className="text-sm text-muted-foreground">{t('local.reverifyHint')}</p>}
      {message && <p role="alert" className="inline-notice">{message}</p>}
      <Button type="submit" disabled={saving || uploading} className="w-full sm:w-auto">
        {saving && <Loader2 className="animate-spin" />}{helper ? t('local.saveProfile') : t('local.registerSubmit')}
      </Button>
    </form>
  );
}
