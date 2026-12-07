import { VerifyEmailPage, ForgotPasswordPage, ResetPasswordPage } from './pages/EmailPages';
import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore, type UserRole } from './store/useAuthStore';
import { apiFetch } from './lib/api';
import { Layout } from './components/Layout';
import { PublicLayout } from './pages/public/PublicLayout';
import * as Pub from './pages/public/pages';
import { LoginPage } from './pages/LoginPage';
import { PatientDashboard } from './pages/PatientDashboard';
import { VaultPage } from './pages/VaultPage';
import { ProfilePage } from './pages/ProfilePage';
import { HealthCardPage } from './pages/HealthCardPage';
import { SupportPage } from './pages/SupportPage';
import { InsurerRegisterPage, InsurerPortal } from './pages/InsurerPages';
import { HospitalRegisterPage } from './pages/HospitalPages';
import { ApprovalsPage, ClaimPage } from './pages/ApprovalPages';
import { SharingPage } from './pages/SharingPage';
import { AccessHistoryPage } from './pages/AccessHistoryPage';
import { AccessViewerPage } from './pages/AccessViewerPage';
import { PatientAppointments, HospitalAppointments } from './pages/AppointmentPages';
import { HospitalDashboard, HospitalPatients, HospitalUpload, HospitalScan, HospitalAnalytics, HospitalStaff } from './pages/HospitalDesk';
import { SuperAdminDashboard } from './pages/SuperAdminDashboard';
import { AccountSecurityPage } from './pages/AccountSecurityPage';

function NotFoundPage() {
  useEffect(() => { document.title = 'Page not found | SWASTHYA'; }, []);
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F5F8FE] px-5">
      <div className="max-w-md text-center">
        <p className="text-sm font-semibold text-[#1769E8]">404</p>
        <h1 className="mt-2 text-2xl font-bold text-[#102447]">This page does not exist</h1>
        <p className="mt-2 text-sm text-slate-600">The link may be wrong or old. If someone gave you a QR link, ask them for a new one.</p>
        <a href="/" className="mt-5 inline-block rounded-lg bg-[#1769E8] px-4 py-2 text-sm font-semibold text-white">Back to the home page</a>
      </div>
    </main>
  );
}

const ROLE_HOME: Record<UserRole, string> = {
  patient: '/patient',
  super_admin: '/super-admin',
  hospital: '/hospital',
  insurer: '/insurer',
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
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Pub.HomePage />} />
          <Route path="/how-it-works" element={<Pub.HowItWorksPage />} />
          <Route path="/for-hospitals" element={<Pub.ForHospitalsPage />} />
          <Route path="/digital-health-id" element={<Pub.HealthIdPage />} />
          <Route path="/qr-health-access" element={<Pub.QrAccessPage />} />
          <Route path="/privacy-security" element={<Pub.PrivacySecurityPage />} />
          <Route path="/about" element={<Pub.AboutPage />} />
          <Route path="/contact" element={<Pub.ContactPage />} />
          <Route path="/privacy-policy" element={<Pub.PrivacyPolicyPage />} />
          <Route path="/terms" element={<Pub.TermsPage />} />
        </Route>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/insurer/register" element={<InsurerRegisterPage />} />
        <Route path="/hospital/register" element={<HospitalRegisterPage />} />
        <Route path="/claim" element={<ClaimPage />} />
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
            path="/insurer"
            element={
              <ProtectedRoute allowedRoles={['insurer']}>
                <InsurerPortal />
              </ProtectedRoute>
            }
          />
          <Route
            path="/access-history"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <AccessHistoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/approvals"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <ApprovalsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/hospital"
            element={
              <ProtectedRoute allowedRoles={['hospital']}>
                <HospitalDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/hospital/patients"
            element={
              <ProtectedRoute allowedRoles={['hospital']}>
                <HospitalPatients />
              </ProtectedRoute>
            }
          />
          <Route
            path="/hospital/appointments"
            element={
              <ProtectedRoute allowedRoles={['hospital']}>
                <HospitalAppointments />
              </ProtectedRoute>
            }
          />
          <Route
            path="/hospital/scan"
            element={
              <ProtectedRoute allowedRoles={['hospital']}>
                <HospitalScan />
              </ProtectedRoute>
            }
          />
          <Route
            path="/hospital/upload"
            element={
              <ProtectedRoute allowedRoles={['hospital']}>
                <HospitalUpload />
              </ProtectedRoute>
            }
          />
          <Route
            path="/hospital/analytics"
            element={
              <ProtectedRoute allowedRoles={['hospital']}>
                <HospitalAnalytics />
              </ProtectedRoute>
            }
          />
          <Route
            path="/hospital/staff"
            element={
              <ProtectedRoute allowedRoles={['hospital']}>
                <HospitalStaff />
              </ProtectedRoute>
            }
          />
          <Route
            path="/appointments"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <PatientAppointments />
              </ProtectedRoute>
            }
          />
          <Route
            path="/prescriptions"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <VaultPage presetCategory="prescription" title="Prescriptions" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/lab-reports"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <VaultPage presetCategory="lab_report" title="Lab Reports" />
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

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
