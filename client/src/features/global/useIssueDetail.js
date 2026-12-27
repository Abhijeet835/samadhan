import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/context/AuthContext';
import api from '@/lib/api';

const POLL_MS = 60_000;

export function useIssueDetail(issueId) {
  const { user, loading: authLoading } = useAuth();
  const request = useRef(null);
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (authLoading || (silent && request.current)) return;
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const response = await api.get(`/issues/${issueId}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setData(response.data);
        if (!silent) setError(null);
      } catch (err) {
        if (controller.signal.aborted || (silent && err.response?.status !== 404)) return;
        const code = err.response?.data?.error?.code;
        setError(code === 'ISSUE_NOT_FOUND' ? t('issues.errors.notFound') : t('issues.errors.loadFailed'));
      } finally {
        if (request.current === controller) {
          request.current = null;
          if (!silent) setLoading(false);
        }
      }
    },
    [issueId, t, user?._id, authLoading],
  );

  useEffect(() => {
    load();
    return () => { request.current?.abort(); request.current = null; };
  }, [load]);

  // Live updates: poll once a minute, pause while the tab is hidden, refresh
  // immediately when it becomes visible again. No websockets in this stack.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load({ silent: true });
    }, POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') load({ silent: true });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [load]);

  async function transition(status, note) {
    try {
      await api.post(`/issues/${issueId}/transition`, { status, note });
      await load();
      return { success: true };
    } catch (err) {
      const code = err.response?.data?.error?.code;
      const key =
        code === 'FORBIDDEN' ? 'issues.errors.forbidden'
        : code === 'INVALID_TRANSITION' ? 'issues.errors.invalidTransition'
        : code === 'REOPEN_WINDOW_EXPIRED' ? 'issues.errors.reopenExpired'
        : 'issues.errors.transitionFailed';
      return { success: false, error: t(key) };
    }
  }

  function applySupport(result) {
    request.current?.abort();
    request.current = null;
    setData(prev => prev && ({
      ...prev,
      issue: { ...prev.issue, ...result.issue },
      viewer: { ...prev.viewer, hasSupported: true, canSupport: false },
    }));
    load({ silent: true });
  }

  return { data, loading, error, transition, reload: load, applySupport };
}
