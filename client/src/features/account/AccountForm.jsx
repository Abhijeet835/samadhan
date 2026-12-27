import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Eye, EyeOff, Loader2, Store, UserRound } from 'lucide-react';
import toast from 'react-hot-toast';

import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { getErrorMessage } from '@/lib/errors';
import { useEmailOptions } from './useEmailOptions';

export function AccountForm({ register = false }) {
  const { t, i18n } = useTranslation();
  const auth = useAuth();
  const location = useLocation();
  const available = useEmailOptions();
  const [view, setView] = useState(register ? 'register' : 'login');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: '', phone: '', email: '', password: '', code: '',
    role: location.state?.from === '/local/register' || location.search === '?role=provider' ? 'PROVIDER' : 'CONSUMER',
  });
  const recovery = view === 'recovery' || view === 'reset';
  const choose = next => {
    setView(next);
    setError('');
    setVisible(false);
    setForm(prev => ({ ...prev, password: '', code: '' }));
  };
  useEffect(() => { setError(''); }, [i18n.language]);

  function input(key) {
    return { name: key, value: form[key], onChange: e => { setError(''); setForm({ ...form, [key]: e.target.value }); } };
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const { password, phone, name, role, code } = form;
    const email = form.email.trim();
    if (register && !/^[6-9]\d{9}$/.test(phone)) return setError(t('auth.phoneHint'));
    if ((register || view === 'reset') && (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s]).{8,}$/u.test(password)
      || new TextEncoder().encode(password).length > 72)) return setError(t('auth.passwordHint'));
    setBusy(true);
    setError('');
    try {
      if (view === 'recovery') {
        await api.post('/auth/password/request', { email });
        choose('reset');
      } else if (view === 'reset') {
        await api.post('/auth/password/reset', { email, code, newPassword: password });
        choose('login');
        toast.success(t('auth.recovered'));
      } else {
        const res = register
          ? await auth.register({ name: name.trim(), email, phone, role, password, language: i18n.language.startsWith('hi') ? 'hi' : 'en' })
          : await auth.login({ email, password });
        if (!res.success) setError(res.error);
      }
    } catch (err) {
      setError(getErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap max-w-[1120px] py-7 sm:py-12">
      <div className="grid overflow-hidden rounded-[26px] border bg-white shadow-soft md:grid-cols-[.9fr_1fr]">
        <aside className="hidden flex-col justify-between bg-[#fff4de] md:flex">
          <div className="p-9 lg:p-12">
            <p className="kicker">{t('auth.side.label')}</p>
            <h2 className="mt-4 font-display text-4xl font-semibold leading-[1.08] tracking-tight text-primary lg:text-5xl">{t('auth.side.heading')}</h2>
            <p className="mt-5 max-w-sm leading-relaxed text-[#38574b]">{t('auth.side.body')}</p>
          </div>
          <img className="h-60 w-full object-cover object-[70%_60%] [mask-image:linear-gradient(transparent,black_16%)] lg:h-80" alt="" src="/neighbourhood.webp" />
        </aside>
        <div className="my-auto p-5 py-8 sm:p-9 lg:p-12">
          <h1 className="section-title">{t(`auth.${view}.title`)}</h1>
          <p className="mb-6 mt-2 text-sm leading-relaxed text-muted-foreground">{t(`auth.${view}.subtitle`)}</p>
          <form onSubmit={submit} className="space-y-4">
            {register && (
              <>
                <fieldset>
                  <legend className="form-label">{t('auth.role.label')}</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {['CONSUMER', 'PROVIDER'].map(value => {
                      const Icon = value === 'CONSUMER' ? UserRound : Store;
                      return (
                        <button key={value} type="button" aria-pressed={form.role === value} onClick={() => setForm({ ...form, role: value })}
                          className={'flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-bold ' +
                            (form.role === value ? 'border-primary bg-secondary text-primary' : 'text-muted-foreground')}>
                          <Icon size={17} className="shrink-0" />{t(`auth.role.${value.toLowerCase()}`)}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">{t(`auth.role.${form.role.toLowerCase()}Desc`)}</p>
                </fieldset>
                <label className="form-label">{t('auth.name')}
                  <input autoComplete="name" {...input('name')} required minLength={2} maxLength={100} className="field-input mt-1.5 font-normal" placeholder={t('auth.namePlaceholder')} />
                </label>
              </>
            )}
            <label className="form-label">{t('auth.email')}
              <input autoComplete="email" type="email" {...input('email')} readOnly={view === 'reset'} required maxLength={254}
                className="field-input mt-1.5 font-normal read-only:bg-muted" placeholder={t('auth.emailPlaceholder')} />
            </label>
            {register && <label className="form-label">{t('auth.phone')}
              <input autoComplete="tel-national" type="tel" inputMode="numeric" {...input('phone')} required maxLength={10}
                className="field-input mt-1.5 font-normal" placeholder={t('auth.phonePlaceholder')} />
            </label>}
            {view === 'reset' && <label className="form-label">{t('accountMail.code')}
              <input autoComplete="one-time-code" inputMode="numeric" {...input('code')} required pattern="[0-9]{6}" maxLength={6} className="field-input mt-1.5" />
            </label>}
            {view !== 'recovery' && (
              <div>
                <label className="form-label" htmlFor="password">{view === 'reset' ? t('profile.password.new') : t('auth.password')}</label>
                <div className="relative">
                  <input id="password" {...input('password')} type={visible ? 'text' : 'password'} required
                    autoComplete={view === 'login' ? 'current-password' : 'new-password'} className="field-input pr-12" placeholder={t('auth.passwordPlaceholder')} />
                  <button type="button" aria-label={visible ? t('auth.hidePassword') : t('auth.showPassword')}
                    onClick={() => setVisible(v => !v)} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-muted-foreground">
                    {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {view === 'login' && available && <button type="button" className="text-link mt-2" onClick={() => choose('recovery')}>{t('auth.forgot')}</button>}
                {view !== 'login' && <p className="mt-1.5 text-xs text-muted-foreground">{t('auth.passwordHint')}</p>}
              </div>
            )}
            {error && <p className="inline-notice" role="alert">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />}{t(`auth.${view}.button`)}
            </Button>
          </form>
          {recovery ? <button type="button" className="text-link mt-5" onClick={() => choose('login')}>{t('auth.backLogin')}</button> : (
            <p className="mt-6 text-center text-sm text-muted-foreground">
              {register ? t('auth.register.hasAccount') : t('auth.login.noAccount')}{' '}
              <Link to={register ? '/login' : '/register'} state={location.state} className="text-link">
                {register ? t('auth.register.loginLink') : t('auth.login.registerLink')}
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
