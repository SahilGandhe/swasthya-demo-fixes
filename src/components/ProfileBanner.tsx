import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';

/** Shown to a patient whose profile has not been approved yet. */
export const ProfileBanner: React.FC = () => {
  const { user } = useAuthStore();
  const [st, setSt] = useState<string>('approved');
  useEffect(() => {
    if (user?.role !== 'patient') return;
    apiFetch<{ patient: { profile_status?: string } | null }>('/api/auth/me').then((r) => setSt(r.patient?.profile_status || 'approved')).catch(() => {});
  }, [user?.id]);
  if (st === 'approved') return null;
  return (
    <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      {st === 'rejected'
        ? 'Your profile was not approved. Please contact support from the Help page.'
        : 'Your profile is waiting for review. This usually takes up to 24 hours. Until it is approved you can look around, but uploading records and sharing are switched off. This is a check of the details you gave, not a government verification.'}
    </div>
  );
};
