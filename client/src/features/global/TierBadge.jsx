import { useTranslation } from 'react-i18next';
import { CheckCircle2 } from 'lucide-react';

export default function TierBadge({ explosionTriggered }) {
  const { t } = useTranslation();
  if (!explosionTriggered) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold text-primary">
      <CheckCircle2 size={14} aria-hidden="true" />{t('ops.target')}
    </span>
  );
}
