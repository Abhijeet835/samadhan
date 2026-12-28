import { useCallback, useEffect, useRef, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Marker, useMap, useMapEvents } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';

import api from '@/lib/api';
import MapShell from './MapShell';
import MapLegend from './MapLegend';
import { bboxFromBounds, defaultCenter, toLatLng } from './geo';
import { issuePin, seekerIcon } from './pins';
import { useGeolocation } from './useGeolocation';
import { CategoryBadge, StatusBadge } from '@/features/global/StatusBadge';
import TierBadge from '@/features/global/TierBadge';
import { loadLocalLocation } from '@/features/local/constants';
import { currentLang } from '@/features/global/localizeIssue';

const INDIA = [22.3, 82.5];
const INDIA_BOUNDS = [[5, 66], [38, 100]];
const VIEW_KEY = 'samadhan_map_viewport';

function MoveWatcher({ onMove }) {
  const map = useMapEvents({ moveend: () => onMove(map) });
  useEffect(() => {
    onMove(map);
  }, [map, onMove]);
  return null;
}

function LocateControl({ onLocate }) {
  const map = useMap();
  const { t } = useTranslation();
  const { locate, locating } = useGeolocation();
  return (
    <div className="absolute right-3 top-3 z-[500] flex gap-2">
      <button type="button" className="rounded-lg bg-white px-3 text-xs font-semibold text-primary shadow ring-1 ring-border" onClick={() => map.setView(INDIA, 4)}>
        {t('maps.india')}
      </button>
    <button
      type="button" aria-label={t('maps.locate')} disabled={locating}
      onClick={async () => {
        const pos = await locate();
        if (pos) {
          map.setView([pos.lat, pos.lng], 14);
          onLocate(pos);
        }
      }}
      className="rounded-lg bg-white p-3 text-xs font-semibold text-slate-700 shadow ring-1 ring-slate-200"
    >
      <LocateFixed size={18} aria-hidden="true" className={locating ? 'animate-pulse' : ''} />
    </button>
    </div>
  );
}

export default function GlobalMap({ category, status, minTier, center }) {
  const { t, i18n } = useTranslation();
  const lang = currentLang(i18n.language);
  const markerTitle = issue => lang === 'hi' && issue.titleHi ? issue.titleHi : issue.title;
  const [items, setItems] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [me, setMe] = useState(null);
  const abortRef = useRef(null);
  const timerRef = useRef(null);

  const fetch_bbox = useCallback(async (map) => {
    const bounds = bboxFromBounds(map.getBounds());
    const bbox = {
      west: Math.max(bounds.west, INDIA_BOUNDS[0][1]), east: Math.min(bounds.east, INDIA_BOUNDS[1][1]),
      south: Math.max(bounds.south, INDIA_BOUNDS[0][0]), north: Math.min(bounds.north, INDIA_BOUNDS[1][0]),
    };
    setSelected(null);
    setError(false);
    setLoading(true);
    abortRef.current?.abort();
    try { sessionStorage.setItem(VIEW_KEY, JSON.stringify({ center: map.getCenter(), zoom: map.getZoom() })); } catch { /* ignore */ }
    clearTimeout(timerRef.current);
    if (bbox.east <= bbox.west || bbox.north <= bbox.south) {
      setItems([]);
      setLoading(false);
      setTruncated(false);
      return;
    }
    timerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await api.get('/issues/map', {
          params: { ...bbox, limit: 200, ...(category ? { category } : {}), ...(status ? { status } : {}), ...(minTier ? { minTier } : {}) },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setItems(res.data.items);
        setTruncated(res.data.truncated);
      } catch {
        if (controller.signal.aborted) return;
        setItems([]);
        setTruncated(false);
        setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 280);
  }, [category, status, minTier, attempt]);

  useEffect(() => () => { abortRef.current?.abort(); clearTimeout(timerRef.current); }, []);

  const [initial] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(VIEW_KEY));
      if (Number.isFinite(saved?.center?.lat) && Number.isFinite(saved.center.lng) && Number.isFinite(saved.zoom)) {
        return { center: [saved.center.lat, saved.center.lng], zoom: Math.max(4, Math.min(19, saved.zoom)) };
      }
    } catch { /* ignore */ }
    const savedLocal = loadLocalLocation();
    if (center || savedLocal) return { center: center ?? defaultCenter({ savedLocal }), zoom: 13 };
    return { center: INDIA, zoom: 4 };
  });

  return (
    <div className="relative">
      <MapShell center={initial.center} zoom={initial.zoom} minZoom={4} height={520}>
        <MoveWatcher onMove={fetch_bbox} />
        <LocateControl onLocate={setMe} />
        {me && <Marker position={[me.lat, me.lng]} icon={seekerIcon(t('maps.locate'))} />}
        <MarkerClusterGroup chunkedLoading>
          {items.map((issue) => (
            <Marker
              key={issue._id}
              position={toLatLng(issue.coordinates)}
              icon={issuePin(issue.category, { tier: issue.explosionTriggered ? Math.max(1, issue.tier || 1) : issue.tier, label: markerTitle(issue) })}
              eventHandlers={{ click: () => setSelected(issue) }}
            />
          ))}
        </MarkerClusterGroup>
      </MapShell>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {error && (
          <div className="inline-notice w-full" role="alert">
            {t('maps.loadError')}
            <button type="button" className="text-link" onClick={() => setAttempt(value => value + 1)}>{t('common.retry')}</button>
          </div>
        )}
        {!loading && !error && !items.length && <p role="status" className="text-sm text-muted-foreground">{t('maps.empty')}</p>}
        <MapLegend kind="issue" />
        {truncated && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">{t('maps.truncated')}</span>}
        {loading && <span className="text-xs text-slate-400">{t('common.loading')}</span>}
      </div>

      {selected && (
        <div className="fixed inset-x-0 bottom-16 z-[60] mx-auto max-w-md rounded-t-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-200 sm:absolute sm:bottom-3 sm:left-3 sm:right-auto sm:w-80 sm:rounded-2xl" role="dialog" aria-label={markerTitle(selected)}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <CategoryBadge category={selected.category} />
              <StatusBadge status={selected.status} />
              <TierBadge explosionTriggered={selected.explosionTriggered} />
            </div>
            <button type="button" onClick={() => setSelected(null)} className="text-slate-400 hover:text-slate-700" aria-label={t('common.close')}>✕</button>
          </div>
          {selected.photo && <img src={selected.photo} alt="" className="mt-2 h-28 w-full rounded-lg object-cover" />}
          <p className="mt-2 font-semibold text-slate-900">{markerTitle(selected)}</p>
          <p className="text-xs text-slate-500">{lang === 'hi' && selected.cityHi ? selected.cityHi : selected.city}</p>
          <p className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
            <span className="ml-1 text-xs font-normal text-slate-500">{t('issues.supporters', { count: selected.supporterCount })}</span>
          </p>
          <Link to={`/issues/${selected._id}`} className="mt-3 block rounded-lg bg-primary px-3 py-2 text-center text-sm font-semibold text-white">
            {t('maps.viewDetails')}
          </Link>
        </div>
      )}
    </div>
  );
}
