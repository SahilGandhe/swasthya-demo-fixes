import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';

/** Shown to patients whose email address is not verified yet. */
export const VerifyBanner: React.FC = () => {
  const { user, pushToast } = useAuthStore();
  const [unverified, setUnverified] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (user?.role !== 'patient' || !user.email) return;
    apiFetch<{ user: { email_verified?: boolean } }>('/api/auth/me').then((r) => setUnverified(r.user.email_verified === false)).catch(() => {});
  }, [user?.id]);
  if (!unverified) return null;
  const resend = async () => {
    try { await apiFetch('/api/auth/resend-verification', { method: 'POST' }); setSent(true); pushToast('success', 'Verification email sent.'); }
    catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not send.'); }
  };
  return (
    <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-wrap items-center justify-between gap-2">
      <span>Please verify your email address. Check your inbox for the link.</span>
      <button onClick={resend} disabled={sent} className="text-xs font-semibold underline disabled:opacity-60">{sent ? 'Sent' : 'Resend email'}</button>
    </div>
  );
};
