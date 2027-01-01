import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Public browser configuration (safe for frontend; protected by PostgreSQL RLS)
// Override anytime via VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env or GitHub Actions Variables.
const DEFAULT_PUBLIC_SUPABASE_URL = 'https://vgduyrsjdmthroxnyshj.supabase.co';
const DEFAULT_PUBLIC_SUPABASE_KEY = 'sb_publishable_9JN_xbxXiag5HagbWKBqPA_i-wovUtf';

const envUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const envKey = String(
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env.VITE_SUPABASE_ANON_KEY ||
    ''
).trim();

const rawUrl = (envUrl || DEFAULT_PUBLIC_SUPABASE_URL)
  .trim()
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');
const rawKey = (envKey || DEFAULT_PUBLIC_SUPABASE_KEY).trim();

const looksValidUrl =
  rawUrl.startsWith('https://') &&
  !rawUrl.includes('YOUR_PROJECT_REF') &&
  rawUrl.includes('.supabase.');

const looksValidKey =
  rawKey.length >= 20 && !rawKey.includes('YOUR_SUPABASE_');

export const isSupabaseConfigured: boolean = looksValidUrl && looksValidKey;

export const supabaseUrl: string = rawUrl;

export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? rawUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? rawKey : 'placeholder-publishable-key',
  {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'cse-utility-supabase-auth',
    },
  }
);

/**
 * Computes the canonical redirect URL for GitHub Pages subpath (/cseutilitymgtlog/),
 * Cloudflare Pages (/), or preview environments without hardcoding localhost.
 */
