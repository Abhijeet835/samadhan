import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CloudOff, MapPin, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import IssueCard from './IssueCard';

export default function IssueResults({ feed, clear, size = 3 }) {
  const { t } = useTranslation();
  const { issues, loading, error, reload } = feed;
  if (loading) return (
    <div role="status" aria-label={t('common.loading')} className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: size }, (_, i) => <div key={i} className="h-56 animate-pulse rounded-2xl bg-muted" />)}
    </div>
  );
  if (error || !issues.length) return (
    <div className="quiet-panel flex flex-col items-center justify-center gap-3 py-10 text-center sm:py-12" role="status">
      {error ? <CloudOff className="text-muted-foreground" /> : <MapPin className="text-primary" />}
      <p className="font-semibold">{t(error ? 'issues.errors.loadFailed' : 'issues.feed.empty')}</p>
      {error ? <Button variant="outline" onClick={reload}>{t('common.retry')}</Button> : clear ? (
        <Button variant="outline" onClick={clear}>{t('home.clear')}</Button>
      ) : (
        <Button asChild><Link to="/report"><Plus />{t('issues.feed.reportCta')}</Link></Button>
      )}
    </div>
  );
  return (
    <div className={`grid grid-cols-1 gap-4 lg:gap-5 ${issues.length > 1 ? 'md:grid-cols-2' : ''} ${issues.length > 2 ? 'lg:grid-cols-3' : ''}`}>
      {issues.map((issue) => <IssueCard key={issue._id} issue={issue} featured={issues.length === 1} />)}
    </div>
  );
}
