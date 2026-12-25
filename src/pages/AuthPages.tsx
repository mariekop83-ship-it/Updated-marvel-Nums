import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, Phone, User as UserIcon } from 'lucide-react';
import { api } from '../api/client';
import { User } from '../types';
import { Link, getQueryParam, navigate } from '../router';
import { Logo } from '../components/ui/Logo';
import { useConfig } from '../config';

// ------------------------------------------------------------ shared bits
const AuthFrame: React.FC<{ title: string; subtitle: string; children: React.ReactNode }> = ({ title, subtitle, children }) => {
  const { brandName } = useConfig();
  return (
    <div className="min-h-screen grid lg:grid-cols-[1fr_1.05fr] bg-slate-950">
      <div className="hidden lg:flex relative overflow-hidden flex-col justify-between p-12 bg-[#1e3a8a]">
        <div className="relative"><Link to="/"><Logo name={brandName} onDark /></Link></div>
        <div className="relative max-w-md">
          <h2 className="text-4xl font-extrabold text-[#fff] leading-tight">Numbers on demand. Codes in seconds.</h2>
          <p className="mt-4 text-[#dbeafe] leading-relaxed">
            Order a temporary number, see the code the moment it arrives, and get an automatic refund when it does not.
          </p>
        </div>
        <div className="relative text-xs text-[#bfdbfe]">© {new Date().getFullYear()} {brandName}</div>
      </div>

      <div className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-[420px]">
          <div className="lg:hidden mb-8"><Link to="/"><Logo name={brandName} /></Link></div>
          <h1 className="text-3xl font-extrabold text-slate-50">{title}</h1>
          <p className="mt-2 text-sm text-slate-400">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  );
};

const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

const Field: React.FC<{
  label: string; icon: React.ElementType; type?: string; value: string;
  onChange: (v: string) => void; placeholder?: string; required?: boolean; autoComplete?: string;
}> = ({ label, icon: Icon, type = 'text', value, onChange, placeholder, required, autoComplete }) => {
  const [show, setShow] = useState(false);
  const isPw = type === 'password';
  return (
    <label className="block">
      <span className="text-xs font-semibold text-slate-300">{label}</span>
      <div className="relative mt-1.5">
        <Icon className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type={isPw && show ? 'text' : type}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          autoComplete={autoComplete}
          className="w-full rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none pl-10 pr-10 py-3 text-sm text-slate-50 placeholder:text-slate-500 transition"
        />
        {isPw && (
          <button type="button" onClick={() => setShow(s => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300" aria-label="Show password">
            {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}
      </div>
    </label>
  );
};

const Notice: React.FC<{ kind: 'error' | 'success'; text: string }> = ({ kind, text }) => (
  <div className={`flex items-start gap-2.5 rounded-xl px-4 py-3 text-sm ${
    kind === 'error' ? 'bg-rose-50/50 border border-rose-500/30 text-rose-700' : 'bg-emerald-50/50 border border-emerald-500/30 text-emerald-800'
  }`}>
    {kind === 'error' ? <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> : <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />}
    <span>{text}</span>
  </div>
);

const SubmitButton: React.FC<{ loading: boolean; children: React.ReactNode }> = ({ loading, children }) => (
  <button
    type="submit"
    disabled={loading}
    className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white font-semibold py-3 text-sm transition-colors"
  >
    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
    {children}
  </button>
);

declare global {
  interface Window { google?: any }
}

/** Official Google Identity Services button. Hidden when no client ID is configured. */
const GoogleButton: React.FC<{ onCredential: (credential: string) => void; text: 'signin_with' | 'signup_with' }> = ({ onCredential, text }) => {
  const { googleClientId } = useConfig();
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;

  useEffect(() => {
    if (!googleClientId) return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (window.google?.accounts?.id && ref.current) {
        clearInterval(timer);
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (r: { credential: string }) => cb.current(r.credential)
        });
        window.google.accounts.id.renderButton(ref.current, {
          theme: 'filled_black', size: 'large', shape: 'pill', text, width: Math.min(ref.current.offsetWidth || 380, 400)
        });
      } else if (tries > 40) {
        clearInterval(timer);
      }
    }, 250);
    return () => clearInterval(timer);
  }, [googleClientId, text]);

  if (!googleClientId) return null;
  return (
    <>
      <div ref={ref} className="flex justify-center min-h-[44px]" />
      <div className="flex items-center gap-3 my-6 text-xs text-slate-500">
        <div className="h-px flex-1 bg-slate-800" />or with email<div className="h-px flex-1 bg-slate-800" />
      </div>
    </>
  );
};

