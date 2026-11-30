import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore, type UserRole } from './store/useAuthStore';
import { apiFetch } from './lib/api';
import { Layout } from './components/Layout';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { PatientDashboard } from './pages/PatientDashboard';
import { VaultPage } from './pages/VaultPage';
import { ProfilePage } from './pages/ProfilePage';
import { HealthCardPage } from './pages/HealthCardPage';
import { SupportPage } from './pages/SupportPage';
import { SharingPage } from './pages/SharingPage';
import { AccessViewerPage } from './pages/AccessViewerPage';
import { SuperAdminDashboard } from './pages/SuperAdminDashboard';
import { AccountSecurityPage } from './pages/AccountSecurityPage';

const ROLE_HOME: Record<UserRole, string> = {
  patient: '/patient',
  super_admin: '/super-admin',
};

const ProtectedRoute: React.FC<{ allowedRoles?: UserRole[]; children: React.ReactNode }> = ({
  allowedRoles,
  children,
}) => {
  const { token, user } = useAuthStore();
  if (!token || !user) {
    return <Navigate to="/" replace />;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={ROLE_HOME[user.role]} replace />;
  }
  return <>{children}</>;
};

export default function App() {
  const { token, setPatientMeta } = useAuthStore();

  useEffect(() => {
    if (!token) return;
    apiFetch<{
      patient: { id: string; health_id: string } | null;
    }>('/api/auth/me')
      .then((res) => {
        if (res.patient) {
          setPatientMeta(res.patient.id, res.patient.health_id);
        }
      })
      .catch(() => {});
  }, [token]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/health-access/:token" element={<AccessViewerPage />} />

        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          {/* Patient Routes */}
          <Route
            path="/patient"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <PatientDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/vault"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <VaultPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/account"
            element={
              <ProtectedRoute>
                <AccountSecurityPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/sharing"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <SharingPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/profile"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <ProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/health-card"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <HealthCardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/support"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <SupportPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/super-admin"
            element={
              <ProtectedRoute allowedRoles={['super_admin']}>
                <SuperAdminDashboard />
              </ProtectedRoute>
            }
          />

          {/* Shared Services, Support & Billing Routes */}
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
