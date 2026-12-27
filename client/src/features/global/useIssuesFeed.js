import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '@/lib/api';
import { currentLang } from './localizeIssue';

export function useIssuesFeed(filters = {}) {
  const { i18n } = useTranslation();
  const [state, setState] = useState({ issues: [], pagination: null, loading: true, error: false });
  const [attempt, setAttempt] = useState(0);
  // General complaints may affect members across language and state boundaries.
  const params = new URLSearchParams(filters.scope === 'GENERAL' ? {} : { lang: currentLang(i18n.language) });
  for (const [name, value] of Object.entries(filters)) {
    if (value != null && String(value).trim()) params.set(name, String(value).trim());
  }
  const query = params.toString();

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true, error: false }));
    api.get(`/issues?${query}`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setState({ ...data, error: false, loading: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ issues: [], pagination: null, error: true, loading: false });
      });
    return () => controller.abort();
  }, [query, attempt]);

  return { ...state, reload: () => setAttempt((n) => n + 1) };
}