interface AuthPageProps { onAuthenticated: (user: User) => void }

// ------------------------------------------------------------ login
export const LoginPage: React.FC<AuthPageProps> = ({ onAuthenticated }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailOk(email)) { setError('Please enter a valid email address, like you@example.com.'); return; }
    if (!password) { setError('Please enter your password.'); return; }
    setError(''); setLoading(true);
    try {
      const res = await api.login({ email, password });
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Could not sign in.');
    } finally { setLoading(false); }
  };

  const google = async (credential: string) => {
    setError('');
    try { onAuthenticated((await api.googleLogin(credential)).user); }
    catch (err: any) { setError(err.message || 'Google sign-in failed.'); }
  };

  return (
    <AuthFrame title="Welcome back" subtitle="Sign in to manage your numbers and wallet.">
      <GoogleButton onCredential={google} text="signin_with" />
      <form onSubmit={submit} noValidate className="space-y-4">
        {error && <Notice kind="error" text={error} />}
        <Field label="Email" icon={Mail} type="email" value={email} onChange={setEmail} placeholder="you@example.com" required autoComplete="email" />
        <Field label="Password" icon={Lock} type="password" value={password} onChange={setPassword} placeholder="Your password" required autoComplete="current-password" />
        <div className="text-right -mt-1"><Link to="/forgot-password" className="text-xs text-emerald-700 hover:text-emerald-700">Forgot password?</Link></div>
        <SubmitButton loading={loading}>Sign in</SubmitButton>
      </form>
      <p className="mt-6 text-sm text-slate-400 text-center">
        New here? <Link to="/signup" className="text-emerald-700 font-semibold hover:text-emerald-700">Create an account</Link>
      </p>
    </AuthFrame>
  );
};

// ------------------------------------------------------------ signup
export const SignupPage: React.FC<AuthPageProps> = ({ onAuthenticated }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) { setError('Please enter your full name.'); return; }
    if (!emailOk(email)) { setError('Please enter a valid email address, like you@example.com.'); return; }
    if (!agreed) { setError('Please accept the Terms of Service and Privacy Policy to continue.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters long.'); return; }
    setLoading(true);
    try {
      const res = await api.signup({ name, email, phone, password, acceptedTerms: true });
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Could not create account.');
    } finally { setLoading(false); }
  };

  const google = async (credential: string) => {
    setError('');
    try { onAuthenticated((await api.googleLogin(credential)).user); }
    catch (err: any) { setError(err.message || 'Google sign-in failed.'); }
  };

  return (
    <AuthFrame title="Create your account" subtitle="Start ordering numbers in minutes.">
      <GoogleButton onCredential={google} text="signup_with" />
      <form onSubmit={submit} noValidate className="space-y-4">
        {error && <Notice kind="error" text={error} />}
        <Field label="Full name" icon={UserIcon} value={name} onChange={setName} placeholder="Your name" required autoComplete="name" />
        <Field label="Email" icon={Mail} type="email" value={email} onChange={setEmail} placeholder="you@example.com" required autoComplete="email" />
        <Field label="Phone (optional)" icon={Phone} value={phone} onChange={setPhone} placeholder="+234..." autoComplete="tel" />
        <Field label="Password" icon={Lock} type="password" value={password} onChange={setPassword} placeholder="At least 8 characters" required autoComplete="new-password" />
        <label className="flex items-start gap-2.5 text-xs text-slate-400 leading-relaxed cursor-pointer">
          <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 w-4 h-4 accent-emerald-600 shrink-0" />
          <span>I agree to the <Link to="/terms" className="text-emerald-700 underline">Terms of Service</Link>, <Link to="/privacy" className="text-emerald-700 underline">Privacy Policy</Link> and <Link to="/refund-policy" className="text-emerald-700 underline">Refund Policy</Link>.</span>
        </label>
        <SubmitButton loading={loading}>Create account</SubmitButton>
      </form>
      <p className="mt-6 text-sm text-slate-400 text-center">
        Already registered? <Link to="/login" className="text-emerald-700 font-semibold hover:text-emerald-700">Sign in</Link>
      </p>
    </AuthFrame>
  );
};

