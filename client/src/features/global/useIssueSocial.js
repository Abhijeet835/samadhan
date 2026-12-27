import { useEffect, useState } from 'react';
import api from '@/lib/api';

// Both the public links and the share composer use this single snapshot.
// Most reports have no published posts. An empty result is final.
export function useIssueSocial(issueId) {
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    if (!issueId) return;
    const controller = new AbortController();
    api.get(`/issues/${issueId}/social`, { signal: controller.signal }).then(res => {
      if (!controller.signal.aborted) setSnapshot({ issueId, data: res.data });
    }).catch(() => {
      if (!controller.signal.aborted) setSnapshot({ issueId, data: null });
    });
    return () => controller.abort();
  }, [issueId]);
  return snapshot?.issueId === issueId ? snapshot.data : null;
}
