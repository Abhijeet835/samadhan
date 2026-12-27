import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Sparkles, Undo2 } from 'lucide-react';
import api from '@/lib/api';
import { currentLang } from './localizeIssue';
import { Button } from '@/components/ui/button';

const pick = ({ title, description, category, importance }) => ({ title, description, category, importance });

export default function ReportAssistant({ form, available, update }) {
  const { t, i18n } = useTranslation();
  const [proposal, setProposal] = useState();
  const [undo, setUndo] = useState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const language = currentLang(i18n.language);
  const value = JSON.stringify(pick(form));
  const suggestion = proposal?.input === value && language === proposal.language && proposal.data;

  async function suggest() {
    setBusy(true);
    setError('');
    setProposal(null);
    try {
      const { data } = await api.post('/issues/assist', { scope: form.scope, title: form.title, description: form.description, language });
      setProposal({ input: value, language, data });
    } catch (err) {
      const code = err.response?.data?.error?.code;
      setError(code && i18n.exists('errors.' + code) ? 'errors.' + code : 'assistant.failed');
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    const patch = pick(suggestion);
    setUndo({ before: pick(form), after: JSON.stringify(patch) });
    setProposal(null);
    update(patch);
  }

  return (
    <section className="rounded-2xl border border-primary/10 bg-secondary/60 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-bold text-primary"><Sparkles size={17} />{t('assistant.title')}</p>
        <Button type="button" size="sm" variant="outline" onClick={suggest} disabled={busy || form.description.trim().length < 20}>
          {busy && <Loader2 className="animate-spin" />}{available ? t('assistant.suggest') : t('assistant.local')}
        </Button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{available ? t('assistant.notice') : t('assistant.offline')}</p>
      {error && <p className="mt-3 text-red-800" role="alert">{t(error)}</p>}
      {undo?.after === value && <button className="text-link mt-3" type="button" onClick={() => { update(undo.before); setUndo(null); }}><Undo2 />{t('assistant.undo')}</button>}
      <div aria-live="polite">
        {suggestion && (
          <div className="mt-4 space-y-3 border-t border-primary/20 pt-3">
            <p className="kicker">{suggestion.source === 'GEMINI' ? t('assistant.generated') : t('assistant.rules')}</p>
            <p className="text-base font-semibold">{suggestion.title}</p>
            <p className="whitespace-pre-line leading-relaxed">{suggestion.description}</p>
            <p className="font-semibold text-primary">{suggestion.category && t('issues.categories.' + suggestion.category)} · {t((form.scope === 'GENERAL' ? 'general.impact.' : 'report.scope.') + suggestion.importance)}</p>
            {suggestion.missing.length > 0 && (
              <div>
                <p className="font-medium">{t('assistant.add')}</p>
                <ul className="ml-5 mt-1 list-disc text-muted-foreground">
                  {suggestion.missing.map(detail => <li key={detail}>{t('assistant.detail.' + detail)}</li>)}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={apply}>{t('assistant.use')}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setProposal(null)}>{t('common.cancel')}</Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