// ------------------------------------------------------------ forgot
export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailOk(email)) { setError('Please enter a valid email address, like you@example.com.'); return; }
    setError(''); setLoading(true);
    try { setDone((await api.forgotPassword(email)).message); }
    catch (err: any) { setError(err.message || 'Something went wrong.'); }
    finally { setLoading(false); }
  };

  return (
    <AuthFrame title="Reset your password" subtitle="Enter your email and we will send you a secure reset link.">
      {done ? <Notice kind="success" text={done} /> : (
        <form onSubmit={submit} noValidate className="space-y-4">
          {error && <Notice kind="error" text={error} />}
          <Field label="Email" icon={Mail} type="email" value={email} onChange={setEmail} placeholder="you@example.com" required autoComplete="email" />
          <SubmitButton loading={loading}>Send reset link</SubmitButton>
        </form>
      )}
      <p className="mt-6 text-sm text-slate-400 text-center"><Link to="/login" className="text-emerald-700 font-semibold">Back to sign in</Link></p>
    </AuthFrame>
  );
};

// ------------------------------------------------------------ reset
export const ResetPasswordPage: React.FC = () => {
  const token = getQueryParam('token');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setError('Password must be at least 8 characters long.'); return; }
    setError(''); setLoading(true);
    try { await api.resetPassword(token, password); setOk(true); setTimeout(() => navigate('/login'), 2200); }
    catch (err: any) { setError(err.message || 'Could not reset password.'); }
    finally { setLoading(false); }
  };

  return (
    <AuthFrame title="Choose a new password" subtitle="Use at least 8 characters.">
      {!token ? <Notice kind="error" text="This reset link is incomplete. Please request a new one." /> : ok ? (
        <Notice kind="success" text="Password updated. Taking you to sign in..." />
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          {error && <Notice kind="error" text={error} />}
          <Field label="New password" icon={Lock} type="password" value={password} onChange={setPassword} placeholder="At least 8 characters" required autoComplete="new-password" />
          <SubmitButton loading={loading}>Update password</SubmitButton>
        </form>
      )}
    </AuthFrame>
  );
};

// ------------------------------------------------------------ verify email
export const VerifyEmailPage: React.FC = () => {
  const token = getQueryParam('token');
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) { setState('error'); setMessage('This verification link is incomplete.'); return; }
    api.verifyEmail(token)
      .then(() => setState('ok'))
      .catch(err => { setState('error'); setMessage(err.message || 'Verification failed.'); });
  }, [token]);

  return (
    <AuthFrame title="Email verification" subtitle="Confirming your address.">
      {state === 'loading' && <div className="flex items-center gap-2 text-slate-400 text-sm"><Loader2 className="w-4 h-4 animate-spin" /> Checking your link...</div>}
      {state === 'ok' && <Notice kind="success" text="Your email is confirmed. Thank you!" />}
      {state === 'error' && <Notice kind="error" text={message} />}
      <p className="mt-6 text-sm text-center"><Link to="/dashboard" className="text-emerald-700 font-semibold">Go to dashboard</Link></p>
    </AuthFrame>
  );
};
