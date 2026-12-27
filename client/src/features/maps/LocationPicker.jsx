import { useCallback, useEffect, useRef, useState } from 'react';
import { Marker, Circle, useMap, useMapEvents } from 'react-leaflet';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import L from 'leaflet';

import MapShell from './MapShell';
import { useGeolocation } from './useGeolocation';
import { forwardGeocode, reverseGeocode, parseAddressParts } from '@/features/global/geocode';
import { loadLocalLocation } from '@/features/local/constants';

const pinIcon = L.divIcon({
  html: '<div style="width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#0f766e;border:2px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.4);"></div>',
  className: 'samadhan-pin',
  iconSize: [26, 26],
  iconAnchor: [13, 26],
});

// Reverse-geocode cache (4dp) + min 1.1s between Nominatim calls (usage policy).
const geoCache = new Map();
let lastCall = 0;

function FollowPin({ lat, lng, radiusKm }) {
  const map = useMap();
  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const zoom = radiusKm ? Math.round(13 - Math.log2(radiusKm)) : 15;
    map.setView([lat, lng], zoom, { animate: false });
  }, [lat, lng, radiusKm, map]);
  return null;
}

function ClickToPlace({ onPlace }) {
  useMapEvents({ click: (e) => onPlace(e.latlng.lat, e.latlng.lng) });
  return null;
}

export default function LocationPicker({ value, onChange, radiusKm, height = 300 }) {
  const { t, i18n } = useTranslation();
  const { locate, locating } = useGeolocation();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [accuracy, setAccuracy] = useState(null);
  const debounceRef = useRef(null);

  const revision = useRef(0);
  const lat = value?.lat;
  const lng = value?.lng;
  const hasPin = Number.isFinite(lat) && Number.isFinite(lng);
  const savedLocal = loadLocalLocation();
  const center = hasPin ? [lat, lng] : savedLocal ? [savedLocal.lat, savedLocal.lng] : [22.5, 78.9];

  const reverse = useCallback(async (la, ln, token) => {
    const key = `${la.toFixed(4)},${ln.toFixed(4)}`;
    if (geoCache.has(key)) {
      onChange({ ...geoCache.get(key), lat: la, lng: ln });
      return;
    }
    const wait = Math.max(0, 1100 - (Date.now() - lastCall));
    await new Promise((r) => setTimeout(r, wait));
    if (revision.current !== token) return;
    lastCall = Date.now();
    try {
      const result = await reverseGeocode(la, ln, i18n.language);
      const parts = parseAddressParts(result);
      if (revision.current !== token) return;
      geoCache.set(key, parts);
      onChange({ ...parts, lat: la, lng: ln });
    } catch {
      if (revision.current === token) onChange({ lat: la, lng: ln });
    }
  }, [onChange, i18n.language]);

  const place = useCallback((la, ln, gpsAccuracy = null) => {
    const token = ++revision.current;
    setAccuracy(gpsAccuracy);
    onChange({ lat: la, lng: ln });
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => reverse(la, ln, token), 800);
  }, [onChange, reverse]);

  useEffect(() => () => { revision.current++; clearTimeout(debounceRef.current); }, []);

  async function findOnMap() {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const result = await forwardGeocode(query.trim());
      if (result) place(Number(result.lat), Number(result.lon));
      else toast.error(t('report.geocodeFailed'));
    } catch {
      toast.error(t('report.geocodeFailed'));
    } finally {
      setSearching(false);
    }
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-2">
        <button type="button" onClick={async () => { const p = await locate(); if (p) { place(p.lat, p.lng, p.accuracy); } }} disabled={locating}
          className="rounded-lg border border-input bg-white px-3 py-1.5 text-xs font-semibold text-primary">
          {locating ? t('report.locating') : t('report.useMyLocation')}
        </button>
        <div className="flex min-w-0 flex-1 basis-48 gap-1">
          <input aria-label={t('maps.findOnMapPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('maps.findOnMapPlaceholder')}
            className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), findOnMap())} />
          <button type="button" onClick={findOnMap} disabled={searching} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white">
            {t('maps.findOnMap')}
          </button>
        </div>
      </div>

      <MapShell center={center} zoom={hasPin || savedLocal ? 12 : 4} height={height} scrollWheelZoom={false}>
        <FollowPin lat={lat} lng={lng} radiusKm={radiusKm} />
        <ClickToPlace onPlace={place} />
        {hasPin && (
          <Marker
            position={[lat, lng]}
            icon={pinIcon}
            draggable
            eventHandlers={{ dragend: (e) => { const p = e.target.getLatLng(); place(p.lat, p.lng); } }}
          />
        )}
        {hasPin && radiusKm ? <Circle center={[lat, lng]} radius={radiusKm * 1000} pathOptions={{ color: '#0f766e', fillOpacity: 0.08 }} /> : null}
        {hasPin && accuracy ? <Circle center={[lat, lng]} radius={accuracy} pathOptions={{ color: '#2563eb', fillOpacity: 0.1 }} /> : null}
      </MapShell>
      <p className="mt-1 text-xs text-muted-foreground">{t('maps.pickerHint')}</p>
    </div>
  );
}
