import axios from 'axios';

export function normalizeApiBaseUrl(raw) {
  const fallback = 'http://localhost:5000/api';
  const trimmed = String(raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  return /\/api$/i.test(trimmed) ? trimmed : `${trimmed}/api`;
}

const BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_URL);

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 45_000,
  headers: { Accept: 'application/json' },
});

// "Server is waking up…" banner for free-tier cold starts.
let pending = 0;
let wakeTimer = null;
const emit = (name) => { try { window.dispatchEvent(new CustomEvent(name)); } catch { /* SSR */ } };
function trackStart() {
  pending += 1;
  if (pending === 1) {
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(() => { if (pending > 0) emit('samadhan:waking'); }, 4000);
  }
}
function trackEnd() {
  pending = Math.max(0, pending - 1);
  if (pending === 0) {
    clearTimeout(wakeTimer);
    emit('samadhan:settled');
  }
}

let refreshPromise = null;
let refreshingKey = null;

function signOutIfCurrent(key) {
  if (localStorage.getItem('refreshToken') !== key) return;
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
  emit('samadhan:auth-expired');
}

function refreshSession(key) {
  if (refreshPromise && refreshingKey === key) return refreshPromise;
  refreshingKey = key;
  refreshPromise = axios.post(BASE_URL + '/auth/refresh', null, {
    timeout: 15000, headers: { Authorization: 'Bearer ' + key },
  }).then(({ data }) => {
    if (localStorage.getItem('refreshToken') !== key) return null;
    const tokens = data.data;
    if (!tokens?.accessToken || !tokens.refreshToken) return null;
    localStorage.setItem('refreshToken', tokens.refreshToken);
    localStorage.setItem('accessToken', tokens.accessToken);
    return tokens.accessToken;
  }).finally(() => {
    if (refreshingKey === key) refreshPromise = refreshingKey = null;
  });
  return refreshPromise;
}

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('accessToken');
    if (token && !config.headers.Authorization && !/\/auth\/(login|register|password\/)/.test(config.url)) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    trackStart();
    return config;
  },
  (error) => { trackEnd(); return Promise.reject(error); },
);

api.interceptors.response.use(
  (response) => {
    trackEnd();
    return response.data;
  },
  async (error) => {
    trackEnd();
    const original = error.config;
    const status = error.response?.status;
    const current = localStorage.getItem('refreshToken');
    const access = localStorage.getItem('accessToken');
    const auth = original?.headers?.Authorization;
    if (auth && access && auth === 'Bearer ' + access) {
      if (status === 403 && error.response?.data?.error?.code === 'ACCOUNT_DISABLED') signOutIfCurrent(current);
      if (status === 401 && current && !original._retry) {
        original._retry = true;
        try {
          const refreshed = await refreshSession(current);
          if (refreshed) {
            original.headers.Authorization = 'Bearer ' + refreshed;
            return api(original);
          }
        } catch (failure) {
          if ([401, 403, 404].includes(failure.response?.status)) signOutIfCurrent(current);
          return Promise.reject(failure);
        }
      }
    }
    return Promise.reject(error);
  },
);

export default api;
