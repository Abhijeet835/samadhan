import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Globe2, ImagePlus, Loader2, MapPin, Megaphone, X } from 'lucide-react';
import toast from 'react-hot-toast';

import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { categoriesFor, IMPORTANCE_LEVELS } from '@/features/global/constants';
import { uploadPhoto } from '@/features/global/uploadPhoto';
import DuplicateDialog from '@/features/global/DuplicateDialog';
import ReportAssistant from '@/features/global/ReportAssistant';
import { useAuth } from '@/context/AuthContext';
import { saveDraft, loadDraft, clearDraft } from '@/lib/draftStorage';
import { INDIA_STATES_AND_UTS, getCitiesForState } from '@/lib/indiaLocations';
import { currentLang } from '@/features/global/localizeIssue';

const LocationPicker = lazy(() => import('@/features/maps/LocationPicker'));
const initial = { scope: 'LOCAL', topic: '', desiredOutcome: '', allowSocial: false, title: '', description: '', category: '', importance: 'SMALL', address: '', city: '', state: '', pincode: '' };
const inIndia = ({ lng, lat }) => lng >= 68 && lng <= 98 && lat >= 6 && lat <= 38;
const trim = value => value?.trim() || '';

export default function ReportPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const route = useLocation();
  const [form, setForm] = useState(() => {
    const draft = route.state?.assistantDraft;
    const scope = draft?.scope === 'GENERAL' || new URLSearchParams(route.search).get('scope') === 'GENERAL' ? 'GENERAL' : 'LOCAL';
    if (!draft || typeof draft.description !== 'string' || typeof draft.title !== 'string') return { ...initial, scope };
    return {
      ...initial, scope, title: draft.title.slice(0, 150), description: draft.description.slice(0, 2000),
      category: typeof draft.category === 'string' ? draft.category : '',
      importance: IMPORTANCE_LEVELS.includes(draft.importance) ? draft.importance : initial.importance,
    };
  });
  const general = form.scope === 'GENERAL';
  const steps = ['details', general ? 'outcome' : 'location', 'confirm'];
  const [coords, setCoords] = useState({ lat: '', lng: '' });
  const [photos, setPhotos] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState();
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState(() => loadDraft(user._id));
  const [saved, setSaved] = useState(false);
  const [duplicate, setDuplicate] = useState();
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(!navigator.onLine);
  const request = useRef({});
  const heading = useRef(null);
  const input = useRef(null);
  const lang = currentLang(i18n.language);
  const validPin = inIndia(coords);
  const categories = categoriesFor(form.scope, meta?.categories);
  const target = meta?.importanceThresholds[form.importance];
  const location = {
    address: form.address.trim(), city: form.city.trim(), state: form.state, pincode: form.pincode.trim(),
    coordinates: validPin ? [Number(coords.lng), Number(coords.lat)] : null,
  };
  const update = patch => {
    setError('');
    setForm(prev => ({ ...prev, ...patch }));
  };

  useEffect(() => {
    const controller = new AbortController();
    api.get('/issues/meta', { signal: controller.signal }).then(res => setMeta(res.data))
      .catch(() => { if (!controller.signal.aborted) setMeta(null); });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  useEffect(() => {
    if (user.isPractice || draft || busy) return;
    setSaved(false);
    if (!form.title && !form.description) {
      clearDraft(user._id);
      return;
    }
    const timer = setTimeout(() => setSaved(saveDraft(user._id, { ...form, location: general ? null : location, step })), 500);
    return () => clearTimeout(timer);
  }, [form, coords, step, user._id, draft, busy]);

  function resume() {
    const restored = { ...initial };
    for (const key of Object.keys(initial)) {
      const value = draft.location?.[key] ?? draft[key];
      if (typeof value === 'string') restored[key] = value;
    }
    if (!IMPORTANCE_LEVELS.includes(restored.importance)) restored.importance = 'SMALL';
    restored.scope = restored.scope === 'GENERAL' ? 'GENERAL' : 'LOCAL';
    restored.allowSocial = false;
    setForm(restored);
    if (draft.location?.coordinates) {
      const [lng, lat] = draft.location.coordinates;
      setCoords({ lat, lng });
    }
    setDraft(null);
  }

  function changeStep(next) {
    setStep(next);
    setError('');
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start' });
    });
  }

  function mapChange({ lat, lng, address, city, state, pincode }) {
    setCoords({ lat, lng });
    setError('');
    if (!address && !city) return;
    setForm(prev => ({
      ...prev, address: prev.address || trim(address).slice(0, 300),
      city: prev.city || trim(city).slice(0, 100),
      state: prev.state || INDIA_STATES_AND_UTS.find(s => s.nameEn === state || s.nameHi === state)?.nameEn || '',
      pincode: prev.pincode || pincode || '',
    }));
  }

  async function photoSelected(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploading) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return toast.error(t('report.photos.invalidType'));
    if (file.size > 5 * 1024 * 1024) return toast.error(t('report.photos.tooLarge'));
    setUploading(true);
    try {
      const { url } = await uploadPhoto(file);
      setPhotos(prev => [...prev, url].slice(0, meta.maxPhotos));
    } catch {
      toast.error(t('report.photos.failed'));
    } finally {
      setUploading(false);
    }
  }

  function validate() {
    if (form.description.trim().length < 20) return 'report.validation.description';
    if (form.title.trim().length < 5) return 'report.validation.title';
    if (!categories.includes(form.category)) return 'report.validation.category';
    if (general && step > 0) {
      if (form.topic.trim().length < 2 || !/[\p{L}\p{N}]/u.test(form.topic)) return 'general.invalidTopic';
      if (form.desiredOutcome.trim().length < 5) return 'general.invalidOutcome';
    } else if (step > 0) {
      if (!validPin) return 'report.validation.pin';
      if (location.address.length < 3 || !location.state || location.city.length < 2) return 'report.validation.location';
      if (location.pincode && !/^\d{6}$/.test(location.pincode)) return 'report.validation.pincode';
    }
    return '';
  }

  async function submit(force = false) {
    if (busy || uploading || !meta) return;
    const problem = validate();
    if (problem) return setError(problem);
    if (step < 2) return changeStep(step + 1);
    setBusy(true);
    setError('');
    const payload = {
      title: form.title.trim(), description: form.description.trim(), category: form.category,
      language: lang, importance: form.importance,
      ...(general ? { scope: 'GENERAL', topic: trim(form.topic), desiredOutcome: trim(form.desiredOutcome), allowSocial: form.allowSocial } : { location, photos }),
    };
    const signature = JSON.stringify(payload);
    if (request.current.signature !== signature) request.current = { signature, key: 'report:' + crypto.randomUUID() };
    try {
      const { data } = await api.post('/issues', { ...payload, force, idempotencyKey: request.current.key });
      clearDraft(user._id);
      toast.success(t('report.success'));
      navigate('/issues/' + data.issue._id, { replace: true });
    } catch (err) {
      const problem = err.response?.data?.error;
      if (problem?.code === 'DUPLICATE_FOUND') setDuplicate(problem.existingIssue || problem.details?.existingIssue);
      else {
        setDuplicate(null);
        setError(problem?.code && i18n.exists('errors.' + problem.code) ? 'errors.' + problem.code : 'report.submitFailed');
      }
      setBusy(false);
    }
  }

  const field = (name, label, options) => (
    <div>
      <label htmlFor={name} className="form-label">{t(label)}</label>
      <input id={name} value={form[name]} className="field-input"
        onChange={event => update({ [name]: event.target.value })} {...options} />
    </div>
  );

  if (user.isPractice) return (
    <div className="wrap max-w-xl py-10">
      <h1 className="section-title">{t('practice.title')}</h1>
      <p className="my-5">{t('errors.PRACTICE_ONLY')}</p>
      <Button onClick={() => navigate('/local?q=Mesra')}>{t('home.findHelp')}</Button>
    </div>
  );

  return (
    <div className="wrap max-w-[1090px] py-8 lg:py-12">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
        <h1 className="section-title">{t('report.title')}</h1>
        {saved && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><CheckCircle2 size={15} />{t('draft.saved')}</span>}
      </div>
      {meta === undefined ? <p role="status">{t('common.loading')}</p> : !meta ? (
        <div className="inline-notice">{t('report.unavailable')}<button className="text-link" onClick={() => { setMeta(undefined); setAttempt(n => n + 1); }}>{t('common.retry')}</button></div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_290px]">
          <form onSubmit={event => { event.preventDefault(); submit(); }} className="quiet-panel min-w-0 space-y-6 sm:p-8" noValidate>
            <ol aria-label={t('report.stepsAria')} className="flex justify-between gap-1 border-b pb-5">
              {steps.map((key, i) => (
                <li key={key} aria-current={i === step ? 'step' : undefined}>
                  <button type="button" disabled={i >= step || busy || uploading} onClick={() => changeStep(i)}
                    className={'flex items-center gap-1.5 text-xs font-bold sm:gap-2 sm:text-sm ' + (i > step ? 'text-muted-foreground' : 'text-primary')}>
                    <span className={'grid h-6 w-6 place-items-center rounded-full text-xs sm:h-7 sm:w-7 ' + (i <= step ? 'bg-primary text-white' : 'bg-muted')}>
                      {i < step ? <Check size={15} /> : i + 1}
                    </span>{t('report.steps.' + key)}
                  </button>
                </li>
              ))}
            </ol>
            <h2 ref={heading} tabIndex={-1} className="text-xl font-bold tracking-tight outline-none">{t('report.headings.' + steps[step])}</h2>
            {step === 0 && (
              <>
                <fieldset>
                  <legend className="form-label">{t('general.kind')}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {['LOCAL', 'GENERAL'].map(scope => (
                      <label key={scope} className={'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 ' + (form.scope === scope ? 'border-primary bg-accent text-primary' : '')}>
                        <input type="radio" className="mt-1 h-4 w-4 shrink-0 accent-primary" name="scope" checked={form.scope === scope}
                          disabled={uploading} onChange={() => update({ scope, category: '', allowSocial: false })} />
                        <span className="text-sm font-bold">{scope === 'GENERAL' ? t('general.label') : t('general.local')}
                          <span className="mt-1 block text-xs font-normal leading-relaxed">{scope === 'GENERAL' ? t('general.hint') : t('general.localHint')}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {general && <p className="rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-950">{t('general.privacy')}</p>}
                <div>
                  <label className="form-label" htmlFor="description">{t('report.fields.descLabel')}</label>
                  <textarea id="description" className="field-input min-h-32 resize-y" placeholder={general ? t('general.example') : t('report.fields.descPlaceholder')}
                    maxLength={2000} value={form.description} onChange={e => update({ description: e.target.value })} />
                  <p className="flex justify-between text-xs text-muted-foreground"><span>{general ? t('general.descHint') : t('report.fields.descHint')}</span><span>{form.description.length}/2000</span></p>
                </div>
                <ReportAssistant key={form.scope} form={form} update={update} available={meta.aiAvailable} />
                {field('title', 'report.fields.titleLabel', { maxLength: 150, placeholder: general ? t('general.titleExample') : t('report.fields.titlePlaceholder') })}
                <div>
                  <label htmlFor="category" className="form-label">{t('report.fields.categoryLabel')}</label>
                  <select id="category" className="field-input" value={form.category} onChange={e => update({ category: e.target.value })}>
                    <option value="">{t('report.fields.categoryPlaceholder')}</option>
                    {categories.map(cat => <option key={cat} value={cat}>{t('issues.categories.' + cat)}</option>)}
                  </select>
                </div>
                <fieldset>
                  <legend className="form-label">{general ? t('general.affected') : t('report.fields.importanceLabel')}</legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {IMPORTANCE_LEVELS.map(level => (
                      <label key={level} className={'flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold ' +
                        (form.importance === level ? 'border-primary bg-accent text-primary' : '')}>
                        <input type="radio" name="importance" value={level} checked={form.importance === level}
                          className="accent-primary" onChange={() => update({ importance: level })} />
                        {t((general ? 'general.impact.' : 'report.scope.') + level)}
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{general ? t('general.target', { target }) : t('report.fields.supportersTarget', { count: target })}</p>
                </fieldset>
                {!general && meta.maxPhotos > 0 && <div>
                  <p className="form-label">{t('report.photos.hint')}</p>
                  <div className="flex flex-wrap items-center gap-3">
                    {photos.map(url => (
                      <div key={url} className="relative">
                        <img src={url} alt="" className="h-20 w-20 rounded-xl object-cover" />
                        <button type="button" className="absolute right-0 top-0 rounded-full bg-white p-1"
                          aria-label={t('report.photos.remove')} onClick={() => setPhotos(prev => prev.filter(x => x !== url))}><X size={16} /></button>
                      </div>
                    ))}
                    <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={photoSelected} />
                    {photos.length < meta.maxPhotos && <Button type="button" variant="outline" disabled={uploading || offline} onClick={() => input.current?.click()}>
                      <ImagePlus />{uploading ? t('report.photos.uploading') : t('report.photos.add')}
                    </Button>}
                  </div>
                </div>}
              </>
            )}
            {step === 1 && general && (
              <>
                <p className="text-sm leading-relaxed text-muted-foreground">{t('general.guide')}</p>
                {field('topic', 'general.topic', { maxLength: 120, placeholder: t('general.topicExample') })}
                <div>
                  <label className="form-label" htmlFor="desiredOutcome">{t('general.outcome')}</label>
                  <textarea id="desiredOutcome" rows={4} className="field-input" value={form.desiredOutcome} maxLength={400}
                    onChange={e => update({ desiredOutcome: e.target.value })} placeholder={t('general.outcomeExample')} />
                </div>
                <label className="flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed">
                  <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-primary" checked={form.allowSocial} onChange={e => update({ allowSocial: e.target.checked })} />
                  {t('general.consent')}
                </label>
                <p className="text-sm text-muted-foreground">{t('general.privacy')}</p>
              </>
            )}
            {step === 1 && !general && (
              <>
                <p className="text-sm text-muted-foreground">{t('report.locationHint')}</p>
                <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}>
                  <LocationPicker value={validPin ? { lat: Number(coords.lat), lng: Number(coords.lng) } : null} onChange={mapChange} height={310} />
                </Suspense>
                <details className="text-sm text-primary">
                  <summary className="cursor-pointer font-semibold">{t('report.coordinates')}</summary>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    {['lat', 'lng'].map(k => (
                      <label key={k} className="form-label">{k === 'lat' ? t('report.lat') : t('report.lng')}
                        <input type="number" inputMode="decimal" step="any" value={coords[k]} className="field-input mt-1"
                          onChange={e => { setError(''); setCoords({ ...coords, [k]: e.target.value }); }} />
                      </label>
                    ))}
                  </div>
                </details>
                {field('address', 'report.fields.addressLabel', { maxLength: 300 })}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="state" className="form-label">{t('report.fields.stateLabel')}</label>
                    <select id="state" value={form.state} className="field-input" onChange={e => update({ state: e.target.value, city: '', pincode: '' })}>
                      <option value="">{t('report.stateHint')}</option>
                      {INDIA_STATES_AND_UTS.map(s => <option key={s.code} value={s.nameEn}>{lang === 'hi' ? s.nameHi : s.nameEn}</option>)}
                    </select>
                  </div>
                  {field('city', 'report.fields.cityLabel', { list: 'cities', maxLength: 100 })}
                  <datalist id="cities">{getCitiesForState(form.state).map(city => <option key={city.nameEn} value={city.nameEn} />)}</datalist>
                  {field('pincode', 'report.fields.pincodeLabel', { maxLength: 6, inputMode: 'numeric' })}
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <div className="space-y-3 break-words rounded-2xl bg-background p-5">
                  <span className="kicker">{t('issues.categories.' + form.category)}</span>
                  <h3 className="text-2xl font-bold leading-tight">{form.title}</h3>
                  <p className="whitespace-pre-line leading-relaxed">{form.description}</p>
                  {general ? <div className="space-y-2 border-t pt-3 text-sm">
                    <p className="font-bold">{form.topic}</p>
                    <p>{form.desiredOutcome}</p>
                    <p className="font-semibold">{form.allowSocial ? t('general.socialYes') : t('general.socialNo')}</p>
                  </div> : <p className="flex gap-2 text-sm text-muted-foreground"><MapPin className="shrink-0" size={17} />{[location.address, location.city, location.state, location.pincode].filter(Boolean).join(', ')}</p>}
                  {!general && photos.length > 0 && <div className="flex gap-2">{photos.map(url => <img className="h-24 w-1/4 rounded-lg object-cover" alt="" key={url} src={url} />)}</div>}
                  <p className="text-sm font-semibold text-primary">{t((general ? 'general.impact.' : 'report.scope.') + form.importance)} · {general ? t('general.target', { target }) : t('report.fields.supportersTarget', { count: target })}</p>
                </div>
                <p className="flex gap-2 text-sm text-muted-foreground"><Globe2 size={18} className="shrink-0" />{general ? t('general.confirm') : t('report.confirm.disclaimer')}</p>
              </>
            )}
            {error && <p className="inline-notice" role="alert">{t(error)}</p>}
            {offline && <p className="inline-notice" role="status">{t('report.offline')}</p>}
            <div className="flex items-center justify-between gap-3 border-t pt-5">
              {step > 0 && <Button type="button" variant="ghost" disabled={busy} onClick={() => changeStep(step - 1)}><ArrowLeft />{t('report.back')}</Button>}
              <Button type="submit" disabled={busy || uploading || (step === 2 && offline)} className="ml-auto px-6">
                {busy && <Loader2 className="animate-spin" />}{step === 2 ? t('report.confirm.submit') : t('report.next')}<ArrowRight />
              </Button>
            </div>
          </form>
          <aside className="rounded-2xl bg-[#f5efdd] p-6">
            <Megaphone size={26} className="mb-4 text-[#944220]" />
            <h2 className="font-display text-xl font-semibold">{t('report.guideTitle')}</h2>
            <p className="mt-3 text-sm leading-relaxed">{general ? t('general.guide') : t('report.subtitle')}</p>
            <p className="mt-3 text-sm leading-relaxed">{general ? t('general.confirm') : t('report.privacy')}</p>
          </aside>
        </div>
      )}
      <Dialog open={!!draft} onClose={() => setDraft(null)} title={t('draft.resumeTitle')}>
        <p className="text-sm text-muted-foreground">{t('draft.resumeBody')}</p>
        <div className="mt-4 flex gap-2">
          <Button onClick={resume}>{t('draft.resume')}</Button>
          <Button variant="outline" onClick={() => { clearDraft(user._id); setDraft(null); }}>{t('draft.discard')}</Button>
        </div>
      </Dialog>
      <DuplicateDialog duplicate={duplicate} onClose={() => setDuplicate(null)} onForce={() => submit(true)} forcing={busy}
        onSupported={() => { setBusy(true); clearDraft(user._id); }} />
    </div>
  );
}
