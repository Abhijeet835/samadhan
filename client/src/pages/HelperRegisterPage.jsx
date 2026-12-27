import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/context/AuthContext';
import ProviderForm from '@/features/local/ProviderForm';

export default function HelperRegisterPage() {
  const { t } = useTranslation();
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();

  if (user?.hasHelperProfile) return <Navigate to="/local/dashboard" replace />;

  return (
    <div className="mx-auto max-w-3xl px-5 py-9 sm:py-12">
      <h1 className="section-title">{t('local.registerTitle')}</h1>
      {user?.role === 'ADMIN' ? <p className="inline-notice mt-4">{t('local.adminCannotRegister')}</p> : (
        <>
          <p className="mt-3 text-muted-foreground">{t('local.registerSubtitle')}</p>
          <ProviderForm onSaved={async () => {
            await refreshUser().catch(() => {});
            navigate('/local/dashboard', { replace: true });
          }} />
        </>
      )}
    </div>
  );
}
