import { VerifyBanner } from './VerifyBanner';
import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  ShieldCheck,
  LifeBuoy,
  UserRound,
  Users,
  X,
  CheckCircle2,
  AlertCircle,
  Info,
  KeyRound,
  History,
  CalendarDays,
  Pill,
  FlaskConical,
  ScanLine,
  Upload,
  BarChart3,
  UserCog,
  Settings,
} from 'lucide-react';
import { useAuthStore, type UserRole } from '../store/useAuthStore';
import { ProfileBanner } from './ProfileBanner';
import { BrandLogo } from './BrandLogo';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/patient', label: 'Dashboard', icon: LayoutDashboard, roles: ['patient'] },
  { to: '/vault', label: 'My Records', icon: FileText, roles: ['patient'] },
  { to: '/appointments', label: 'Appointments', icon: CalendarDays, roles: ['patient'] },
  { to: '/prescriptions', label: 'Prescriptions', icon: Pill, roles: ['patient'] },
  { to: '/lab-reports', label: 'Lab Reports', icon: FlaskConical, roles: ['patient'] },
  { to: '/health-card', label: 'Health ID', icon: CreditCard, roles: ['patient'] },
  { to: '/sharing', label: 'Share records', icon: QrCode, roles: ['patient'] },
  { to: '/approvals', label: 'Approvals', icon: ShieldCheck, roles: ['patient'] },
  { to: '/access-history', label: 'Access history', icon: History, roles: ['patient'] },
  { to: '/profile', label: 'Health Profile', icon: UserRound, roles: ['patient'] },
  { to: '/support', label: 'Help & Support', icon: LifeBuoy, roles: ['patient'] },
  { to: '/insurer', label: 'Insurer Desk', icon: Activity, roles: ['insurer'] },
  { to: '/hospital', label: 'Hospital Dashboard', icon: LayoutDashboard, roles: ['hospital'] },
  { to: '/hospital/patients', label: 'Patient Management', icon: Users, roles: ['hospital'] },
  { to: '/hospital/appointments', label: 'Appointments', icon: CalendarDays, roles: ['hospital'] },
  { to: '/hospital/scan', label: 'Scan QR', icon: ScanLine, roles: ['hospital'] },
  { to: '/hospital/upload', label: 'Upload Reports', icon: Upload, roles: ['hospital'] },
  { to: '/hospital/analytics', label: 'Analytics', icon: BarChart3, roles: ['hospital'] },
  { to: '/hospital/staff', label: 'Staff Management', icon: UserCog, roles: ['hospital'] },
  { to: '/super-admin', label: 'Admin Panel', icon: Activity, roles: ['super_admin'] },
  { to: '/account', label: 'Settings', icon: Settings, roles: ['patient', 'super_admin', 'hospital', 'insurer'] },
];

export const Layout: React.FC = () => {
  const { user, ownHealthId, logout, toasts, dismissToast } = useAuthStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const currentNav = [...visibleNav].sort((x, y) => y.to.length - x.to.length).find((n) => location.pathname === n.to || location.pathname.startsWith(n.to + '/'));
  const breadcrumbLabel = currentNav ? currentNav.label : 'Dashboard';

  const handleSignOut = () => {
    logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-[#EFF8FA] text-[#123047] flex flex-col lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[260px] lg:shrink-0 bg-white border-r border-slate-200 text-[#123047] min-h-screen no-print">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <button
            onClick={() => navigate('/')}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded"
            aria-label="SWASTHYA Home"
          >
            <BrandLogo variant="default" size="md" />
          </button>
        </div>

        <div className="px-5 py-4 border-b border-slate-200">
          <p className="text-xs font-semibold text-[#123047] truncate">{user.full_name}</p>
          <p className="text-[11px] text-slate-500 mt-0.5 capitalize">
            {user.role === 'super_admin' ? 'Administrator' : user.role === 'hospital' ? 'Hospital' : user.role === 'insurer' ? 'Insurer' : 'Patient'}
            {ownHealthId ? ` · ${ownHealthId}` : ''}
          </p>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Sidebar Navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#087F8C] text-white'
                      : 'text-slate-600 hover:text-[#123047] hover:bg-[#E9F5F7]'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-1.5">
          <button
            onClick={handleSignOut}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-3 lg:gap-8 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ms-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden">
              <BrandLogo variant="default" size="sm" />
            </div>
            <div className="hidden lg:flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 whitespace-nowrap">SWASTHYA</span>
              <span className="text-slate-300">/</span>
              <span className="font-semibold text-[#123047] truncate">{breadcrumbLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            {user.role === 'patient' && (
              <button
                onClick={() => navigate('/health-card')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#087F8C] bg-[#E6F9F6] border border-[#BFE7EA] rounded-lg hover:bg-[#D5F0F2] whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Health ID</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-8 pb-24 lg:pb-8 max-w-[1680px] w-full mx-auto">
          <VerifyBanner />
          <ProfileBanner />
          <Outlet />
        </main>
      </div>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white text-[#123047] h-full flex flex-col">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <BrandLogo variant="default" size="sm" />
              <button onClick={() => setMobileMenuOpen(false)} className="p-2 text-slate-500" aria-label="Close menu">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium ${
                        isActive ? 'bg-[#087F8C] text-white' : 'text-slate-600 hover:bg-[#E9F5F7]'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                onClick={handleSignOut}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-red-700 bg-red-50 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Simplified Mobile Bottom Nav for Patients */}
      {user.role === 'patient' && (
        <nav
          aria-label="Mobile Quick Navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 px-2 py-1.5 flex items-center justify-around z-30 no-print"
        >
          {[
            { to: '/patient', label: 'Home', icon: LayoutDashboard },
            { to: '/vault', label: 'Records', icon: FileText },
            { to: '/sharing', label: 'Share records', icon: QrCode },
            { to: '/approvals', label: 'Approvals', icon: ShieldCheck },
            { to: '/health-card', label: 'Health ID', icon: CreditCard },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 px-2.5 py-1 rounded text-[11px] font-medium min-h-[44px] justify-center ${
                    isActive ? 'text-[#087F8C]' : 'text-slate-500'
                  }`
                }
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      )}

      {/* Toast Notifications */}
      <div className="fixed bottom-20 lg:bottom-6 end-4 z-50 space-y-2 max-w-sm w-full pointer-events-none no-print">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-lg border bg-white shadow-sm ${
              toast.type === 'error'
                ? 'border-red-300 text-red-900'
                : toast.type === 'success'
                ? 'border-emerald-300 text-emerald-900'
                : 'border-slate-300 text-slate-900'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            ) : toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-[#087F8C] shrink-0 mt-0.5" />
            )}
            <p className="text-xs font-medium flex-1">{toast.title}</p>
            <button
              onClick={() => dismissToast(toast.id)}
              className="text-slate-400 hover:text-slate-700"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
