import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { BrandLogo } from '../components/BrandLogo';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#102447] focus:outline-none focus:ring-2 focus:ring-[#1769E8]/40 focus:border-[#1769E8]';
const btnCls = 'w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1769E8] py-3 text-sm font-semibold text-white hover:bg-[#1257C4] disabled:opacity-60';

const Shell: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
    <Link to="/" className="mb-6"><BrandLogo /></Link>
    <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
      <h1 className="text-xl font-bold text-[#102447] mb-3">{title}</h1>
      {children}
    </div>
    <Link to="/login" className="mt-5 text-sm text-slate-600 hover:underline">Back to sign in</Link>
  </div>
);

export const VerifyEmailPage: React.FC = () => {
  const [params] = useSearchParams();
  const [state, setState] = useState<'busy' | 'ok' | 'err'>('busy');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    apiFetch('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token: params.get('token') || '' }) })
      .then(() => setState('ok'))
      .catch((e) => { setMsg(e instanceof Error ? e.message : 'Could not verify.'); setState('err'); });
  }, []);
  return (
    <Shell title="Email verification">
      {state === 'busy' && <p className="text-sm text-slate-600 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Checking your link…</p>}
      {state === 'ok' && <p className="text-sm text-emerald-800 flex items-start gap-2"><CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />Your email is verified. You can close this page or sign in.</p>}
      {state === 'err' && <p role="alert" className="text-sm text-red-700 flex items-start gap-2"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{msg}</p>}
    </Shell>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await apiFetch('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }); setDone(true); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  };
  return (
    <Shell title="Forgot your password?">
      {done ? <p className="text-sm text-slate-700">If that email has an account, a reset link is on its way. It works once and expires in one hour.</p> : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-slate-600">Enter your account email. We will send a link to set a new password.</p>
          <div><label htmlFor="fp-email" className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
            <input id="fp-email" type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></div>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <button disabled={busy} className={btnCls}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Send reset link</button>
        </form>
      )}
    </Shell>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const [params] = useSearchParams();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await apiFetch('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: params.get('token') || '', password: pw }) }); setDone(true); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Could not reset.'); }
    finally { setBusy(false); }
  };
  return (
    <Shell title="Set a new password">
      {done ? <p className="text-sm text-emerald-800 flex items-start gap-2"><CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />Password changed. All other devices were signed out. <Link to="/login" className="underline">Sign in</Link></p> : (
        <form onSubmit={submit} className="space-y-4">
          <div><label htmlFor="rp-pw" className="block text-xs font-semibold text-slate-600 mb-1">New password</label>
            <input id="rp-pw" type="password" className={inputCls} value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} maxLength={128} autoComplete="new-password" /></div>
          <p className="text-xs text-slate-500">At least 8 characters. Avoid common passwords and your own name or email.</p>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <button disabled={busy} className={btnCls}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Change password</button>
        </form>
      )}
    </Shell>
  );
};
