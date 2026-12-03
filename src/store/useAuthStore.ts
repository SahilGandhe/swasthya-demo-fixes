import { create } from 'zustand';

export type UserRole = 'patient' | 'super_admin' | 'hospital' | 'insurer';

export interface AuthUser {
  id: string;
  email: string | null;
  phone: string | null;
  full_name: string;
  role: UserRole;
  preferred_language: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  ownPatientId: string | null;
  ownHealthId: string | null;
  activePatientId: string | null;
  activePatientLabel: string | null;
  toasts: ToastMessage[];
  setAuth: (token: string, user: AuthUser) => void;
  setPatientMeta: (patientId: string, healthId: string) => void;
  setActivePatient: (patientId: string, label: string) => void;
  setLanguage: (lang: string) => void;
  logout: () => void;
  pushToast: (type: ToastMessage['type'], title: string, durationMs?: number) => void;
  dismissToast: (id: string) => void;
}

const storedUserRaw = typeof window !== 'undefined' ? localStorage.getItem('swasthya_user') : null;
const storedUser: AuthUser | null = storedUserRaw ? JSON.parse(storedUserRaw) : null;

// The real session lives in an httpOnly cookie that page scripts cannot read. Nothing secret is kept in
// localStorage: only the profile shown in the header. `token` is just an in-memory "signed in" marker.
localStorage.removeItem('swasthya_token');
const SIGNED_IN_MARKER = 'cookie-session';

export const useAuthStore = create<AuthState>((set) => ({
  token: storedUser ? SIGNED_IN_MARKER : null,
  user: storedUser,
  ownPatientId: null,
  ownHealthId: null,
  activePatientId: null,
  activePatientLabel: null,
  toasts: [],
  setAuth: (_token, user) => {
    localStorage.setItem('swasthya_user', JSON.stringify(user));
    set({ token: SIGNED_IN_MARKER, user });
  },
  setPatientMeta: (patientId, healthId) =>
    set((state) => ({
      ownPatientId: patientId,
      ownHealthId: healthId,
      activePatientId: state.activePatientId || patientId,
      activePatientLabel: state.activePatientLabel || state.user?.full_name || 'Self',
    })),
  setActivePatient: (patientId, label) =>
    set({ activePatientId: patientId, activePatientLabel: label }),
  setLanguage: (lang) =>
    set((state) => {
      localStorage.setItem('swasthya_lang', lang);
      if (!state.user) return state;
      const updated = { ...state.user, preferred_language: lang };
      localStorage.setItem('swasthya_user', JSON.stringify(updated));
      return { user: updated };
    }),
  logout: () => {
    localStorage.removeItem('swasthya_user');
    // Ask the server to clear the httpOnly session cookie (page scripts cannot touch it).
    fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'swasthya-web' } }).catch(() => {});
    set({
      token: null,
      user: null,
      ownPatientId: null,
      ownHealthId: null,
      activePatientId: null,
      activePatientLabel: null,
    });
  },
  pushToast: (type, title, durationMs = 4500) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({ toasts: [...state.toasts, { id, type, title }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, durationMs);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
