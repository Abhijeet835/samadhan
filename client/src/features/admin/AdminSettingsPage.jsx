import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';

import api from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

export default function AdminSettingsPage() {
  const { t } = useTranslation();
  const [config, setConfig] = useState(null);
  const [draft, setDraft] = useState({});
  const [categories, setCategories] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [s, c] = await Promise.all([api.get('/admin/settings'), api.get('/admin/categories')]);
      setConfig(s.data);
      setDraft(Object.fromEntries(s.data.settings.map(row => [row.key, row.value])));
      setCategories(c.data);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (error) return <div className="inline-notice">{t('admin.loadFailed')} <button className="text-link" onClick={load}>{t('common.retry')}</button></div>;
  if (!config || !categories) return <p role="status">{t('common.loading')}</p>;

  const demo = config.demoImportanceThresholds;
  const limits = [demo.SMALL, demo.MEDIUM, demo.LARGE].join(' / ');
  const changes = config.settings.filter(s => s.value !== draft[s.key]);
  const order = draft.smallIssueThreshold < draft.mediumIssueThreshold && draft.mediumIssueThreshold < draft.largeIssueThreshold;
  const fmt = value => typeof value === 'boolean' ? (value ? t('admin.enabled') : t('ops.off')) : value;

  async function save() {
    setBusy(true);
    try {
      await api.patch('/admin/settings', Object.fromEntries(changes.map(s => [s.key, draft[s.key]])));
      setConfirm(false);
      toast.success(t('admin.done'));
      await load();
    } catch (err) {
      toast.error(getErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(kind, key, enabled) {
    const listKey = kind === 'global' ? 'disabledIssueCategories' : 'disabledHelperCategories';
    const disabled = categories[kind].filter(c => !c.enabled).map(c => c.key);
    const next = enabled ? disabled.filter(k => k !== key) : [...disabled, key];
    setBusy(true);
    try {
      const res = await api.patch('/admin/categories', { [listKey]: next });
      setCategories(res.data);
      toast.success(t('admin.done'));
    } catch (err) {
      toast.error(getErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <h1 className="section-title">{t('admin.tabs.settings')}</h1>
      {draft.demoMode && <p className="inline-notice">{t('admin.demoBanner', { limits })}</p>}
      <form className="quiet-panel space-y-4" onSubmit={e => { e.preventDefault(); if (order && changes.length) setConfirm(true); }}>
        <h2 className="text-lg font-bold">{t('admin.targets')}</h2>
        <p className="text-sm text-muted-foreground">{t('admin.targetsHint')}</p>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {config.settings.map(s => (
            <label className={s.type === 'bool' ? 'flex items-center gap-2 text-sm font-semibold' : 'form-label'} key={s.key}>
              {s.type === 'bool' && <input type="checkbox" className="size-4 accent-primary" checked={draft[s.key]} onChange={e => setDraft({ ...draft, [s.key]: e.target.checked })} />}
              {t(`admin.settingKeys.${s.key}`)}
              {s.type !== 'bool' && <input className="field-input mt-1.5 font-normal" type="number" min={s.min} max={s.max} step="1" required
                value={draft[s.key]} onChange={e => setDraft({ ...draft, [s.key]: e.target.value === '' ? '' : Number(e.target.value) })} />}
            </label>
          ))}
        </div>
        {!order && <p className="inline-notice" role="alert">{t('errors.THRESHOLD_ORDER_INVALID')}</p>}
        <Button type="submit" disabled={!order || !changes.length || busy}>{t('admin.saveSettings')}</Button>
      </form>
      <section className="quiet-panel space-y-4">
        <h2 className="text-lg font-bold">{t('admin.categories')}</h2>
        <p className="text-sm text-muted-foreground">{t('admin.categoryHint')}</p>
        {['global', 'local'].map(kind => (
          <fieldset key={kind} disabled={busy}>
            <legend className="form-label">{t(`admin.${kind}Categories`)}</legend>
            <div className="flex flex-wrap gap-2">
              {categories[kind].map(c => (
                <button key={c.key} type="button" className="chip aria-[pressed=false]:line-through disabled:opacity-70"
                  disabled={kind === 'global' && c.key === 'OTHER'} aria-pressed={c.enabled} onClick={() => toggle(kind, c.key, !c.enabled)}>
                  {kind === 'local' ? t(`local.categories.${c.key}`) : t(`issues.categories.${c.key}`)}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
      </section>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <p>{t('ops.social')} · {config.socialPublishMode === 'AUTO' ? t('ops.auto') : t('ops.review')}</p>
        <Link to="/admin/social" className="text-link">{t('admin.manageSocial')}</Link>
        <Link to="/admin/dispatch" className="text-link">{t('admin.manageAuthorities')}</Link>
      </div>
      <Dialog title={t('admin.confirmSettings')} open={confirm} onClose={() => !busy && setConfirm(false)}>
        <ul className="space-y-3 text-sm">
          {changes.map(s => <li key={s.key} className="flex flex-wrap justify-between gap-3">
            <span>{t(`admin.settingKeys.${s.key}`)}</span>
            <span><s className="text-muted-foreground">{fmt(s.value)}</s> → <b>{fmt(draft[s.key])}</b></span>
          </li>)}
        </ul>
        <Button className="mt-5 w-full" disabled={busy} onClick={save}>{t('admin.confirm')}</Button>
      </Dialog>
    </div>
  );
}
