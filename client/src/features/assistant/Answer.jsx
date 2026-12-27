import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';

import { useAuth } from '@/context/AuthContext';
import { formatPaise } from '@/features/wallet/money';
import CampusLinks from '@/features/local/CampusLinks';

function Action({ children, ...props }) {
  return (
    <Link {...props} className="inline-flex items-center gap-1.5 rounded-lg bg-secondary px-3 py-2 text-sm font-bold text-primary hover:underline">
      {children}<ArrowRight size={15} aria-hidden="true" />
    </Link>
  );
}

export default function Answer({ data, language, onClose }) {
  const { t } = useTranslation(undefined, { lng: language });
  const { user } = useAuth();
  const { kind, context, source, draft, providers, targets, items, issues, total } = data;
  const campus = context.area === 'BIT Mesra';
  const category = context.category ? t('local.categories.' + context.category) : t('local.allCategories');
  const area = campus ? t('campus.serves') : context.area;
  const reports = context.topic === 'MY_REPORTS';
  const tracking = reports ? '/my-activity?tab=reported' : data.provider ? '/local/dashboard' : '/my-activity?tab=bookings';
  const query = new URLSearchParams(data.filters || {});
  if (kind === 'EXPLORE') query.set('resolvedOnly', 'false');
  const reportPath = context.topic === 'GENERAL' ? '/report?scope=GENERAL' : '/report';
  const reportState = draft && { scope: draft.scope, title: draft.title, description: draft.description, category: draft.category, importance: draft.importance };
  const isProvider = user?.role === 'PROVIDER' || user?.hasHelperProfile;
  const links = {
    ASK_AREA: ['/local', 'nav.local'], BOOKING_HELP: ['/local', 'nav.local'],
    CANCEL: ['/my-activity?tab=bookings', 'myActivity.tab.bookings'],
    MY_BOOKINGS: [tracking, 'nav.myActivity'], MY_REPORTS: [tracking, 'nav.myActivity'],
    PROVIDER: isProvider ? ['/local/dashboard', 'local.openDashboard'] : ['/local/register', 'local.registerCta'],
    MATCHES: ['/local?' + query, 'chat.viewServices'], NO_MATCHES: ['/local?' + query, 'chat.viewServices'],
    EXPLORE: ['/issues?' + query, 'chat.viewReports'],
    ESCALATION: ['/my-activity?tab=reported', 'myActivity.tab.reported'],
    SIGN_IN: ['/login', 'nav.login'], SUPPORT: ['/issues', 'nav.feed'], OUTREACH: ['/trending', 'nav.trending'],
    ACCOUNT: user ? ['/profile', 'nav.profile'] : ['/login', 'nav.login'],
  };
  const link = links[kind];
  return (
    <div className="space-y-2.5">
      <div className="space-y-3 rounded-2xl rounded-tl-sm border border-border/80 bg-white p-3.5">
        <p>{t('chat.reply.' + kind, { area, category, total })}</p>
        {providers?.map(p => (
          <Link key={p.id} to={'/local/helpers/' + p.id} onClick={onClose} className="block rounded-xl border p-3 hover:bg-secondary">
            <span className="flex justify-between gap-2 font-semibold"><span className="break-words">{p.name}</span><ArrowRight size={16} className="shrink-0" /></span>
            <span className="block text-xs text-muted-foreground">{t('local.categories.' + p.category)} · {p.city}</span>
            <span className="mt-1 block text-sm font-semibold">{t('bookings.estimatedFee')} · {formatPaise(p.amountPaise, language)}</span>
            {p.slot && <span className="block text-xs text-muted-foreground">{t('chat.slot', { day: p.slot.day, time: p.slot.label })}</span>}
          </Link>
        ))}
        {kind === 'ESCALATION' && data.preview && <p className="text-xs font-medium text-amber-900">{t('chat.preview')}</p>}
        {targets && (
          <div className="space-y-2">
            <p className="rounded-xl bg-secondary p-3 font-semibold text-primary">{t('chat.targets', targets)}</p>
            {data.preview && <p className="text-xs font-medium text-amber-900">{t('chat.preview')}</p>}
          </div>
        )}
        {issues?.map(issue => (
          <Link key={issue.id} to={'/issues/' + issue.id} className="block rounded-xl border p-3 hover:bg-secondary" onClick={onClose}>
            <span className="block font-semibold">{issue.title}</span>
            <span className="text-xs text-muted-foreground">{t('issues.statuses.' + issue.status)}</span>
          </Link>
        ))}
        {items?.map((item, i) => (
          <div key={i} className="border-t pt-2">
            <p className="font-semibold">{reports ? item.title : t('local.categories.' + item.category)}</p>
            <p className="text-xs text-muted-foreground">{t((reports ? 'issues' : 'bookings') + '.statuses.' + item.status)}{item.day && ' · ' + item.day}</p>
          </div>
        ))}
        {draft && (
          <div className="space-y-1.5 rounded-xl bg-[#f6f6ef] p-3">
            <p className="font-bold">{draft.title}</p><p>{draft.description}</p>
            {draft.category && <p className="text-xs font-bold text-primary">{t('issues.categories.' + draft.category)}</p>}
            {!!draft.missing?.length && <p className="text-xs text-muted-foreground">{t('assistant.add')} · {draft.missing.map(key => t('assistant.detail.' + key)).join(', ')}</p>}
          </div>
        )}
        {data.related && <p className="border-t pt-2 text-sm text-muted-foreground">{t('chat.reply.' + data.related)}</p>}
        {link && <Action to={link[0]} onClick={onClose} state={kind === 'SIGN_IN' ? { from: tracking } : undefined}>{t(link[1])}</Action>}
        {['DRAFT', 'REPORT', 'GENERAL'].includes(kind) && (
          <Action to={user ? reportPath : '/login'} state={{ from: reportPath, assistantDraft: reportState }} onClick={onClose}>
            {user ? draft ? t('chat.reviewDraft') : t('issues.feed.reportCta') : t('chat.logInReport')}
          </Action>
        )}
      </div>
      {campus && ['NO_MATCHES', 'CAMPUS'].includes(kind) && <CampusLinks language={language} />}
      <p className="flex items-center gap-1.5 pl-1 text-[11px] font-medium text-muted-foreground">
        {source === 'GEMINI' ? <Sparkles size={13} /> : <CheckCircle2 size={13} />}
        {t(source === 'GEMINI' ? 'chat.gemini' : 'chat.local')}
      </p>
    </div>
  );
}
