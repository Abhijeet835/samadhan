import { Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export default function LanguageToggle({ className }) {
  const { i18n, t } = useTranslation();
  const hindi = i18n.language.startsWith('hi');
  return (
    <button type="button" onClick={() => i18n.changeLanguage(hindi ? 'en' : 'hi')}
      aria-label={t('nav.switchLanguage')}
      className={cn('inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold hover:bg-muted sm:px-3', className)}>
      <Languages className="h-[18px] w-[18px]" aria-hidden="true" />
      <span lang={hindi ? 'en' : 'hi'}>{t(hindi ? 'nav.english' : 'nav.hindi')}</span>
    </button>
  );
}
