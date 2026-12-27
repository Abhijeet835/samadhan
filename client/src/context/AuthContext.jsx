import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

const AuthContext = createContext(null);

function normalizeUserRole(user) {
  if (!user) return user;
  if (user.role === 'CITIZEN') return { ...user, role: 'CONSUMER' };
  if (user.role === 'HELPER') return { ...user, role: 'PROVIDER' };
  return user;
}

export function AuthProvider({ children }) {
  const { t } = useTranslation();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const revision = useRef(0);

  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const onExpired = () => {
      revision.current++;
      setUser(null);
      setLoading(false);
    };
    const sync = () => {
      if (localStorage.getItem('accessToken')) loadUser();
      else onExpired();
    };
    const onStorage = event => {
      if (!event.key || event.key === 'accessToken') sync();
    };
    sync();
    window.addEventListener('storage', onStorage);
    window.addEventListener('samadhan:auth-expired', onExpired);
    return () => {
      revision.current++;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('samadhan:auth-expired', onExpired);
    };
  }, []);

  async function loadUser() {
    const current = ++revision.current;
    try {
      const response = await api.get('/auth/me');
      if (current === revision.current) setUser(normalizeUserRole(response.data.user));
    } catch (err) {
      if (current === revision.current && [401, 403].includes(err.response?.status)) {
        clearTokens();
        setUser(null);
        setLoading(false);
      }
    } finally {
      if (current === revision.current) setLoading(false);
    }
  }

  function setTokens(access, refresh) {
    revision.current++;
    localStorage.setItem('refreshToken', refresh);
    localStorage.setItem('accessToken', access);
    setLoading(false);
  }

  function clearTokens() {
    revision.current++;
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
  }

  function redirectAfterAuth(authUser) {
    if (/^\/(?![\\/])/.test(location.state?.from ?? '')) {
      const assistantDraft = ['/report', '/report?scope=GENERAL'].includes(location.state.from) && location.state.assistantDraft;
      navigate(location.state.from, { replace: true, state: assistantDraft ? { assistantDraft } : undefined });
      return;
    }
    if (authUser.role === 'ADMIN') {
      navigate('/admin', { replace: true });
    } else if (authUser.role === 'PROVIDER') {
      navigate('/local/dashboard', { replace: true });
    } else {
      navigate(authUser.isPractice ? '/local?q=Mesra' : '/issues', { replace: true });
    }
  }

  async function register(userData) {
    try {
      const response = await api.post('/auth/register', userData);
      const { user: rawUser, accessToken: aToken, refreshToken: rToken } = response.data;
      const newUser = normalizeUserRole(rawUser);

      setUser(newUser);
      setTokens(aToken, rToken);

      toast.success(t('auth.toast.registerSuccess'));
      if (newUser.role === 'PROVIDER') {
        navigate('/local/register', { replace: true });
      } else {
        redirectAfterAuth(newUser);
      }
      return { success: true };
    } catch (error) {
      const message = getErrorMessage(error, t);
      return { success: false, error: message };
    }
  }

  async function login(credentials) {
    try {
      const response = await api.post('/auth/login', credentials);
      const { user: rawUser, accessToken: aToken, refreshToken: rToken } = response.data;
      const loggedInUser = normalizeUserRole(rawUser);

      setUser(loggedInUser);
      setTokens(aToken, rToken);

      toast.success(t('auth.toast.loginSuccess', { name: loggedInUser.name }));
      redirectAfterAuth(loggedInUser);
      return { success: true };
    } catch (error) {
      const message = getErrorMessage(error, t);
      return { success: false, error: message };
    }
  }

  function logout() {
    setUser(null);
    clearTokens();
    toast.success(t('auth.toast.logoutSuccess'));
    navigate('/');
  }

  async function updateProfile(updates) {
    try {
      const response = await api.patch('/auth/profile', updates);
      const updated = normalizeUserRole(response.data.user);
      setUser(updated);
      toast.success(t('auth.toast.profileUpdated'));
      return { success: true, user: updated };
    } catch (error) {
      const message = getErrorMessage(error, t);
      return { success: false, error: message };
    }
  }

  async function switchMode(mode) {
    try {
      const response = await api.post('/auth/switch-mode', { mode });
      setUser(normalizeUserRole(response.data.user));
      toast.success(mode === 'GLOBAL' ? t('auth.toast.modeGlobal') : t('auth.toast.modeLocal'));
      return { success: true };
    } catch (error) {
      const message = getErrorMessage(error, t);
      return { success: false, error: message };
    }
  }

  async function changePassword(currentPassword, newPassword) {
    try {
      const { data } = await api.post('/auth/change-password', { currentPassword, newPassword });
      setTokens(data.accessToken, data.refreshToken);
      toast.success(t('auth.toast.passwordChanged'));
      return { success: true };
    } catch (error) {
      const message = getErrorMessage(error, t);
      return { success: false, error: message };
    }
  }

  const value = {
    user,
    loading,
    isAuthenticated: !!user,
    register,
    login,
    logout,
    updateProfile,
    switchMode,
    changePassword,
    refreshUser: loadUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
