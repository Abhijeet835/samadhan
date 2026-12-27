import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';

import { MessageCircle, Sparkles } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import BottomNav from '@/components/layout/BottomNav';
import Footer from '@/components/layout/Footer';
import Navbar from '@/components/layout/Navbar';
import SystemBanners from '@/components/SystemBanners';

const Assistant = lazy(() => import('@/features/assistant/Assistant'));

export default function SiteLayout() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [assistant, setAssistant] = useState(null);

  return (
    <div id="top" className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[1100] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        {t('common.skipToContent')}
      </a>

      <Navbar />
      <SystemBanners />
      {user?.isPractice && <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-sm text-amber-950">
        <strong>{t('practice.title')}</strong> · {t('practice.notice')}
      </div>}

      <main id="main-content" className="flex-1">
        <Suspense fallback={<div className="wrap py-12 text-sm text-muted-foreground" role="status">{t('common.loading')}</div>}>
          <Outlet />
        </Suspense>
      </main>

      <Footer />
      <BottomNav />
      <button type="button" aria-haspopup="dialog" aria-label={t('chat.title')} onClick={() => setAssistant(true)}
        className="fixed bottom-[calc(5.1rem+env(safe-area-inset-bottom))] right-3 z-[990] flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full border border-white/40 bg-primary px-3 text-sm font-bold text-white shadow-[0_6px_25px_#0e423739] transition-colors hover:bg-[#103d34] sm:right-6 sm:px-5 lg:bottom-6">
        <span className="relative"><MessageCircle size={21} /><Sparkles size={13} className="absolute -right-1 -top-1 rounded bg-primary text-[#ffd889]" /></span>
        <span className="hidden sm:inline">{t('chat.title')}</span>
      </button>
      {assistant !== null && <Suspense fallback={null}>
        <Assistant key={user?._id || 'guest'} open={assistant} onClose={() => setAssistant(false)} />
      </Suspense>}
    </div>
  );
}
