import { Toaster } from 'react-hot-toast';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import SiteLayout from '@/components/layout/SiteLayout';
import LandingPage from '@/pages/LandingPage';
import LocalLayout from '@/features/local/LocalLayout';
import ProtectedRoute from '@/components/ProtectedRoute';
import ErrorBoundary from '@/components/ErrorBoundary';
import RouteFocus from '@/components/RouteFocus';
import { AuthProvider } from '@/context/AuthContext';
import { NotificationsProvider } from '@/features/notifications/useNotifications';

const LoginPage = lazy(() => import('@/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/pages/RegisterPage'));
const ProfilePage = lazy(() => import('@/pages/ProfilePage'));
const IssuesPage = lazy(() => import('@/pages/IssuesPage'));
const IssueDetailPage = lazy(() => import('@/pages/IssueDetailPage'));
const ReportPage = lazy(() => import('@/pages/ReportPage'));
const MyActivityPage = lazy(() => import('@/pages/MyActivityPage'));
const AdminDispatchPage = lazy(() => import('@/pages/AdminDispatchPage'));
const TrendingPage = lazy(() => import('@/pages/TrendingPage'));
const StateExplorerPage = lazy(() => import('@/pages/StateExplorerPage'));
const AdminSocialPage = lazy(() => import('@/pages/AdminSocialPage'));
const AdminHelpersPage = lazy(() => import('@/pages/AdminHelpersPage'));
const LocalHomePage = lazy(() => import('@/pages/LocalHomePage'));
const HelperSearchPage = lazy(() => import('@/pages/HelperSearchPage'));
const HelperProfilePage = lazy(() => import('@/pages/HelperProfilePage'));
const HelperRegisterPage = lazy(() => import('@/pages/HelperRegisterPage'));
const HelperDashboardPage = lazy(() => import('@/pages/HelperDashboardPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));
const GlobalMapPage = lazy(() => import('@/pages/GlobalMapPage'));
const NotificationsPage = lazy(() => import('@/pages/NotificationsPage'));
const AdminLayout = lazy(() => import('@/features/admin/AdminLayout'));
const AdminDashboardPage = lazy(() => import('@/features/admin/AdminDashboardPage'));
const AdminIssuesPage = lazy(() => import('@/features/admin/AdminIssuesPage'));
const AdminIssueDetailPage = lazy(() => import('@/features/admin/AdminIssueDetailPage'));
const AdminUsersPage = lazy(() => import('@/features/admin/AdminUsersPage'));
const AdminSettingsPage = lazy(() => import('@/features/admin/AdminSettingsPage'));
const AdminAuditPage = lazy(() => import('@/features/admin/AdminAuditPage'));
const MapFallback = () => <div className="mx-auto max-w-6xl px-4 py-8"><div className="h-[520px] animate-pulse rounded-xl bg-slate-200" /></div>;

export default function App() {
  return (
    <ErrorBoundary>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <NotificationsProvider>
          <RouteFocus />
          <Toaster
            position="top-center"
            toastOptions={{
              duration: 4000,
              style: {
                borderRadius: '12px',
                background: '#0F172A',
                color: '#F8FAFC',
                fontSize: '14px',
              },
            }}
          />

          <Routes>
          <Route element={<SiteLayout />}>
            <Route index element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/issues" element={<IssuesPage />} />
            <Route path="/states" element={<StateExplorerPage />} />
            <Route path="/trending" element={<TrendingPage />} />
            <Route path="/map" element={<Suspense fallback={<MapFallback />}><GlobalMapPage /></Suspense>} />
            <Route path="/notifications" element={<ProtectedRoute><Suspense fallback={<MapFallback />}><NotificationsPage /></Suspense></ProtectedRoute>} />
            <Route element={<LocalLayout />}>
              <Route path="/local" element={<LocalHomePage />} />
              <Route path="/local/search" element={<HelperSearchPage />} />
              <Route path="/local/helpers/:helperId" element={<HelperProfilePage />} />
              <Route
                path="/local/register"
                element={
                  <ProtectedRoute>
                    <HelperRegisterPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/local/dashboard"
                element={
                  <ProtectedRoute>
                    <HelperDashboardPage />
                  </ProtectedRoute>
                }
              />
            </Route>
            <Route path="/issues/:issueId" element={<IssueDetailPage />} />
            <Route
              path="/report"
              element={
                <ProtectedRoute>
                  <ReportPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <ProfilePage />
                </ProtectedRoute>
              }
            />
            <Route path="/wallet" element={<Navigate to="/my-activity" replace />} />
            <Route
              path="/my-activity"
              element={
                <ProtectedRoute>
                  <MyActivityPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute roles={['ADMIN']}>
                  <Suspense fallback={<MapFallback />}>
                    <AdminLayout />
                  </Suspense>
                </ProtectedRoute>
              }
            >
              <Route index element={<Suspense fallback={<MapFallback />}><AdminDashboardPage /></Suspense>} />
              <Route path="issues" element={<Suspense fallback={<MapFallback />}><AdminIssuesPage /></Suspense>} />
              <Route path="issues/:issueId" element={<Suspense fallback={<MapFallback />}><AdminIssueDetailPage /></Suspense>} />
              <Route path="helpers" element={<AdminHelpersPage />} />
              <Route path="users" element={<Suspense fallback={<MapFallback />}><AdminUsersPage /></Suspense>} />
              <Route path="dispatch" element={<AdminDispatchPage />} />
              <Route path="social" element={<AdminSocialPage />} />
              <Route path="settings" element={<Suspense fallback={<MapFallback />}><AdminSettingsPage /></Suspense>} />
              <Route path="audit" element={<Suspense fallback={<MapFallback />}><AdminAuditPage /></Suspense>} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
        </NotificationsProvider>
      </AuthProvider>
    </BrowserRouter>
    </ErrorBoundary>
  );
}
