import { useEffect, useState } from 'react';
import api from '@/lib/api';

export function useEmailOptions() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/auth/email/options', { signal: controller.signal })
      .then(({ data }) => setAvailable(data.available))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return available;
}
