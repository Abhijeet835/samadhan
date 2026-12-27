import { ArrowUpRight, Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const links = [
  ['estate', 'https://bitmesra.ac.in/Visit-Other-Department/1/557'],
  ['directions', 'https://bitmesra.ac.in/content/1/220'],
  ['directory', 'https://bitmesra.ac.in/show/contacts/1'],
];

export default function CampusLinks({ language }) {
  const { t } = useTranslation(undefined, { lng: language });
  return (
    <section className="w-full max-w-xl rounded-2xl border bg-white p-4 text-left text-sm">
      <h3 className="flex items-center gap-2 font-bold text-foreground"><Landmark size={17} />{t('campus.resources')}</h3>
      <p className="mt-1 leading-relaxed text-muted-foreground">{t('campus.external')}</p>
      <div className="mt-3 divide-y">
        {links.map(([key, url]) => (
          <a key={key} href={url} rel="noopener noreferrer" target="_blank"
            className="flex items-center justify-between gap-2 py-2.5 font-semibold text-primary hover:underline">
            {t('campus.' + key)}<ArrowUpRight size={16} aria-hidden="true" />
          </a>
        ))}
      </div>
    </section>
  );
}
