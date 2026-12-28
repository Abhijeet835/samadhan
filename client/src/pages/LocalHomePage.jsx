import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowUpRight, ChevronLeft, ChevronRight, Crosshair, LayoutGrid, Loader2,
  Map as MapIcon, MapPin, Search, SearchX, Store, X,
} from 'lucide-react';

import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import CampusLinks from '@/features/local/CampusLinks';
import HelperCard from '@/features/local/HelperCard';
import { useGeolocation } from '@/features/maps/useGeolocation';
import {
  CATEGORY_ICONS, LOCAL_CATEGORIES, SEARCH_RADII, clearLocalLocation,
  loadLocalLocation, normalizeLocalCat, saveLocalLocation,
} from '@/features/local/constants';
import { getStateLabel, INDIA_STATES_AND_UTS, normalizeIndianState } from '@/lib/indiaLocations';

const HelperMap = lazy(() => import('@/features/maps/HelperMap'));
const orderOptions = { rating: 'local.sort.rating', price_asc: 'local.sort.priceAsc', bookings: 'local.sort.bookings' };

export default function LocalHomePage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { locate, locating } = useGeolocation();
  const [params, setParams] = useSearchParams();
  const [location, setLocation] = useState(loadLocalLocation);
  const [categories, setCategories] = useState(LOCAL_CATEGORIES);
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);

  const map = params.get('view') === 'map';
  const choice = normalizeLocalCat(params.get('category') || '');
  const category = categories.includes(choice) ? choice : '';
  const state = normalizeIndianState(params.get('state')).slice(0, 100);
  const query = (params.get('q') || params.get('city') || '').slice(0, 100);
  const radiusKm = SEARCH_RADII.includes(Number(params.get('km'))) ? Number(params.get('km')) : 10;
  const order = params.get('sort');
  const sort = Object.hasOwn(orderOptions, order) ? order : location ? 'nearest' : 'rating';
  const page = Math.max(1, Math.min(10000, parseInt(params.get('page'), 10) || 1));
  const hasFilters = !!(query || location || state || category);
  const provider = user?.hasHelperProfile || user?.role === 'PROVIDER';

  function change(patch, replace = true) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('page');
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, String(value));
        else next.delete(key);
      }
      return next;
    }, { replace });
  }

  function setNearby(coords) {
    if (coords) saveLocalLocation(coords);
    else clearLocalLocation();
    setLocation(coords);
    change({ state: '', sort: '', km: '' });
  }

  function clear() {
    clearLocalLocation();
    setLocation(null);
    setParams(map ? { view: 'map' } : {}, { replace: true });
  }

  useEffect(() => {
    const ctl = new AbortController();
    api.get('/helpers/meta', { signal: ctl.signal }).then(({ data }) => {
      if (Array.isArray(data.categories)) setCategories(data.categories);
    }).catch(() => {});
    return () => ctl.abort();
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    setResult(null);
    setFailed(false);
    const delay = setTimeout(() => {
      const filters = {
        page, limit: map ? 48 : 12, sort,
        category: category || undefined, state: state || undefined, q: query.trim() || undefined,
        ...(location ? { lat: location.lat, lng: location.lng, radiusKm } : {}),
      };
      api.get('/helpers/search', { params: filters, signal: ctl.signal })
        .then(({ data }) => { if (!ctl.signal.aborted) setResult(data); })
        .catch(() => { if (!ctl.signal.aborted) setFailed(true); });
    }, query ? 250 : 0);
    return () => { clearTimeout(delay); ctl.abort(); };
  }, [page, map, sort, category, state, query, location, radiusKm, retry, user?._id]);

  const pages = result?.pagination.totalPages || 1;
  const count = result?.pagination.total ?? 0;
  function goToPage(next) {
    change({ page: next === 1 ? '' : next }, false);
    document.getElementById('directory-results')?.scrollIntoView({ block: 'start' });
  }

  return (
    <>
      <header className="border-b bg-gradient-to-br from-[#fff3de] via-[#fff9ef] to-[#e3f6ef]">
        <div className="wrap py-6 sm:py-8">
          <div className="flex flex-wrap items-center gap-4">
            <img src="/toolbox.webp" width="114" height="114" alt="" className="hidden w-28 lg:block" />
            <div className="flex-1 basis-[19rem]">
              <p className="kicker"><Store size={16} />{t('local.eyebrow')}</p>
              <h1 className="section-title mt-2.5">{t('local.title')}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">{t('local.subtitle')}</p>
            </div>
            {user?.role !== 'ADMIN' && (
              <Button variant="outline" asChild>
                <Link to={provider ? '/local/dashboard' : '/local/register'}>
                  {provider ? t('local.openDashboard') : t('local.registerCta')}<ArrowUpRight />
                </Link>
              </Button>
            )}
          </div>
          <div className="mt-4 grid gap-2 sm:mt-6 sm:grid-cols-2 lg:grid-cols-[1fr_minmax(220px,0.47fr)_auto]">
            <label className="relative sm:col-span-2 lg:col-auto">
              <span className="sr-only">{t('local.searchPlaceholder')}</span>
              <Search size={19} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input value={query} type="search" maxLength={100} className="field-input h-12 pl-11 sm:text-base"
                placeholder={t('local.searchPlaceholder')} onChange={e => change({ q: e.target.value, city: '' })} />
            </label>
            <label className="relative min-w-0">
              <MapPin size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
              {location ? (
                <select className="field-input h-12 pl-11" aria-label={t('local.radiusLabel')} value={radiusKm} onChange={e => change({ km: e.target.value })}>
                  {SEARCH_RADII.map(km => <option key={km} value={km}>{t('local.within', { km })}</option>)}
                </select>
              ) : (
                <select className="field-input h-12 pl-11" aria-label={t('local.region')} value={state} onChange={e => change({ state: e.target.value })}>
                  <option value="">{t('local.allRegions')}</option>
                  {INDIA_STATES_AND_UTS.map(s => <option key={s.code} value={s.nameEn}>{getStateLabel(s.nameEn, i18n.language)}</option>)}
                </select>
              )}
            </label>
            <Button className="h-12 rounded-xl" disabled={locating} onClick={async () => {
              if (location) return setNearby(null);
              const coords = await locate();
              if (coords) setNearby({ lat: +coords.lat.toFixed(3), lng: +coords.lng.toFixed(3) });
            }}>
              {locating ? <Loader2 className="animate-spin" /> : location ? <X /> : <Crosshair />}
              {location ? t('local.stopNearby') : t('local.nearby')}
            </Button>
          </div>
        </div>
      </header>
      <section className="wrap pb-16 pt-3 sm:pt-6">
        <div role="group" aria-label={t('local.categoriesTitle')} className="flex gap-2 overflow-x-auto px-1 py-1.5 sm:flex-wrap">
          <button type="button" className="chip" aria-pressed={!category} onClick={() => change({ category: '' })}>
            {t('local.allCategories')}
          </button>
          {categories.map(key => {
            const Icon = CATEGORY_ICONS[key] || Store;
            return (
              <button type="button" key={key} className="chip" aria-pressed={category === key}
                onClick={() => change({ category: category === key ? '' : key })}>
                <Icon size={16} />{t(`local.categories.${key}`)}
              </button>
            );
          })}
        </div>
        <div id="directory-results" className="mb-4 mt-4 flex sm:mt-7 flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 aria-live="polite" className="text-xl font-bold tracking-tight">
              {result ? t('local.total', { count }) : t('local.directory')}
            </h2>
            {hasFilters && <button type="button" onClick={clear} className="text-link">{t('local.reset')}</button>}
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2.5">
            <select className="field-input w-auto py-2 text-sm" aria-label={t('local.order')} value={sort} onChange={e => change({ sort: e.target.value })}>
              {location && <option value="nearest">{t('local.sort.nearest')}</option>}
              <option value="rating">{t('local.sort.rating')}</option>
              <option value="price_asc">{t('local.sort.priceAsc')}</option>
              <option value="bookings">{t('local.sort.bookings')}</option>
            </select>
            <div className="tab-bar">
              <button type="button" aria-pressed={!map} className={`tab-pill ${!map ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => change({ view: '' })}>
                <LayoutGrid size={15} />{t('local.list')}
              </button>
              <button type="button" aria-pressed={map} className={`tab-pill ${map ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => change({ view: 'map' })}>
                <MapIcon size={15} />{t('local.map')}
              </button>
            </div>
          </div>
        </div>
        {failed ? (
          <div className="quiet-panel text-center" role="alert">
            <p className="mb-3">{t('local.loadFailed')}</p>
            <Button onClick={() => setRetry(n => n + 1)}>{t('common.retry')}</Button>
          </div>
        ) : !result ? (
          <div role="status" className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <span className="sr-only">{t('common.loading')}</span>
            {[1, 2, 3, 4, 5, 6].map(key => <div key={key} className="h-56 animate-pulse rounded-2xl bg-muted" />)}
          </div>
        ) : !result.items.length ? (
          <div className="quiet-panel flex flex-col items-center gap-4 text-center sm:py-12">
            <SearchX className="text-muted-foreground" size={30} />
            {result.campus === 'BIT_MESRA' ? (
              <>
                <div className="max-w-md space-y-2">
                  <h3 className="text-xl font-bold text-foreground">{t('campus.empty')}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{t('campus.criteria')}</p>
                </div>
                <CampusLinks />
              </>
            ) : (
              <>
                <p>{t(location ? 'local.noneWithin' : 'local.emptySearch', { km: radiusKm })}</p>
                {!hasFilters && page === 1 && <p className="max-w-lg text-sm text-muted-foreground">{t('local.realOnly')}</p>}
              </>
            )}
            {location && radiusKm < 25 && <Button onClick={() => change({ km: '25' })}>{t('local.expand')}</Button>}
            {(hasFilters || page > 1) && <button type="button" className="text-link" onClick={clear}>{t('local.browseAllCta')}</button>}
          </div>
        ) : map ? (
          <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
            <HelperMap items={result.items} location={location} radiusKm={radiusKm} />
          </Suspense>
        ) : (
          <div className={`grid grid-cols-1 gap-4 md:grid-cols-2 ${result.items.length > 2 ? 'lg:grid-cols-3' : ''}`}>
            {result.items.length === 1 && (
              <aside className="order-last rounded-2xl border border-teal-100 bg-[#ecf8f3] p-6">
                <h3 className="text-xl font-bold tracking-tight">{t('home.bookingTips')}</h3>
                <ul className="mt-4 space-y-3 text-sm leading-relaxed">
                  {['coverage', 'visit', 'cost'].map((key, i) => (
                    <li key={key} className="flex gap-3">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-primary">{i + 1}</span>
                      {t(`home.${key}`)}
                    </li>
                  ))}
                </ul>
              </aside>
            )}
            {result.items.map(helper => <HelperCard key={helper._id} helper={helper} category={category} />)}
          </div>
        )}
        {pages > 1 && (
          <nav aria-label={t('local.directory')} className="mt-7 flex items-center justify-center gap-4">
            <Button variant="outline" disabled={page <= 1} onClick={() => goToPage(page - 1)} size="icon" aria-label={t('local.prev')}><ChevronLeft /></Button>
            <span className="text-sm">{t('local.page', { page, pages })}</span>
            <Button variant="outline" disabled={page >= pages} onClick={() => goToPage(page + 1)} size="icon" aria-label={t('local.next')}><ChevronRight /></Button>
          </nav>
        )}
      </section>
    </>
  );
}
