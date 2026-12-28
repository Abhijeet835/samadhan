import { useEffect, useState } from 'react';
import api from '@/lib/api';

export function useIssuesFeed(filters = {}) {
  const [state, setState] = useState({ issues: [], pagination: null, loading: true, error: false });
  const [attempt, setAttempt] = useState(0);
  // The API treats lang as a content filter. Cards localize the same results in place.
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value != null && String(value).trim()) params.set(name, String(value).trim());
  }
  const query = params.toString();

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true, error: false }));
    api.get(query ? `/issues?${query}` : '/issues', { signal: controller.signal })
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
