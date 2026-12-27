import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { INDIA_STATES_AND_UTS } from '@/lib/indiaLocations';
import { categoriesFor, ISSUE_STATUSES } from './constants';

export default function IssueFilters({ filters, set, clear }) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState(filters.q ?? '');
  useEffect(() => { setQuery(filters.q ?? ''); }, [filters.q]);
  useEffect(() => {
    if (query === (filters.q ?? '')) return;
    const timer = setTimeout(() => set({ q: query }, true), 320);
    return () => clearTimeout(timer);
  }, [query, filters.q, set]);

  const status = filters.resolvedOnly === 'true' ? 'solved' : filters.resolvedOnly === 'false' ? 'open' : filters.status ?? '';
  return (
    <div className="mb-6 space-y-3 rounded-2xl border bg-white p-4">
      <div className="flex flex-wrap gap-2">
        {['', 'LOCAL', 'GENERAL'].map(scope => <button type="button" key={scope} className="chip" aria-pressed={(filters.scope || '') === scope}
          onClick={() => set({ scope, category: '', state: '', city: '' })}>
          {scope === 'GENERAL' ? t('general.label') : scope === 'LOCAL' ? t('general.local') : t('general.all')}
        </button>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={filters.scope === 'GENERAL' ? 'relative block sm:col-span-3' : 'relative block sm:col-span-2'}>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={100}
            placeholder={t('issues.feed.searchPlaceholder')} aria-label={t('issues.feed.searchPlaceholder')} className="field-input pl-10" />
        </label>
        {filters.scope !== 'GENERAL' && <select value={filters.state ?? ''} onChange={(e) => set({ state: e.target.value, city: '' })}
          aria-label={t('issues.feed.stateAll')} className="field-input">
          <option value="">{t('issues.feed.stateAll')}</option>
          {INDIA_STATES_AND_UTS.map((s) => <option key={s.code} value={s.nameEn}>
            {i18n.language === 'hi' ? s.nameHi : s.nameEn}
          </option>)}
        </select>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <select value={filters.category ?? ''} onChange={(e) => set({ category: e.target.value })}
          aria-label={t('issues.feed.categoryAll')} className="field-input">
          <option value="">{t('issues.feed.categoryAll')}</option>
          {categoriesFor(filters.scope).map((key) => <option key={key} value={key}>{t(`issues.categories.${key}`)}</option>)}
        </select>
        <select value={status} onChange={(e) => {
          const value = e.target.value;
          set({ status: ['solved', 'open'].includes(value) ? '' : value,
            resolvedOnly: value === 'solved' ? 'true' : value === 'open' ? 'false' : '' });
        }} aria-label={t('issues.feed.statusAll')} className="field-input">
          <option value="">{t('issues.feed.statusAll')}</option>
          <option value="open">{t('home.open')}</option>
          <option value="solved">{t('home.solved')}</option>
          {ISSUE_STATUSES.filter((s) => s !== 'REJECTED').map((key) => (
            <option key={key} value={key}>{t(`issues.statuses.${key}`)}</option>
          ))}
        </select>
        <select value={filters.sort ?? 'latest'} onChange={(e) => set({ sort: e.target.value })}
          aria-label={t('issues.feed.sortLabel')} className="field-input">
          <option value="latest">{t('issues.feed.sortLatest')}</option>
          <option value="supporters">{t('issues.feed.sortSupporters')}</option>
        </select>
      </div>
      {Object.keys(filters).some((k) => !['sort', 'page'].includes(k)) && (
        <div className="flex flex-wrap items-center gap-3">
          {filters.city && <button type="button" className="chip" onClick={() => set({ city: '' })}>{filters.city}<X size={14} /></button>}
          <button type="button" className="text-link" onClick={() => { setQuery(''); clear(); }}><X />{t('home.clear')}</button>
        </div>
      )}
    </div>
  );
}
