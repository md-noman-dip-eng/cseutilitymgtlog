import { useEffect, useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  assertSupabaseConfigured,
  displayUserHandle,
  getFriendlyAuthError,
  getFriendlyDbError,
  isSupabaseConfigured,
  isValidUsername,
  normalizeUsername,
  supabase,
  usernameToLoginEmail,
} from '../lib/supabase';
import { registerUsernameAccount, submitAccessRequest } from '../lib/sumsService';
import type { AccessRequest } from '../data/sumsSchema';
import { useToast } from './ToastProvider';

type AuthMode = 'signin' | 'register';

interface SumsAuthProps {
  bn: boolean;
  dark: boolean;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  currentUser: User | null;
  bootstrapNeeded: boolean;
  migrationMissing: boolean;
  onRecheckDatabase: () => Promise<{ needed: boolean; migrationMissing: boolean }>;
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
  bootstrapNeeded,
  migrationMissing,
  onRecheckDatabase,
  pendingRequest,
  isSuspended,
  onRefreshSession,
  onRequestSubmitted,
}: SumsAuthProps) {
  const { notify } = useToast();
  const [mode, setMode] = useState<AuthMode>(bootstrapNeeded ? 'register' : 'signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('Substation Operations');
  const [reason, setReason] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checkingDb, setCheckingDb] = useState(false);
  const [sqlText, setSqlText] = useState<string>('');
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [loadingSql, setLoadingSql] = useState(false);
  const [msg, setMsg] = useState<{ type: 'error' | 'success'; title: string; desc?: string } | null>(null);

  useEffect(() => {
    if (bootstrapNeeded) {
      setMode('register');
    }
  }, [bootstrapNeeded]);

  const loadSetupSql = async (): Promise<string> => {
    if (sqlText) return sqlText;
    setLoadingSql(true);
    try {
      const mod = await import('../../supabase/setup_all.sql?raw');
      const content = mod.default;
      setSqlText(content);
      return content;
    } finally {
      setLoadingSql(false);
    }
  };

  const handleCopySql = async () => {
    try {
      const content = await loadSetupSql();
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(content);
        setCopiedSql(true);
        notify(
          'success',
          bn ? 'SQL কোড কপি হয়েছে!' : 'SQL copied!',
          bn
            ? 'এখন Supabase SQL Editor খুলে Paste (Ctrl+V) করে Run দিন।'
            : 'Now open Supabase SQL Editor, paste (Ctrl+V), and click Run.'
        );
        window.setTimeout(() => setCopiedSql(false), 3000);
      } else {
        setShowSql(true);
        notify(
          'info',
          bn ? 'নিচের বক্স থেকে কপি করুন' : 'Select & copy from box below',
          bn ? 'বক্সে ক্লিক করে Ctrl+A ও Ctrl+C চাপুন।' : 'Click inside the SQL box and press Ctrl+A then Ctrl+C.'
        );
      }
    } catch {
      try {
        await loadSetupSql();
      } catch {
        // ignore secondary error
      }
      setShowSql(true);
      notify(
        'info',
        bn ? 'নিচের বক্স থেকে কপি করুন' : 'Copy manually below',
        bn ? 'ব্রাউজার অটো-কপি ব্লক করেছে। বক্সে ক্লিক করে Ctrl+A ও Ctrl+C চাপুন।' : 'Auto-copy was blocked. Click inside the box, press Ctrl+A then Ctrl+C.'
      );
    }
  };

  const handleToggleSql = async () => {
    if (!showSql) {
      await loadSetupSql();
    }
    setShowSql((v) => !v);
  };

  const handleRecheckDb = async () => {
    setCheckingDb(true);
    setMsg(null);
    try {
      const res = await onRecheckDatabase();
      if (res.migrationMissing) {
        notify(
          'error',
          bn ? 'SQL সেটআপ এখনো পাওয়া যায়নি' : 'SQL setup not detected yet',
          bn
            ? 'প্রথমে "SQL কপি করুন" চেপে SQL Editor-এ পেস্ট ও Run করুন, তারপর আবার চেক করুন।'
            : 'First copy the SQL, paste & Run it in Supabase SQL Editor, then click Check again.'
        );
      } else {
        notify(
          'success',
          bn ? 'ডাটাবেজ সংযুক্ত হয়েছে!' : 'Database ready!',
          res.needed
            ? bn
              ? 'এখন প্রথম Admin ইউজারনেম ও পাসওয়ার্ড তৈরি করুন।'
              : 'You can now create the first Admin username & password.'
            : bn
              ? 'আপনি এখন ইউজারনেম ও পাসওয়ার্ড দিয়ে সাইন ইন করতে পারবেন।'
              : 'You can now sign in with your username and password.'
        );
        if (res.needed) setMode('register');
      }
    } finally {
      setCheckingDb(false);
    }
  };

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (migrationMissing) {
      const title = bn ? 'Supabase SQL সেটআপ বাকি আছে' : 'Supabase SQL setup required';
      const desc = bn
        ? 'প্রথমে Supabase SQL Editor-এ supabase/setup_all.sql রান করে "আবার চেক করুন" বাটনে চাপ দিন।'
        : 'First run supabase/setup_all.sql in Supabase SQL Editor, then click "Check again".';
      setMsg({ type: 'error', title, desc });
      notify('error', title, desc);
      return;
    }
    const cleanedInput = username.trim().toLowerCase().replace(/^@+/, '');
    if (!cleanedInput) {
      setMsg({
        type: 'error',
        title: bn ? 'ইউজারনেম লিখুন' : 'Username required',
        desc: bn ? 'লগইন করতে আপনার ইউজারনেম লিখুন।' : 'Enter your username to sign in.',
      });
      return;
    }
    setBusy(true);
    try {
      assertSupabaseConfigured();
      const loginEmail = usernameToLoginEmail(cleanedInput);
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password,
      });
      if (error) throw error;
      notify(
        'success',
        bn ? 'সাইন ইন সফল' : 'Signed in',
        bn ? 'আপনার অনুমতি যাচাই করা হচ্ছে...' : 'Checking your access permissions...'
      );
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
    if (migrationMissing) {
      const title = bn ? 'Supabase SQL সেটআপ বাকি আছে' : 'Supabase SQL setup required';
      const desc = bn
        ? 'প্রথমে Supabase SQL Editor-এ supabase/setup_all.sql রান করে "আবার চেক করুন" বাটনে চাপ দিন।'
        : 'First run supabase/setup_all.sql in Supabase SQL Editor, then click "Check again".';
      setMsg({ type: 'error', title, desc });
      notify('error', title, desc);
      return;
    }

    const cleanedUsername = normalizeUsername(username);
    if (!isValidUsername(cleanedUsername)) {
      setMsg({
        type: 'error',
        title: bn ? 'সঠিক ইউজারনেম দিন' : 'Invalid username format',
        desc: bn
          ? '৩-৪০ অক্ষরের মধ্যে ইংরেজি ছোট হাতের অক্ষর, সংখ্যা, ডট (.), আন্ডারস্কোর (_) বা হাইফেন (-) ব্যবহার করুন।'
          : 'Use 3-40 characters with letters, numbers, dots (.), underscores (_), or hyphens (-).',
      });
      return;
    }
    if (name.trim().length < 2) {
      setMsg({
        type: 'error',
        title: bn ? 'নাম প্রয়োজন' : 'Full name required',
        desc: bn ? 'অন্তত ২ অক্ষরের পুরো নাম লিখুন।' : 'Enter at least 2 characters.',
      });
      return;
    }
    if (password.length < 6) {
      setMsg({
        type: 'error',
        title: bn ? 'পাসওয়ার্ডটি ছোট' : 'Password too short',
        desc: bn ? 'কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' : 'Password must be at least 6 characters.',
      });
      return;
    }

    setBusy(true);
    try {
      assertSupabaseConfigured();
      const result = await registerUsernameAccount({
        username: cleanedUsername,
        password,
        displayName: name.trim(),
        department: department.trim() || 'Substation Operations',
        reason: reason.trim(),
      });

      const loginEmail = usernameToLoginEmail(cleanedUsername);
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password,
      });
      if (signInErr) throw signInErr;

      if (result.status === 'admin_created') {
        notify(
          'success',
          bn ? 'Admin অ্যাকাউন্ট তৈরি হয়েছে!' : 'Admin account created!',
          bn ? `@${result.username} এখন সিস্টেম অ্যাডমিন।` : `@${result.username} is now active as Admin.`
        );
      } else {
        notify(
          'info',
          bn ? 'অনুরোধ জমা হয়েছে' : 'Account request submitted',
          bn
            ? 'Admin অনুমোদন দিলে আপনি সাথে সাথে ড্যাশবোর্ডে ঢুকতে পারবেন।'
            : 'Once an Admin approves your username, you can enter the dashboard.'
        );
      }
    } catch (error) {
      const errCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '').toLowerCase()
          : '';
      if (errCode === 'pgrst202' || errCode === '42p01') {
        await onRecheckDatabase();
      }
      const f = getFriendlyAuthError(error, bn);
      setMsg({ type: 'error', title: f.title, desc: f.description });
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const handleCheckStatus = async () => {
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

  const handleAccessReq = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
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
        email: currentUser.email || '',
        displayName: name.trim() || metaName || displayUserHandle({ email: currentUser.email }).replace(/^@/, ''),
        department,
        reason,
      });
      onRequestSubmitted(req);
      notify(
        'success',
        bn ? 'অনুরোধ জমা হয়েছে' : 'Access request submitted',
        bn ? 'Admin অনুমোদন দিলে আপনি লগইন করতে পারবেন।' : 'A CSE Admin will review your request.'
      );
    } catch (error) {
      const f = getFriendlyDbError(error, bn);
      notify('error', f.title, f.description);
    } finally {
      setBusy(false);
    }
  };

  const currentHandle = currentUser
    ? displayUserHandle({
        username:
          typeof currentUser.user_metadata?.username === 'string'
            ? currentUser.user_metadata.username
            : pendingRequest?.username ?? null,
        email: currentUser.email,
      })
    : '';

  const renderGate = () => {
    if (!currentUser) return null;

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
                ? bn ? 'Admin অনুমোদনের অপেক্ষায়' : 'Waiting for Admin approval'
                : bn ? 'অনুমোদন প্রয়োজন' : 'Admin approval required'}
            </h2>
            <p className="text-sm opacity-80 mt-1">
              {bn
                ? 'কোনো ইমেইল ভেরিফিকেশন লাগবে না। আপনার ইউজারনেমটি Admin অনুমোদন করলেই আপনি সাথে সাথে ড্যাশবোর্ডে প্রবেশ করতে পারবেন।'
                : 'No email verification needed. As soon as an Admin approves your username and assigns a role, you can enter the dashboard.'}
            </p>
          </div>
        </div>

        <p className="text-xs font-mono p-2.5 rounded-lg border border-[#91b7ae]/60">
          {currentHandle}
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
          onClick={handleCheckStatus}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-[#91b7ae] text-sm cursor-pointer hover:bg-[#00a66d] hover:text-white transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
          {bn ? 'অনুমোদন চেক করুন' : 'Check approval status'}
        </button>
        <button
          type="button"
          onClick={() => void supabase.auth.signOut()}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 text-xs opacity-75 hover:opacity-100 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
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

          {isSupabaseConfigured && migrationMissing && !currentUser && (
            <div
              role="alert"
              className="mb-4 p-4 rounded-xl text-xs bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-100 border border-amber-300 dark:border-amber-700 space-y-3"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
                <div className="space-y-1">
                  <p className="font-semibold text-sm">
                    {bn ? 'একবার Supabase ডাটাবেজ চালু করুন' : 'One-time Supabase SQL setup'}
                  </p>
                  <p className="leading-relaxed opacity-90">
                    {bn
                      ? 'প্রথম Admin আইডি তৈরির আগে আপনার Supabase প্রজেক্টে নিচের SQL কোডটি একবার Run করতে হবে:'
                      : 'Before creating your first Admin account, run this SQL once in your Supabase project:'}
                  </p>
                  <ol className="list-decimal list-inside space-y-0.5 leading-relaxed pt-0.5">
                    <li>{bn ? 'নিচের "SQL কপি করুন" বাটনে চাপ দিন।' : 'Click "Copy SQL" below.'}</li>
                    <li>{bn ? '"SQL Editor খুলুন" বাটনে ক্লিক করুন।' : 'Click "Open SQL Editor".'}</li>
                    <li>{bn ? 'নতুন ঘরে পেস্ট (Ctrl+V) করে সবুজ Run বাটনে চাপ দিন।' : 'Paste (Ctrl+V) and click the green Run button.'}</li>
                    <li>{bn ? 'এখানে ফিরে "আবার চেক করুন" চাপুন।' : 'Return here and click "Check again".'}</li>
                  </ol>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loadingSql}
                  onClick={() => void handleCopySql()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#00a66d] hover:bg-[#008f5d] text-white font-medium cursor-pointer transition-colors disabled:opacity-60"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSql
                    ? bn ? 'কপি হয়েছে!' : 'Copied!'
                    : loadingSql
                      ? bn ? 'লোড হচ্ছে...' : 'Loading...'
                      : bn ? 'SQL কপি করুন' : 'Copy SQL'}
                </button>

                <a
                  href="https://supabase.com/dashboard/project/vgduyrsjdmthroxnyshj/sql/new"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-amber-700 hover:bg-amber-800 text-white font-medium transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {bn ? 'SQL Editor খুলুন' : 'Open SQL Editor'}
                </a>

                <button
                  type="button"
                  disabled={checkingDb}
                  onClick={() => void handleRecheckDb()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-amber-700/60 hover:bg-amber-700/10 font-medium cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingDb ? 'animate-spin' : ''}`} />
                  {checkingDb
                    ? bn ? 'চেক হচ্ছে...' : 'Checking...'
                    : bn ? 'আবার চেক করুন' : 'Check again'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleSql()}
                  className="px-2 py-1.5 underline opacity-80 hover:opacity-100 cursor-pointer"
                >
                  {showSql
                    ? bn ? 'SQL লুকান' : 'Hide SQL'
                    : bn ? 'SQL দেখুন' : 'Show SQL'}
                </button>
              </div>

              {showSql && (
                <textarea
                  readOnly
                  value={sqlText}
                  onFocus={(e) => e.currentTarget.select()}
                  rows={8}
                  aria-label="Supabase setup SQL"
                  className="w-full p-2 rounded-md border border-amber-400/70 bg-white/85 dark:bg-black/40 text-[10px] font-mono leading-snug text-slate-800 dark:text-slate-100"
                />
              )}
            </div>
          )}

          {currentUser ? (
            renderGate()
          ) : (
            <div className="space-y-4">
              {bootstrapNeeded && (
                <div className="flex items-start gap-2.5 p-3 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      {bn ? 'প্রথম Admin অ্যাকাউন্ট তৈরি করুন' : 'Create the first Admin account'}
                    </p>
                    <p className="mt-0.5 leading-relaxed">
                      {bn
                        ? 'এখনো কোনো Admin নেই। আপনার পছন্দের ইউজারনেম ও পাসওয়ার্ড দিয়ে অ্যাকাউন্ট খুললেই সেটি সরাসরি Admin হবে — কোনো ইমেইল ভেরিফিকেশন লাগবে না।'
                        : 'No Admin exists yet. The first Username & Password created here becomes active Admin immediately — no email verification required.'}
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#063b35]/10 dark:bg-black/25">
                {(['signin', 'register'] as AuthMode[]).map((m) => (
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
                      : bootstrapNeeded
                        ? bn ? 'Admin তৈরি করুন' : 'Create Admin'
                        : bn ? 'নতুন অ্যাকাউন্ট' : 'Request access'}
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

              <form onSubmit={mode === 'signin' ? handleSignIn : handleRegister} className="space-y-3">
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

                <div className="space-y-1">
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={
                      mode === 'signin'
                        ? bn ? 'ইউজারনেম (যেমন: admin)' : 'Username (e.g. admin)'
                        : bn ? 'নতুন ইউজারনেম (যেমন: rahim.ops)' : 'Choose username (e.g. rahim.ops)'
                    }
                    className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
                  />
                  {mode === 'register' && (
                    <p className="text-[11px] opacity-65 px-0.5">
                      {bn
                        ? 'শুধু ছোট হাতের ইংরেজি অক্ষর, সংখ্যা, ডট (.), আন্ডারস্কোর (_) বা হাইফেন (-) — ৩ থেকে ৪০ অক্ষর।'
                        : '3-40 chars: letters, numbers, dot (.), underscore (_), or hyphen (-).'}
                    </p>
                  )}
                </div>

                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={bn ? 'পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'Password (min 6 characters)'}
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

                {mode === 'register' && !bootstrapNeeded && (
                  <>
                    <input
                      type="text"
                      maxLength={60}
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      placeholder={bn ? 'বিভাগ (যেমন: Substation Operations)' : 'Department'}
                      className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
                    />
                    <input
                      type="text"
                      maxLength={300}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder={bn ? 'পদবি বা শিফট (ঐচ্ছিক)' : 'Role or shift (optional)'}
                      className="w-full p-2.5 rounded-lg border border-[#91b7ae] bg-transparent text-sm"
                    />
                  </>
                )}

                <button
                  type="submit"
                  disabled={busy || migrationMissing}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#00a66d] hover:bg-[#008f5d] text-white font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {mode === 'register' && <UserPlus className="w-4 h-4" />}
                  {busy
                    ? bn ? 'অপেক্ষা করুন...' : 'Please wait...'
                    : mode === 'signin'
                      ? bn ? 'সাইন ইন করুন' : 'Sign in'
                      : bootstrapNeeded
                        ? bn ? 'Admin অ্যাকাউন্ট তৈরি করুন' : 'Create Admin account'
                        : bn ? 'অ্যাকাউন্ট তৈরি ও অনুরোধ পাঠান' : 'Create account & request access'}
                </button>
              </form>

              <p className="text-[11px] opacity-65 text-center pt-1 leading-relaxed">
                {bn
                  ? 'কোনো ইমেইল ভেরিফিকেশন নেই · ইউজারনেম ও পাসওয়ার্ড সরাসরি Admin দ্বারা নিয়ন্ত্রিত'
                  : 'No email verification required · Accounts & permissions are managed directly by Admin'}
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
