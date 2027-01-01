import { useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Lock, LogOut, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  assertSupabaseConfigured,
  getAppRedirectUrl,
  getFriendlyAuthError,
  getFriendlyDbError,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import { submitAccessRequest } from '../lib/sumsService';
import type { AccessRequest } from '../data/sumsSchema';
import { useToast } from './ToastProvider';

type AuthMode = 'signin' | 'register' | 'reset';

interface SumsAuthProps {
  bn: boolean;
  dark: boolean;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  currentUser: User | null;
  isRecoveryMode: boolean;
  onClearRecovery: () => void;
  pendingRequest: AccessRequest | null;
  isSuspended: boolean;
  onRefreshSession: () => Promise<void>;
  onRequestSubmitted: (req: AccessRequest) => void;
}

export function SumsAuth({
  bn,
  dark,
  onToggleLang,
  onToggleTheme,
  currentUser,
  isRecoveryMode,
  onClearRecovery,
  pendingRequest,
  isSuspended,
  onRefreshSession,
  onRequestSubmitted,
}: SumsAuthProps) {
  const { notify } = useToast();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('Substation Operations');
  const [reason, setReason] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'error' | 'success'; title: string; desc?: string } | null>(null);

  const isEmailConfirmed = Boolean(currentUser?.email_confirmed_at);

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      assertSupabaseConfigured();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      notify('success', bn ? 'সাইন ইন সফল' : 'Signed in', bn ? 'আপনার অনুমতি যাচাই করা হচ্ছে...' : 'Checking your access permissions...');
    } catch (error) {
      const f = getFriendlyAuthError(error, bn);
      setMsg({ type: 'error', title: f.title, desc: f.description });
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (name.trim().length < 2) {
      setMsg({
        type: 'error',
        title: bn ? 'নাম প্রয়োজন' : 'Full name required',
        desc: bn ? 'অন্তত ২ অক্ষরের নাম লিখুন।' : 'Enter at least 2 characters.',
      });
      return;
    }
    setBusy(true);
    try {
      assertSupabaseConfigured();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: getAppRedirectUrl(),
          data: {
            full_name: name.trim(),
            display_name: name.trim(),
            department: department.trim() || 'Substation Operations',
          },
        },
      });
      if (error) throw error;

      if (data.session) {
        notify('success', bn ? 'অ্যাকাউন্ট তৈরি সফল' : 'Account created', bn ? 'আপনার অনুমতি যাচাই করা হচ্ছে...' : 'Checking your access permissions...');
      } else {
        const desc = bn
          ? `${email.trim()} ঠিকানায় কনফার্মেশন ইমেইল পাঠানো হয়েছে। ইনবক্স খুলে লিংকে ক্লিক করুন।`
          : `Confirmation link sent to ${email.trim()}. Open your inbox and verify before signing in.`;
        setMsg({ type: 'success', title: bn ? 'ভেরিফিকেশন ইমেইল পাঠানো হয়েছে' : 'Verification email sent', desc });
        notify('info', bn ? 'ভেরিফিকেশন ইমেইল পাঠানো হয়েছে' : 'Verification email sent', desc);
      }
    } catch (error) {
      const f = getFriendlyAuthError(error, bn);
      setMsg({ type: 'error', title: f.title, desc: f.description });
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!email.trim()) {
      setMsg({
        type: 'error',
        title: bn ? 'ইমেইল লিখুন' : 'Email required',
        desc: bn ? 'রিসেট লিংক পাঠাতে আপনার ইমেইল দিন।' : 'Enter your registered email address.',
      });
      return;
    }
    setBusy(true);
    try {
      assertSupabaseConfigured();
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: getAppRedirectUrl(),
      });
      if (error) throw error;
      const desc = bn
        ? `${email.trim()} ঠিকানায় পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। ইনবক্স চেক করুন।`
        : `Password reset link sent to ${email.trim()}. Check your inbox.`;
      setMsg({ type: 'success', title: bn ? 'ইমেইল পাঠানো হয়েছে' : 'Reset email sent', desc });
      notify('success', bn ? 'রিসেট লিংক পাঠানো হয়েছে' : 'Reset email sent', desc);
    } catch (error) {
      const f = getFriendlyAuthError(error, bn);
      setMsg({ type: 'error', title: f.title, desc: f.description });
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePassword = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (password.length < 6) {
      setMsg({
        type: 'error',
        title: bn ? 'পাসওয়ার্ডটি দুর্বল' : 'Password is too weak',
        desc: bn ? 'কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' : 'Enter at least 6 characters.',
      });
      return;
    }
    if (password !== confirmPassword) {
      setMsg({
        type: 'error',
        title: bn ? 'পাসওয়ার্ড মেলেনি' : 'Passwords do not match',
        desc: bn ? 'দুই ঘরে একই নতুন পাসওয়ার্ড লিখুন।' : 'Enter the same new password in both fields.',
      });
      return;
    }
    setBusy(true);
    try {
      assertSupabaseConfigured();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setPassword('');
      setConfirmPassword('');
      onClearRecovery();
      await onRefreshSession();
      notify('success', bn ? 'পাসওয়ার্ড পরিবর্তন সফল' : 'Password updated', bn ? 'আপনার নতুন পাসওয়ার্ড সংরক্ষিত হয়েছে।' : 'Your new password has been saved.');
    } catch (error) {
      const f = getFriendlyAuthError(error, bn);
      setMsg({ type: 'error', title: f.title, desc: f.description });
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setMsg(null);
    setBusy(true);
    try {
      assertSupabaseConfigured();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getAppRedirectUrl(),
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (error) throw error;
    } catch (error) {
      const f = getFriendlyAuthError(error, bn);
      setMsg({ type: 'error', title: f.title, desc: f.description });
      notify('error', f.title, f.description);
      setBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!currentUser) return;
    setBusy(true);
    try {
      assertSupabaseConfigured();
      await supabase.auth.refreshSession();
      await onRefreshSession();
    } catch (error) {
      const f = getFriendlyAuthError(error, bn);
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (!currentUser?.email) return;
    setBusy(true);
    try {
      assertSupabaseConfigured();
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: currentUser.email,
        options: {
          emailRedirectTo: getAppRedirectUrl(),
        },
      });
      if (error) throw error;
      notify('success', bn ? 'ভেরিফিকেশন ইমেইল আবার পাঠানো হয়েছে' : 'Verification email resent');
    } catch (error) {
      const f = getFriendlyAuthError(error, bn);
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const handleAccessReq = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser?.email) return;
    setBusy(true);
    try {
      const metaName =
        typeof currentUser.user_metadata?.full_name === 'string'
          ? currentUser.user_metadata.full_name
          : typeof currentUser.user_metadata?.display_name === 'string'
            ? currentUser.user_metadata.display_name
            : '';
      const req = await submitAccessRequest({
        uid: currentUser.id,
        email: currentUser.email,
        displayName: name.trim() || metaName || currentUser.email.split('@')[0],
        department,
        reason,
      });
      onRequestSubmitted(req);
      notify('success', bn ? 'অনুরোধ জমা হয়েছে' : 'Access request submitted', bn ? 'Admin অনুমোদন দিলে আপনি লগইন করতে পারবেন।' : 'A CSE Admin will review your request.');
    } catch (error) {
      const f = getFriendlyDbError(error, bn);
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const renderGate = () => {
    if (!currentUser) return null;

    if (isRecoveryMode) {
      return (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <KeyRound className="w-6 h-6 text-[#00a66d] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xl font-semibold">{bn ? 'নতুন পাসওয়ার্ড সেট করুন' : 'Set a new password'}</h2>
              <p className="text-sm opacity-80 mt-1">
                {bn
                  ? `${currentUser.email} অ্যাকাউন্টের জন্য নতুন পাসওয়ার্ড লিখুন।`
                  : `Enter a new password for ${currentUser.email}.`}
              </p>
            </div>
          </div>

          {msg && (
            <div
              role="alert"
              className={`flex items-start gap-2 p-3 rounded-lg text-xs ${
                msg.type === 'error'
                  ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">{msg.title}</p>
                {msg.desc && <p className="mt-0.5 leading-relaxed">{msg.desc}</p>}
              </div>
            </div>
          )}

          <form onSubmit={handleUpdatePassword} className="space-y-3">
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={bn ? 'নতুন পাসওয়ার্ড' : 'New password'}
                className="w-full p-2.5 pr-10 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPass((p) => !p)}
                aria-label="Toggle password visibility"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <input
              type={showPass ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder={bn ? 'পাসওয়ার্ড নিশ্চিত করুন' : 'Confirm new password'}
              className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white font-medium cursor-pointer disabled:opacity-60"
            >
              {busy ? (bn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : (bn ? 'পাসওয়ার্ড আপডেট করুন' : 'Update password')}
            </button>
          </form>
        </div>
      );
    }

    if (!isEmailConfirmed) {
      return (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <Mail className="w-6 h-6 text-[#00a66d] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xl font-semibold">{bn ? 'ইমেইল ভেরিফাই করুন' : 'Verify your email'}</h2>
              <p className="text-sm opacity-80 mt-1">
                {bn
                  ? `${currentUser.email} ঠিকানায় পাঠানো লিংকে ক্লিক করে তারপর নিচের বাটনে চাপ দিন।`
                  : `Click the confirmation link sent to ${currentUser.email}, then click below.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleCheckVerified}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white font-medium cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            {bn ? 'আমি ভেরিফাই করেছি' : 'I have verified my email'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleResend}
            className="w-full py-2 px-4 rounded-lg border border-[#91b7ae] text-sm cursor-pointer hover:bg-[#00a66d] hover:text-white transition-colors"
          >
            {bn ? 'আবার লিংক পাঠান' : 'Resend confirmation email'}
          </button>
          <button
            type="button"
            onClick={() => void supabase.auth.signOut()}
            className="w-full flex items-center justify-center gap-1.5 py-2 text-xs opacity-75 hover:opacity-100 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            {bn ? 'লগআউট' : 'Logout'}
          </button>
        </div>
      );
    }

    if (isSuspended) {
      return (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xl font-semibold">{bn ? 'অ্যাকাউন্ট স্থগিত' : 'Account suspended'}</h2>
              <p className="text-sm opacity-80 mt-1">
                {bn
                  ? 'আপনার অ্যাকাউন্ট Admin কর্তৃক স্থগিত করা হয়েছে। অনুগ্রহ করে অফিস অ্যাডমিনের সাথে যোগাযোগ করুন।'
                  : 'Your CSE Utility Log Management account has been suspended by an administrator.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void supabase.auth.signOut()}
            className="w-full py-2.5 px-4 rounded-lg bg-[#063b35] text-white font-medium cursor-pointer"
          >
            {bn ? 'লগআউট' : 'Logout'}
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <Lock className="w-6 h-6 text-[#00a66d] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-xl font-semibold">
              {pendingRequest
                ? bn ? 'অনুমোদনের অপেক্ষায়' : 'Access request pending'
                : bn ? 'অনুমোদন প্রয়োজন' : 'Admin approval required'}
            </h2>
            <p className="text-sm opacity-80 mt-1">
              {bn
                ? 'অননুমোদিত রেজিস্ট্রেশন বন্ধ আছে। অফিসের ডেটা দেখতে Admin-এর অনুমোদন লাগবে।'
                : 'Unauthorized self-registration is blocked. Only approved office staff can view CSE Utility Log Management records.'}
            </p>
          </div>
        </div>

        <p className="text-xs font-mono p-2.5 rounded-lg border border-[#91b7ae]/60">
          {currentUser.email}
          {pendingRequest && ` · ${pendingRequest.status}`}
        </p>

        {!pendingRequest && (
          <form onSubmit={handleAccessReq} className="space-y-3">
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={bn ? 'আপনার পুরো নাম' : 'Full name'}
              className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
            />
            <input
              type="text"
              maxLength={60}
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder={bn ? 'বিভাগ' : 'Department'}
              className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
            />
            <textarea
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={bn ? 'কেন অ্যাক্সেস প্রয়োজন...' : 'Reason or shift role...'}
              className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white font-medium cursor-pointer"
            >
              {bn ? 'অনুমোদনের অনুরোধ পাঠান' : 'Submit access request'}
            </button>
          </form>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={handleCheckVerified}
          className="w-full py-2 px-4 rounded-lg border border-[#91b7ae] text-sm cursor-pointer hover:bg-[#00a66d] hover:text-white transition-colors"
        >
          {bn ? 'অনুমোদন চেক করুন' : 'Check approval status'}
        </button>
        <button
          type="button"
          onClick={() => void supabase.auth.signOut()}
          className="w-full py-1.5 text-xs opacity-75 hover:opacity-100 cursor-pointer"
        >
          {bn ? 'লগআউট' : 'Logout'}
        </button>
      </div>
    );
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-5">
      <div className="fixed top-4 right-4 flex gap-2">
        <button
          type="button"
          onClick={onToggleLang}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#91b7ae] bg-white/80 dark:bg-[#102d35]/90 cursor-pointer hover:bg-[#00a66d] hover:text-white transition-colors"
        >
          {bn ? 'English' : 'বাংলা'}
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#91b7ae] bg-white/80 dark:bg-[#102d35]/90 cursor-pointer hover:bg-[#00a66d] hover:text-white transition-colors"
        >
          {dark ? '☀' : '◐'}
        </button>
      </div>

      <section className="sums-glass w-full max-w-lg rounded-[18px] overflow-hidden">
        <div className="w-full bg-[#05402e] border-b border-[#8dc63f]/40">
          <img
            src={`${import.meta.env.BASE_URL}assets/aistudio/file_00000000d06491f58fa8db6db83a1d64_d4e1238e.png`}
            alt="Chittagong Stock Exchange"
            className="w-full h-auto block object-contain"
          />
          <div className="px-5 py-2.5 text-white bg-[#05402e]">
            <h1 className="text-base sm:text-lg font-bold tracking-tight leading-snug">
              CSE Utility Log Management
            </h1>
            <p className="text-[11px] text-white/85">
              {bn
                ? 'চট্টগ্রাম স্টক এক্সচেঞ্জ · ইউটিলিটি ও সাবস্টেশন লগ সিস্টেম'
                : 'Chittagong Stock Exchange · Substation & Utility Logs'}
            </p>
          </div>
        </div>

        <div className="p-6 sm:p-7">
          {!isSupabaseConfigured && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 p-3 rounded-lg text-xs bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {bn ? 'Supabase সংযোগ তথ্য এখনো যোগ করা হয়নি' : 'Supabase configuration required'}
                </p>
                <p className="mt-0.5 leading-relaxed">
                  {bn
                    ? 'লগইন চালু করতে .env অথবা GitHub Actions Variables/Secrets-এ VITE_SUPABASE_URL এবং VITE_SUPABASE_PUBLISHABLE_KEY যুক্ত করুন।'
                    : 'Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env or GitHub Actions Variables/Secrets to enable login.'}
                </p>
              </div>
            </div>
          )}

          {currentUser ? (
            renderGate()
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#063b35]/10 dark:bg-black/25">
                {(['signin', 'register', 'reset'] as AuthMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMode(m);
                      setMsg(null);
                    }}
                    className={`py-2 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                      mode === m ? 'bg-[#00a66d] text-white' : 'opacity-80 hover:opacity-100'
                    }`}
                  >
                    {m === 'signin'
                      ? bn ? 'সাইন ইন' : 'Sign in'
                      : m === 'register'
                        ? bn ? 'রেজিস্টার' : 'Register'
                        : bn ? 'রিসেট' : 'Reset'}
                  </button>
                ))}
              </div>

              {msg && (
                <div
                  role="alert"
                  className={`flex items-start gap-2 p-3 rounded-lg text-xs ${
                    msg.type === 'error'
                      ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900'
                      : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                  }`}
                >
                  {msg.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-semibold">{msg.title}</p>
                    {msg.desc && <p className="mt-0.5 leading-relaxed">{msg.desc}</p>}
                  </div>
                </div>
              )}

              <form
                onSubmit={mode === 'signin' ? handleSignIn : mode === 'register' ? handleRegister : handleReset}
                className="space-y-3"
              >
                {mode === 'register' && (
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={bn ? 'পুরো নাম' : 'Full name'}
                    className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
                  />
                )}
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={bn ? 'ইমেইল' : 'Email'}
                  className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
                />
                {mode !== 'reset' && (
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={bn ? 'পাসওয়ার্ড' : 'Password'}
                      className="w-full p-2.5 pr-10 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      aria-label="Toggle password visibility"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white font-medium transition-colors cursor-pointer disabled:opacity-60"
                >
                  {busy
                    ? bn ? 'অপেক্ষা করুন...' : 'Please wait...'
                    : mode === 'signin'
                      ? bn ? 'সাইন ইন' : 'Sign in'
                      : mode === 'register'
                        ? bn ? 'অ্যাকাউন্ট খুলুন' : 'Create account'
                        : bn ? 'রিসেট লিংক পাঠান' : 'Reset password'}
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#91b7ae]/50" />
                <span className="px-3 text-xs opacity-65">{bn ? 'অথবা' : 'or'}</span>
                <div className="flex-grow border-t border-[#91b7ae]/50" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="w-full py-2.5 px-4 rounded-lg border border-[#91b7ae] text-sm font-medium flex items-center justify-center gap-2 hover:bg-[#00a66d] hover:text-white hover:border-[#00a66d] transition-colors cursor-pointer disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                {bn ? 'Google দিয়ে সাইন ইন' : 'Sign in with Google'}
              </button>

              <p className="text-[11px] opacity-65 text-center pt-1">
                {bn
                  ? 'Supabase Authentication ও Row Level Security দ্বারা সুরক্ষিত'
                  : 'Secured with Supabase Authentication & Row Level Security'}
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