export function getAppRedirectUrl(): string {
  if (typeof window === 'undefined') return '';
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${window.location.origin}${normalizedBase}`;
}

export class SupabaseConfigError extends Error {
  constructor() {
    super('SUPABASE_NOT_CONFIGURED');
    this.name = 'SupabaseConfigError';
  }
}

export function assertSupabaseConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new SupabaseConfigError();
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleDbError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (error instanceof SupabaseConfigError) {
    throw error;
  }
  const errObj = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : null;
  const code = errObj && 'code' in errObj ? String(errObj.code ?? '') : '';
  const message =
    error instanceof Error
      ? error.message
      : errObj && 'message' in errObj
        ? String(errObj.message)
        : String(error);

  console.error('Supabase Error:', JSON.stringify({ code, message, operationType, path }));
  const wrapped = new Error(message, { cause: error }) as Error & { code?: string };
  if (code) wrapped.code = code;
  throw wrapped;
}

export function getFriendlyAuthError(
  error: unknown,
  bn = false
): { title: string; description: string } {
  if (error instanceof SupabaseConfigError || (error instanceof Error && error.message === 'SUPABASE_NOT_CONFIGURED')) {
    return bn
      ? {
          title: 'Supabase কনফিগার করা হয়নি',
          description:
            'অনুগ্রহ করে VITE_SUPABASE_URL এবং VITE_SUPABASE_PUBLISHABLE_KEY সেট করুন (স্থানীয়ভাবে .env ফাইলে বা GitHub Secrets/Variables-এ)।',
        }
      : {
          title: 'Supabase not configured yet',
          description:
            'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your environment (.env or GitHub Actions variables/secrets).',
        };
  }

  const errObj = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : null;
  const raw = (
    error instanceof Error
      ? error.message
      : errObj && 'message' in errObj
        ? String(errObj.message)
        : String(error)
  ).toLowerCase();
  const code = (errObj && 'code' in errObj ? String(errObj.code ?? '') : '').toLowerCase();

  if (
    raw.includes('invalid login credentials') ||
    raw.includes('invalid email or password') ||
    code === 'invalid_credentials'
  ) {
    return bn
      ? {
          title: 'ইমেইল বা পাসওয়ার্ড ভুল',
          description: 'আপনার অফিস ইমেইল ও পাসওয়ার্ড যাচাই করে আবার চেষ্টা করুন, অথবা পাসওয়ার্ড রিসেট করুন।',
        }
      : {
          title: 'Invalid email or password',
          description: 'Check your office credentials and try again, or use Reset to recover access.',
        };
  }

  if (
    raw.includes('user already registered') ||
    raw.includes('already been registered') ||
    code === 'user_already_exists'
  ) {
    return bn
      ? {
          title: 'ইমেইলটি আগেই নিবন্ধিত',
          description: 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে। সাইন ইন ট্যাবে গিয়ে লগইন করুন।',
        }
      : {
          title: 'Email already registered',
          description: 'An account with this email already exists. Switch to Sign in to access your dashboard.',
        };
  }

  if (raw.includes('email not confirmed') || code === 'email_not_confirmed') {
    return bn
      ? {
          title: 'ইমেইল ভেরিফিকেশন বাকি আছে',
          description: 'আপনার ইনবক্স খুলে কনফার্মেশন লিংকে ক্লিক করুন, তারপর আবার সাইন ইন করুন।',
        }
      : {
          title: 'Email confirmation required',
          description: 'Open your inbox and click the confirmation link before signing in.',
        };
  }

  if (raw.includes('password should be at least') || raw.includes('weak password') || code === 'weak_password') {
    return bn
      ? {
          title: 'পাসওয়ার্ডটি দুর্বল',
          description: 'কমপক্ষে ৬ অক্ষরের (সংখ্যা ও অক্ষর মিলিয়ে ৮+ উত্তম) শক্তিশালী পাসওয়ার্ড দিন।',
        }
      : {
          title: 'Password is too weak',
          description: 'Choose a password with at least 6 characters (8+ with letters and numbers recommended).',
        };
  }

  if (raw.includes('invalid email') || raw.includes('unable to validate email')) {
    return bn
      ? {
          title: 'সঠিক ইমেইল দিন',
          description: 'একটি বৈধ ইমেইল ঠিকানা লিখুন, যেমন name@company.com।',
        }
      : {
          title: 'Invalid email address',
          description: 'Enter a valid email address such as name@company.com.',
        };
  }

  if (raw.includes('rate limit') || raw.includes('too many requests') || code === 'over_email_send_rate_limit') {
    return bn
      ? {
          title: 'অনেকবার চেষ্টা করা হয়েছে',
          description: 'নিরাপত্তার জন্য কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।',
        }
      : {
          title: 'Too many attempts',
          description: 'Please wait a few minutes before trying again.',
        };
  }

  if (raw.includes('provider is not enabled') || raw.includes('unsupported provider')) {
    return bn
      ? {
          title: 'Google সাইন ইন চালু নেই',
          description: 'Supabase Dashboard → Authentication → Providers → Google চালু করে আবার চেষ্টা করুন।',
        }
      : {
          title: 'Google sign-in failed',
          description: 'Enable the Google provider inside Supabase Dashboard → Authentication → Providers.',
        };
  }

  if (raw.includes('jwt expired') || raw.includes('session expired') || raw.includes('refresh_token')) {
    return bn
      ? {
          title: 'সেশনের মেয়াদ শেষ হয়েছে',
          description: 'নিরাপত্তার জন্য অনুগ্রহ করে আবার সাইন ইন করুন।',
        }
      : {
          title: 'Session expired',
          description: 'Please sign in again to continue securely.',
        };
  }

  if (raw.includes('failed to fetch') || raw.includes('networkerror') || raw.includes('network request failed')) {
    return bn
      ? {
          title: 'ইন্টারনেট সংযোগ সমস্যা',
          description: 'Supabase সার্ভারে সংযোগ করা যাচ্ছে না। আপনার ইন্টারনেট চেক করে আবার চেষ্টা করুন।',
        }
      : {
          title: 'Network error',
          description: 'Unable to reach Supabase. Check your internet connection and retry.',
        };
  }

  if (raw.includes('oauth') || raw.includes('access_denied')) {
    return bn
      ? {
          title: 'Google লগইন ব্যর্থ হয়েছে',
          description: 'Google অনুমোদন সম্পন্ন হয়নি। আবার চেষ্টা করুন।',
        }
      : {
          title: 'Google login failed',
          description: 'Google authorization was cancelled or could not be completed. Please try again.',
        };
  }

  if (raw.includes('recovery') || raw.includes('reset')) {
    return bn
      ? {
          title: 'পাসওয়ার্ড রিসেট ব্যর্থ',
          description: 'রিসেট লিংক পাঠানো বা পাসওয়ার্ড পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।',
        }
      : {
          title: 'Password reset failed',
          description: 'Could not complete password reset. Request a new reset link and try again.',
        };
  }

  return bn
    ? {
        title: 'অথেনটিকেশন ত্রুটি',
        description: error instanceof Error ? error.message : 'অপ্রত্যাশিত ত্রুটি ঘটেছে। আবার চেষ্টা করুন।',
      }
    : {
        title: 'Authentication error',
        description: error instanceof Error ? error.message : 'An unexpected authentication error occurred.',
      };
}

export function getFriendlyDbError(
  error: unknown,
  bn = false
): { title: string; description: string } {
  if (error instanceof SupabaseConfigError || (error instanceof Error && error.message === 'SUPABASE_NOT_CONFIGURED')) {
    return getFriendlyAuthError(error, bn);
  }

  const errObj = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : null;
  const code = String(errObj?.code ?? '').toLowerCase();
  const raw = (
    error instanceof Error
      ? error.message
      : errObj && 'message' in errObj
        ? String(errObj.message)
        : String(error)
  ).toLowerCase();

  if (code === '42501' || raw.includes('row-level security') || raw.includes('permission denied')) {
    return bn
      ? {
          title: 'অনুমতি নেই',
          description: 'আপনার বর্তমান রোলের এই কাজ করার অনুমতি নেই। Viewer শুধু দেখতে পারেন; Operator ডিলিট করতে পারবেন না।',
        }
      : {
          title: 'Permission denied',
          description: 'Your current role cannot perform this action. Viewers are read-only; Operators cannot delete records.',
        };
  }

  if (code === '23505' || raw.includes('duplicate key')) {
    return bn
      ? {
          title: 'তথ্য আগেই সংরক্ষিত আছে',
          description: 'একই তারিখ বা নামের রেকর্ড ইতোমধ্যে ডাটাবেজে আছে।',
        }
      : {
          title: 'Duplicate record',
          description: 'A record with this unique key already exists in the database.',
        };
  }

  if (code === '42p01' || raw.includes('does not exist')) {
    return bn
      ? {
          title: 'ডাটাবেজ টেবিল পাওয়া যায়নি',
          description: 'অনুগ্রহ করে Supabase SQL Editor-এ 001_initial_schema.sql এবং 002_rls_policies.sql রান করুন।',
        }
      : {
          title: 'Database table missing',
          description: 'Run supabase/migrations/001_initial_schema.sql and 002_rls_policies.sql in Supabase SQL Editor.',
        };
  }

  if (raw.includes('jwt expired') || raw.includes('pgrst301')) {
    return bn
      ? {
          title: 'সেশনের মেয়াদ শেষ',
          description: 'অনুগ্রহ করে আবার সাইন ইন করুন।',
        }
      : {
          title: 'Session expired',
          description: 'Please sign in again to continue.',
        };
  }

  if (raw.includes('failed to fetch') || raw.includes('network') || raw.includes('offline')) {
    return bn
      ? {
          title: 'সংযোগ বিচ্ছিন্ন',
          description: 'Supabase ডাটাবেজে পৌঁছানো যাচ্ছে না। নেটওয়ার্ক চেক করে আবার চেষ্টা করুন।',
        }
      : {
          title: 'Connection interrupted',
          description: 'Could not reach Supabase. Verify your network and try again.',
        };
  }

  return bn
    ? {
        title: 'ডাটাবেজ কাজ ব্যর্থ হয়েছে',
        description: 'অনুরোধ সম্পন্ন করা যায়নি। ইনপুট যাচাই করে আবার চেষ্টা করুন।',
      }
    : {
        title: 'Database action failed',
        description: 'Unable to complete the request. Verify your inputs and try again.',
      };
}

export function generateSafeId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}-${Date.now()}-${randomPart}`;
}

export function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
