import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore, type AuthUser, type UserRole } from '../store/useAuthStore';
import { BrandLogo } from '../components/BrandLogo';

const ROLE_HOME: Record<UserRole, string> = { patient: '/patient', super_admin: '/super-admin', hospital: '/hospital', insurer: '/insurer' };
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'];
const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#123047] focus:outline-none focus:ring-2 focus:ring-[#087F8C]/40 focus:border-[#087F8C]';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

export const LoginPage: React.FC = () => {
  const [params] = useSearchParams();
  const [mode, setMode] = useState<'login' | 'register'>(params.get('tab') === 'register' ? 'register' : 'login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needMfa, setNeedMfa] = useState(false);
  const { setAuth, pushToast } = useAuthStore();
  const navigate = useNavigate();

  const [login, setLogin] = useState({ identifier: '', password: '', totp: '' });
  const [reg, setReg] = useState({ full_name: '', email: '', phone: '', password: '', date_of_birth: '', gender: 'Prefer not to say', blood_group: 'Unknown', govt_id_type: 'aadhaar', govt_id_number: '', id_consent: false });

  const finish = (token: string, user: AuthUser) => { setAuth(token, user); navigate(ROLE_HOME[user.role]); };

  const onLogin = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      // Raw fetch: a 401 here means a wrong password or a missing code, not an expired session.
      const r = await fetch('/api/auth/login', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'swasthya-web' },
        body: JSON.stringify({ identifier: login.identifier.trim(), password: login.password, totp: login.totp || undefined }),
      });
      const b = (await r.json().catch(() => ({}))) as { token?: string; user?: AuthUser; error?: string; mfa_required?: boolean };
      if (b.mfa_required) setNeedMfa(true);
      if (!r.ok || !b.token || !b.user) throw new Error(b.error || 'Sign-in failed.');
      finish(b.token, b.user);
    } catch (err) { setError(err instanceof Error ? err.message : 'Sign-in failed.'); }
    finally { setBusy(false); }
  };

  const onRegister = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser; health_id: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ ...reg, date_of_birth: reg.date_of_birth || undefined }),
      });
      pushToast('success', `Account created. Your Health ID is ${res.health_id}. Your profile is now under review.`);
      finish(res.token, res.user);
    } catch (err) { setError(err instanceof Error ? err.message : 'Registration failed.'); }
    finally { setBusy(false); }
  };

  const demo = async () => {
    setBusy(true); setError(null);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/demo-login', {
        method: 'POST', body: JSON.stringify({ role: 'patient', email: 'aarav.sharma@demo.swasthya.in' }),
      });
      finish(res.token, res.user);
    } catch (err) { setError(err instanceof Error ? err.message : 'Demo is not available.'); }
    finally { setBusy(false); }
  };

  const demoInsurer = async () => {
    setBusy(true); setError(null);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/demo-login', {
        method: 'POST', body: JSON.stringify({ role: 'insurer', email: 'claims@insurer.demo.swasthya.in' }),
      });
      finish(res.token, res.user);
    } catch (err) { setError(err instanceof Error ? err.message : 'Demo is not available.'); }
    finally { setBusy(false); }
  };

  const demoHospital = async () => {
    setBusy(true); setError(null);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/demo-login', {
        method: 'POST', body: JSON.stringify({ role: 'hospital', email: 'desk@citycare.demo.swasthya.in' }),
      });
      finish(res.token, res.user);
    } catch (err) { setError(err instanceof Error ? err.message : 'Demo is not available.'); }
    finally { setBusy(false); }
  };

  const tab = (m: 'login' | 'register', label: string) => (
    <button type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(null); }}
      className={`flex-1 rounded-lg py-2 text-sm font-semibold ${mode === m ? 'bg-white text-[#123047] shadow-sm' : 'text-slate-600'}`}>{label}</button>
  );

  return (
    <div className="min-h-screen bg-[#EFF8FA] flex flex-col">
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between">
        <Link to="/" aria-label="SWASTHYA home"><BrandLogo variant="default" size="md" /></Link>
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#087F8C]"><ArrowLeft className="w-3.5 h-3.5" /> Back to site</Link>
      </header>

      <main className="flex-1 px-4 py-8 sm:py-12">
        <div className="mx-auto w-full max-w-md">
          <h1 className="text-2xl font-bold text-[#123047]">{mode === 'login' ? 'Welcome back' : 'Create your Health ID'}</h1>
          <p className="mt-1 text-sm text-slate-600">{mode === 'login' ? 'Sign in to your records.' : 'It takes a minute. You get your Health ID straight away.'}</p>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div role="tablist" className="flex gap-1 rounded-xl bg-slate-100 p-1">{tab('login', 'Sign in')}{tab('register', 'Create account')}</div>

            {mode === 'login' ? (
              <form onSubmit={onLogin} className="mt-5 space-y-4">
                <div><label htmlFor="l-id" className={labelCls}>Email or phone</label>
                  <input id="l-id" className={inputCls} autoComplete="username" value={login.identifier} onChange={(e) => setLogin({ ...login, identifier: e.target.value })} required /></div>
                <div><label htmlFor="l-pw" className={labelCls}>Password</label>
                  <input id="l-pw" type="password" className={inputCls} autoComplete="current-password" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} required /></div>
                <div className="text-right -mt-2"><Link to="/forgot-password" className="text-xs text-[#087F8C] hover:underline">Forgot password?</Link></div>
                {needMfa && (
                  <div><label htmlFor="l-totp" className={labelCls}>Authenticator code</label>
                    <input id="l-totp" inputMode="numeric" className={inputCls} autoComplete="one-time-code" value={login.totp} onChange={(e) => setLogin({ ...login, totp: e.target.value })} maxLength={10} required /></div>
                )}
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <button disabled={busy} className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#087F8C] py-3 text-sm font-semibold text-white hover:bg-[#06636D] disabled:opacity-60">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Sign in</button>
              </form>
            ) : (
              <form onSubmit={onRegister} className="mt-5 space-y-4">
                <div><label htmlFor="r-name" className={labelCls}>Full name</label>
                  <input id="r-name" className={inputCls} autoComplete="name" value={reg.full_name} onChange={(e) => setReg({ ...reg, full_name: e.target.value })} required minLength={2} maxLength={120} /></div>
                <div><label htmlFor="r-email" className={labelCls}>Email</label>
                  <input id="r-email" type="email" className={inputCls} autoComplete="email" value={reg.email} onChange={(e) => setReg({ ...reg, email: e.target.value })} required /></div>
                <div><label htmlFor="r-phone" className={labelCls}>Mobile number (optional)</label>
                  <input id="r-phone" type="tel" className={inputCls} autoComplete="tel" placeholder="+91 98000 12345" value={reg.phone} onChange={(e) => setReg({ ...reg, phone: e.target.value })} maxLength={20} /></div>
                <div><label htmlFor="r-pw" className={labelCls}>Password</label>
                  <input id="r-pw" type="password" className={inputCls} autoComplete="new-password" value={reg.password} onChange={(e) => setReg({ ...reg, password: e.target.value })} required minLength={8} maxLength={128} />
                  <p className="mt-1 text-xs text-slate-500">At least 8 characters. Avoid common passwords.</p></div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-3 sm:col-span-1"><label htmlFor="r-dob" className={labelCls}>Date of birth</label>
                    <input id="r-dob" type="date" className={inputCls} value={reg.date_of_birth} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setReg({ ...reg, date_of_birth: e.target.value })} required /></div>
                  <div className="col-span-3 sm:col-span-1"><label htmlFor="r-g" className={labelCls}>Gender</label>
                    <select id="r-g" className={inputCls} value={reg.gender} onChange={(e) => setReg({ ...reg, gender: e.target.value })}>{['Female', 'Male', 'Other', 'Prefer not to say'].map((g) => <option key={g}>{g}</option>)}</select></div>
                  <div className="col-span-3 sm:col-span-1"><label htmlFor="r-b" className={labelCls}>Blood group</label>
                    <select id="r-b" className={inputCls} value={reg.blood_group} onChange={(e) => setReg({ ...reg, blood_group: e.target.value })}>{BLOOD.map((b) => <option key={b}>{b}</option>)}</select></div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3">
                  <p className="text-xs font-semibold text-[#123047]">One government ID is needed to create a profile</p>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-3 sm:col-span-1"><label htmlFor="r-it" className={labelCls}>ID type</label>
                      <select id="r-it" className={inputCls} value={reg.govt_id_type} onChange={(e) => setReg({ ...reg, govt_id_type: e.target.value })}><option value="aadhaar">Aadhaar</option><option value="pan">PAN</option></select></div>
                    <div className="col-span-3 sm:col-span-2"><label htmlFor="r-in" className={labelCls}>{reg.govt_id_type === 'aadhaar' ? 'Aadhaar number (12 digits)' : 'PAN (like ABCDE1234F)'}</label>
                      <input id="r-in" className={inputCls} inputMode={reg.govt_id_type === 'aadhaar' ? 'numeric' : 'text'} autoComplete="off" value={reg.govt_id_number} onChange={(e) => setReg({ ...reg, govt_id_number: e.target.value })} required maxLength={20} /></div>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" className="mt-0.5" checked={reg.id_consent} onChange={(e) => setReg({ ...reg, id_consent: e.target.checked })} required />
                    <span>I agree to use this ID only to make sure I have one profile. SWASTHYA keeps only the last 4 digits and a one-way code, never the full number.</span></label>
                </div>
                <ul className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
                  <li>We keep only what you give us. Your documents are stored encrypted.</li>
                  <li>Nobody sees your records unless you share by QR or approve a request.</li>
                  <li>You can see who asked or looked, and stop sharing at any time.</li>
                </ul>
                <p className="text-xs text-slate-500">By creating an account you agree to the <Link to="/terms" className="underline">terms</Link> and <Link to="/privacy-policy" className="underline">privacy policy</Link>.</p>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <button disabled={busy} className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#087F8C] py-3 text-sm font-semibold text-white hover:bg-[#06636D] disabled:opacity-60">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Create account</button>
              </form>
            )}
          </div>

          <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-white/60 p-4">
            <p className="text-sm font-semibold text-[#123047]">Just looking?</p>
            <p className="mt-1 text-xs text-slate-600">Open a demo account with made-up records. No sign-up needed.</p>
            <button onClick={demo} disabled={busy} className="mt-3 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#123047] hover:bg-slate-50 disabled:opacity-60">Open patient demo</button>
            <button onClick={demoHospital} disabled={busy} className="mt-3 ml-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#123047] hover:bg-slate-50 disabled:opacity-60">Open hospital demo</button>
            <button onClick={demoInsurer} disabled={busy} className="mt-3 ml-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#123047] hover:bg-slate-50 disabled:opacity-60">Open insurer demo</button>
          </div>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <Link to="/claim" className="rounded-xl border border-slate-200 bg-white p-3 hover:border-[#087F8C]"><span className="font-semibold text-[#123047]">A hospital made my profile</span><br /><span className="text-slate-600">Claim it with your Health ID.</span></Link>
            <Link to="/hospital/register" className="rounded-xl border border-slate-200 bg-white p-3 hover:border-[#087F8C]"><span className="font-semibold text-[#123047]">I am a hospital</span><br /><span className="text-slate-600">Register your hospital.</span></Link>
            <Link to="/insurer/register" className="rounded-xl border border-slate-200 bg-white p-3 hover:border-[#087F8C] sm:col-span-2"><span className="font-semibold text-[#123047]">I am an insurance company</span><br /><span className="text-slate-600">Register to request access, patient by patient.</span></Link>
          </div>
          <p className="mt-4 flex items-start gap-2 text-xs text-slate-500"><ShieldCheck className="w-4 h-4 shrink-0 text-[#087F8C]" /> Your records are encrypted and shared only through QR sessions you create.</p>
        </div>
      </main>
    </div>
  );
};
