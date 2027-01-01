import { assertSupabaseConfigured, getAppRedirectUrl, isGoogleAuthEnabled, supabase } from './supabase';

/** Gmail scopes required when requesting Google OAuth provider access through Supabase */
export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.labels',
] as const;

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';

// STRICTLY in-memory token cache (never stored in localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;
let cachedGmailEmail: string | null = null;

export class GmailAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GmailAuthError';
    this.status = status;
  }
}

export function initGmailAuthListener(onCleared?: () => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (session?.provider_token) {
      cachedGmailAccessToken = session.provider_token;
      cachedGmailEmail = session.user?.email || '';
    }
    if (event === 'SIGNED_OUT' || !session) {
      cachedGmailAccessToken = null;
      cachedGmailEmail = null;
      onCleared?.();
    }
  });
  return () => data.subscription.unsubscribe();
}

export function getCachedGmailToken(): string | null {
  return cachedGmailAccessToken;
}

export function getCachedGmailEmail(): string | null {
  return cachedGmailEmail;
}

export function clearGmailToken(): void {
  cachedGmailAccessToken = null;
  cachedGmailEmail = null;
}

/**
 * Initiates Supabase Google OAuth with Gmail scopes and GitHub Pages-compatible redirect URL.
 * If the current session already holds a provider token in memory, returns it immediately.
 */
export async function connectGmailWithGoogle(): Promise<{ accessToken: string; email: string }> {
  assertSupabaseConfigured();

  const { data: sessionData } = await supabase.auth.getSession();
  const currentProviderToken = sessionData.session?.provider_token || cachedGmailAccessToken;
  if (currentProviderToken) {
    cachedGmailAccessToken = currentProviderToken;
    cachedGmailEmail = sessionData.session?.user?.email || cachedGmailEmail || '';
    return { accessToken: currentProviderToken, email: cachedGmailEmail };
  }

  const googleEnabled = await isGoogleAuthEnabled();
  if (!googleEnabled) {
    throw new GmailAuthError(
      'Google provider is not enabled yet in Supabase Dashboard → Authentication → Providers → Google.',
      400
    );
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      scopes: GMAIL_SCOPES.join(' '),
      redirectTo: getAppRedirectUrl(),
      queryParams: {
        prompt: 'consent select_account',
        access_type: 'offline',
      },
    },
  });
  if (error) {
    throw new GmailAuthError(error.message || 'Could not start Google OAuth for Gmail.', 401);
  }
  throw new GmailAuthError('Redirecting to Google to authorize Gmail access...', 302);
}

async function gmailFetch<T>(path: string, init?: RequestInit): Promise<T> {
  if (!cachedGmailAccessToken) {
    throw new GmailAuthError('Gmail is not connected. Please sign in with Google.', 401);
  }
  const res = await fetch(`${GMAIL_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${cachedGmailAccessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    clearGmailToken();
    throw new GmailAuthError('Gmail session expired. Please reconnect with Google.', 401);
  }
  if (!res.ok) {
    let detail = `Gmail API request failed (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson.error?.message) detail = errJson.error.message;
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface GmailLabel {
  id: string;
  name: string;
  type?: string;
}

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailPart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: {
    mimeType?: string;
    headers?: GmailHeader[];
    body?: { data?: string; size?: number };
    parts?: GmailPart[];
  };
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  unread: boolean;
  labelIds: string[];
  bodyText: string;
}

function decodeBase64Url(input: string | undefined): string {
  if (!input) return '';
  try {
    const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 ? '='.repeat(4 - (base64.length % 4)) : '';
    const binary = atob(base64 + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function extractPlainText(part?: GmailPart): string {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) {
    return decodeBase64Url(part.body.data);
  }
  if (part.parts) {
    for (const p of part.parts) {
      const found = extractPlainText(p);
      if (found) return found;
    }
  }
  if (part.body?.data && (!part.mimeType || part.mimeType.startsWith('text/plain'))) {
    return decodeBase64Url(part.body.data);
  }
  return '';
}

function headerValue(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const match = headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return match?.value || '';
}

export function toMessageSummary(msg: GmailMessage): GmailMessageSummary {
  const headers = msg.payload?.headers;
  const plain = extractPlainText(msg.payload);
  return {
    id: msg.id,
    threadId: msg.threadId,
    from: headerValue(headers, 'From') || 'Unknown sender',
    to: headerValue(headers, 'To'),
    subject: headerValue(headers, 'Subject') || '(No subject)',
    date: headerValue(headers, 'Date'),
    snippet: msg.snippet || '',
    unread: Boolean(msg.labelIds?.includes('UNREAD')),
    labelIds: msg.labelIds || [],
    bodyText: plain || msg.snippet || '',
  };
}

export async function fetchGmailProfile(): Promise<{ emailAddress: string; messagesTotal: number }> {
  return gmailFetch('/profile');
}

export async function fetchGmailLabels(): Promise<GmailLabel[]> {
  const res = await gmailFetch<{ labels?: GmailLabel[] }>('/labels');
  return res.labels || [];
}

export async function fetchGmailMessages(params: {
  labelId?: string;
  query?: string;
  maxResults?: number;
}): Promise<GmailMessageSummary[]> {
  const qs = new URLSearchParams();
  qs.set('maxResults', String(params.maxResults ?? 20));
  if (params.labelId && !params.query?.trim()) qs.set('labelIds', params.labelId);
  if (params.query?.trim()) qs.set('q', params.query.trim());

  const listRes = await gmailFetch<{ messages?: { id: string; threadId: string }[] }>(
    `/messages?${qs.toString()}`
  );
  const refs = listRes.messages || [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.map((r) => gmailFetch<GmailMessage>(`/messages/${encodeURIComponent(r.id)}?format=full`))
  );
  return details.map(toMessageSummary);
}

function buildRawEmail(to: string, subject: string, body: string): string {
  // Strip CR/LF from header fields to prevent header injection
  const safeTo = to.replace(/[\r\n]+/g, ' ').trim();
  const safeSubject = subject.replace(/[\r\n]+/g, ' ').trim();
  const encodedSubject = `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(safeSubject)))}?=`;
  const lines = [
    `To: ${safeTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ];
  return encodeBase64Url(lines.join('\r\n'));
}

export async function sendGmailMessage(to: string, subject: string, body: string): Promise<{ id: string }> {
  return gmailFetch('/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw: buildRawEmail(to, subject, body) }),
  });
}

export async function createGmailDraft(to: string, subject: string, body: string): Promise<{ id: string }> {
  return gmailFetch('/drafts', {
    method: 'POST',
    body: JSON.stringify({ message: { raw: buildRawEmail(to, subject, body) } }),
  });
}

export async function modifyGmailMessageLabels(
  id: string,
  addLabelIds: string[],
  removeLabelIds: string[]
): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(id)}/modify`, {
    method: 'POST',
    body: JSON.stringify({ addLabelIds, removeLabelIds }),
  });
}

export async function trashGmailMessage(id: string): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(id)}/trash`, { method: 'POST' });
}

export async function deleteGmailMessagePermanently(id: string): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
