import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export function getFriendlyAuthError(error: unknown): { title: string; description: string } {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        title: 'Invalid email or password',
        description: 'Check your office credentials and try again, or use Forgot Password to reset access.',
      };
    case 'auth/invalid-email':
      return {
        title: 'Invalid email address',
        description: 'Enter a valid email address such as name@company.com.',
      };
    case 'auth/email-already-in-use':
      return {
        title: 'Account already exists',
        description: 'This email is already registered. Switch to Sign In to access your dashboard.',
      };
    case 'auth/weak-password':
      return {
        title: 'Password is too weak',
        description: 'Choose a password with at least 6 characters (8+ with numbers recommended).',
      };
    case 'auth/operation-not-allowed':
      return {
        title: 'Email/Password sign-in not enabled yet',
        description:
          'Enable Email/Password inside Firebase Console → Authentication → Sign-in method, or sign in with Google in the meantime.',
      };
    case 'auth/too-many-requests':
      return {
        title: 'Too many failed attempts',
        description: 'Access is temporarily paused for security. Wait a few minutes or reset your password.',
      };
    case 'auth/user-disabled':
      return {
        title: 'Account disabled',
        description: 'This account has been deactivated by an administrator.',
      };
    case 'auth/network-request-failed':
      return {
        title: 'Network connection error',
        description: 'Unable to reach Firebase. Check your internet connection and retry.',
      };
    case 'auth/popup-closed-by-user':
      return {
        title: 'Sign-in cancelled',
        description: 'The Google sign-in window was closed before completing authentication.',
      };
    case 'auth/popup-blocked':
      return {
        title: 'Pop-up blocked by browser',
        description: 'Allow pop-ups for this site to sign in with Google.',
      };
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'your hosting domain';
      return {
        title: 'Domain not authorized',
        description: `Add "${host}" inside Firebase project "${firebaseConfig.projectId}" → Authentication → Settings → Authorized domains.`,
      };
    }
    case 'auth/requires-recent-login':
      return {
        title: 'Please sign in again',
        description: 'For security reasons, re-authenticate to complete this action.',
      };
    default: {
      const msg = error instanceof Error ? error.message : 'An unexpected authentication error occurred.';
      if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
        return {
          title: 'Access denied',
          description: 'Your account does not have permission for this action. Contact your CSE Admin.',
        };
      }
      return {
        title: 'Authentication error',
        description: msg,
      };
    }
  }
}

export function getFriendlyFirestoreError(error: unknown): { title: string; description: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('Quota exceeded')) {
    return {
      title: 'Database quota reached',
      description: 'Daily free-tier Firestore usage limit reached. Quota resets at midnight Pacific Time.',
    };
  }
  if (raw.includes('Missing or insufficient permissions') || raw.includes('permission-denied')) {
    return {
      title: 'Permission denied',
      description: 'Your current role cannot perform this action. Viewers are read-only; Operators cannot delete records.',
    };
  }
  if (raw.includes('failed-precondition')) {
    return {
      title: 'Query configuration needed',
      description: 'Firestore requires a composite index for this filter. Please retry without sorting.',
    };
  }
  if (raw.includes('unavailable') || raw.includes('offline')) {
    return {
      title: 'Connection interrupted',
      description: 'Could not reach Cloud Firestore. Verify your network and try again.',
    };
  }
  return {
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
