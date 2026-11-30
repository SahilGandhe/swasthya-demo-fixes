import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

export interface LanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  locale: string;
  rtl?: boolean;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', locale: 'en-IN' },
];

const resources = {
  en: {
    translation: {
      brand: 'SWASTHYA',
      tagline: 'Your Health Identity. One QR. Smarter Access.',
      nav: {
        dashboard: 'Overview',
        vault: 'Medical Vault',
        compare: 'Report Comparison',
        companion: 'AI Companion',
        family: 'Family Vault',
        sharing: 'QR Access',
        account: 'Account security',
        services: 'Services & Support',
        billing: 'Plans & Billing',
        doctorDesk: 'Clinical Desk',
        hospitalConsole: 'Hospital Admin',
        labPortal: 'Diagnostic Lab',
        superAdmin: 'Platform Admin',
      },
      common: {
        signOut: 'Sign Out',
        loading: 'Loading clinical data…',
        healthId: 'Health ID',
        dynamicQr: 'Dynamic QR',
        printCard: 'Print Health ID Card',
        sendSmsId: 'Send ID via SMS',
        uploadRecord: 'Upload Record',
        verified: 'Verified',
        demoBadge: 'Synthetic Demo Record',
        noRecords: 'No medical records match your current filter.',
        searchPlaceholder: 'Search reports, hospitals, labs, or medications…',
        language: 'Language',
      },
      patient: {
        welcome: 'Patient Health Workspace',
        recordsStored: 'Verified Records',
        activeConsents: 'Active Authorizations',
        upcomingVisits: 'Upcoming Visits',
        quickActions: 'Quick Clinical Actions',
        showQr: 'Show Sharing QR',
        compareTests: 'Compare Lab Trends',
        askCompanion: 'Explain My Reports',
      },
    },
  },
};

const savedLang = typeof window !== 'undefined' ? 'en' : 'en';

export function applyDocumentDirection(langCode: string) {
  if (typeof document === 'undefined') return;
  const lang = SUPPORTED_LANGUAGES.find((l) => l.code === langCode);
  document.documentElement.dir = lang?.rtl ? 'rtl' : 'ltr';
  document.documentElement.lang = langCode;
}

applyDocumentDirection(savedLang);

i18n.use(initReactI18next).init({
  resources,
  lng: savedLang,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export function formatRegionalDate(dateStr: string, langCode: string): string {
  try {
    const lang = SUPPORTED_LANGUAGES.find((l) => l.code === langCode);
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return new Intl.DateTimeFormat(lang?.locale || 'en-IN', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    }).format(d);
  } catch {
    return dateStr;
  }
}

export function formatRegionalCurrency(amountCents: number, currency: string, langCode: string): string {
  const lang = SUPPORTED_LANGUAGES.find((l) => l.code === langCode);
  return new Intl.NumberFormat(lang?.locale || 'en-IN', {
    style: 'currency',
    currency: currency || 'INR',
    maximumFractionDigits: 2,
  }).format(amountCents / 100);
}

export default i18n;
