import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

// Mirrors the backend lifecycle table (server/src/modules/issues/issue.service.js).
const ALLOWED = {
  ACTIVE: ['ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  ACKNOWLEDGED: ['IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  IN_PROGRESS: ['RESOLVED', 'REJECTED'],
  RESOLVED: ['CLOSED', 'ACTIVE'],
  CLOSED: [],
  REJECTED: [],
};

export function nextStatusesFor(issue, viewer) {
  const allowed = ALLOWED[issue.status] ?? [];
  return allowed.filter((status) => {
    if (status === 'ACTIVE') return viewer.isReporter && viewer.canReopen;
    if (status === 'RESOLVED') return viewer.isAdmin || viewer.isReporter;
    return viewer.isAdmin;
  });
}

export default function TransitionPanel({ issue, viewer, onTransition }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);

  const options = nextStatusesFor(issue, viewer);
  if (options.length === 0) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!status) {
      setError(t('issues.transitions.selectRequired'));
      return;
    }
    if (status === 'REJECTED' && note.trim().length < 10) {
      setError(t('admin.rejectReason'));
      return;
    }
    setPending(true);
    setError(null);
    const result = await onTransition(status, note);
    setPending(false);
    if (!result.success) {
      setError(result.error);
    } else {
      setStatus('');
      setNote('');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{viewer.isAdmin ? t('issues.transitions.adminTitle') : t('issues.transitions.reporterTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="transition-status" className="mb-1 block text-sm font-medium text-slate-700">
              {t('issues.transitions.selectStatus')}
            </label>
            <select
              id="transition-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="field-input"
            >
              <option value="">{t('issues.transitions.selectPlaceholder')}</option>
              {options.map((s) => (
                <option key={s} value={s}>{t(`issues.statuses.${s}`)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="transition-note" className="mb-1 block text-sm font-medium text-slate-700">
              {status === 'REJECTED' ? t('admin.rejectReason') : t('issues.transitions.noteLabel')}
            </label>
            <textarea
              id="transition-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              required={status === 'REJECTED'}
              minLength={status === 'REJECTED' ? 10 : 0}
              maxLength={500}
              rows={2}
              placeholder={t('issues.transitions.notePlaceholder')}
              className="field-input"
            />
          </div>
          {status === 'REJECTED' && <p className="inline-notice">{t('admin.rejectSummary')}</p>}
          {['ACKNOWLEDGED', 'IN_PROGRESS'].includes(status) && <p className="inline-notice">{t('ops.approvalHint')}</p>}
          {error && (
            <p role="alert" className="text-sm font-medium text-red-600">{error}</p>
          )}
          <Button type="submit" variant={status === 'REJECTED' ? 'destructive' : 'default'} disabled={pending || !status}>
            {pending ? t('common.loading') : t('issues.transitions.submit')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
