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
export const supabasePublishableKey: string = rawKey;

/**
 * Checks whether Google OAuth is enabled in Supabase Auth before redirecting,
 * preventing the browser from landing on a raw JSON 400 page when disabled.
 */
export async function isGoogleAuthEnabled(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: supabasePublishableKey },
    });
    if (!res.ok) return true; // let standard OAuth surface server error
    const data = (await res.json()) as { external?: { google?: boolean } };
    return data.external?.google !== false;
  } catch {
    return true;
  }
}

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

export const INTERNAL_AUTH_DOMAIN = 'cseutility.app';
const USERNAME_PATTERN = /^[a-z0-9._-]{3,40}$/;

export function normalizeUsername(input: string): string {
  return String(input || '').trim().toLowerCase().replace(/^@+/, '');
}

export function isValidUsername(input: string): boolean {
  return USERNAME_PATTERN.test(normalizeUsername(input));
}

/**
 * Maps a username to the internal synthetic email used by Supabase Auth.
 * Existing email accounts containing "@" are passed through unchanged for compatibility.
 */
export function usernameToLoginEmail(input: string): string {
  const cleaned = String(input || '').trim().toLowerCase().replace(/^@+/, '');
  if (cleaned.includes('@')) return cleaned;
  return `${cleaned}@${INTERNAL_AUTH_DOMAIN}`;
}

export function displayUserHandle(user: { username?: string | null; email?: string | null }): string {
  if (user.username && user.username.trim()) return `@${user.username.trim()}`;
  const email = (user.email || '').trim().toLowerCase();
  if (email.endsWith(`@${INTERNAL_AUTH_DOMAIN}`)) {
    return `@${email.slice(0, -(INTERNAL_AUTH_DOMAIN.length + 1))}`;
  }
  return email || 'user';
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
          title: 'ইউজারনেম বা পাসওয়ার্ড ভুল',
          description: 'আপনার ইউজারনেম ও পাসওয়ার্ড যাচাই করে আবার চেষ্টা করুন, অথবা Admin-কে পাসওয়ার্ড রিসেট করতে বলুন।',
        }
      : {
          title: 'Invalid username or password',
          description: 'Check your username and password and try again, or ask your Admin to reset it.',
        };
  }

  if (
    raw.includes('username') &&
    (raw.includes('already taken') || raw.includes('already exists') || code === '23505')
  ) {
    return bn
      ? {
          title: 'ইউজারনেমটি আগেই ব্যবহৃত হয়েছে',
          description: 'অন্য একটি ইউজারনেম বেছে নিন অথবা আগের অ্যাকাউন্ট দিয়ে সাইন ইন করুন।',
        }
      : {
          title: 'Username already taken',
          description: 'Choose a different username or sign in with your existing account.',
        };
  }

  if (raw.includes('username must be 3-40')) {
    return bn
      ? {
          title: 'সঠিক ইউজারনেম দিন',
          description: '৩-৪০ অক্ষরের মধ্যে ইংরেজি ছোট হাতের অক্ষর, সংখ্যা, ডট (.), আন্ডারস্কোর (_) বা হাইফেন (-) ব্যবহার করুন।',
        }
      : {
          title: 'Invalid username format',
          description: 'Use 3-40 characters with letters, numbers, dots (.), underscores (_), or hyphens (-).',
        };
  }

  if (
    raw.includes('user already registered') ||
    raw.includes('already been registered') ||
    code === 'user_already_exists'
  ) {
    return bn
      ? {
          title: 'ইউজারনেমটি আগেই নিবন্ধিত',
          description: 'এই ইউজারনেম দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে। সাইন ইন ট্যাবে গিয়ে লগইন করুন।',
        }
      : {
          title: 'Account already registered',
          description: 'An account with this username already exists. Switch to Sign in to access your dashboard.',
        };
  }

  if (raw.includes('email not confirmed') || code === 'email_not_confirmed') {
    return bn
      ? {
          title: 'ডাটাবেজ আপডেট প্রয়োজন',
          description: 'ইমেইল ভেরিফিকেশন বন্ধ করতে Supabase SQL Editor-এ 003_username_password_auth.sql রান করুন।',
        }
      : {
          title: 'Database update required',
          description: 'Run supabase/migrations/003_username_password_auth.sql in Supabase SQL Editor to disable email confirmation.',
        };
  }

  if (raw.includes('password should be at least') || raw.includes('password must be at least') || raw.includes('weak password') || code === 'weak_password') {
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

  if (
    code === 'pgrst202' ||
    code === '42p01' ||
    raw.includes('could not find the function') ||
    raw.includes('does not exist')
  ) {
    return bn
      ? {
          title: 'Supabase SQL সেটআপ বাকি আছে',
          description: 'Supabase Dashboard → SQL Editor-এ supabase/setup_all.sql ফাইলটি পেস্ট করে Run করুন (এতে 001, 002 ও 003 একসাথে আছে)।',
        }
      : {
          title: 'Supabase SQL setup required',
          description: 'Paste and run supabase/setup_all.sql (or 001, 002, and 003 in order) inside Supabase SQL Editor.',
        };
  }

  if (raw.includes('invalid email') || raw.includes('unable to validate email')) {
    return bn
      ? {
          title: 'সঠিক ইউজারনেম দিন',
          description: 'ইংরেজি অক্ষর ও সংখ্যা দিয়ে একটি বৈধ ইউজারনেম লিখুন (যেমন: rahim.substation)।',
        }
      : {
          title: 'Invalid username',
          description: 'Enter a valid username using letters, numbers, dots, underscores, or hyphens.',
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
    const isUsername = raw.includes('username');
    return bn
      ? {
          title: isUsername ? 'ইউজারনেমটি আগেই ব্যবহৃত হয়েছে' : 'তথ্য আগেই সংরক্ষিত আছে',
          description: isUsername
            ? 'অন্য একটি ইউজারনেম ব্যবহার করে আবার চেষ্টা করুন।'
            : 'একই তারিখ বা নামের রেকর্ড ইতোমধ্যে ডাটাবেজে আছে।',
        }
      : {
          title: isUsername ? 'Username already taken' : 'Duplicate record',
          description: isUsername
            ? 'Choose a different username and try again.'
            : 'A record with this unique key already exists in the database.',
        };
  }

  if (code === '22023') {
    return bn
      ? {
          title: 'ইনপুট তথ্য সঠিক নয়',
          description: error instanceof Error ? error.message : 'অনুগ্রহ করে ইউজারনেম ও পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর) যাচাই করুন।',
        }
      : {
          title: 'Invalid input',
          description: error instanceof Error ? error.message : 'Check the username format and password (minimum 6 characters).',
        };
  }

  if (
    code === '42p01' ||
    code === 'pgrst202' ||
    raw.includes('does not exist') ||
    raw.includes('could not find the function')
  ) {
    return bn
      ? {
          title: 'ডাটাবেজ সেটআপ বাকি আছে',
          description: 'Supabase SQL Editor-এ supabase/setup_all.sql ফাইলটি পেস্ট করে Run করুন (অথবা 001, 002 ও 003 ক্রমানুসারে)।',
        }
      : {
          title: 'Database setup required',
          description: 'Paste and run supabase/setup_all.sql (or 001, 002, and 003 in order) in Supabase SQL Editor.',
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
