export type UserRole = 'admin' | 'operator' | 'viewer';
export type UserStatus = 'active' | 'suspended';
export type RequestStatus = 'pending' | 'approved' | 'rejected';

export type SumsView =
  | 'dashboard'
  | 'daily_logbook'
  | 'monthly_generator'
  | 'energy_transformer'
  | 'calculators'
  | 'settings';

export const VIEW_LABELS: Record<SumsView, { en: string; bn: string }> = {
  dashboard: { en: 'Dashboard', bn: 'ড্যাশবোর্ড' },
  daily_logbook: { en: 'Daily Gen Logbook', bn: 'দৈনিক জেনারেটর লগবুক' },
  monthly_generator: { en: 'Monthly Gen Fuel', bn: 'মাসিক জেনারেটর ফুয়েল' },
  energy_transformer: { en: 'Energy & Transformer', bn: 'এনার্জি ও ট্রান্সফরমার' },
  calculators: { en: 'Engineering Calculators', bn: 'ইঞ্জিনিয়ারিং ক্যালকুলেটর' },
  settings: { en: 'Settings & Access', bn: 'সেটিংস ও অ্যাক্সেস' },
};

export interface UserProfile {
  uid: string;
  username?: string | null;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  department: string;
  inviteId: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface StaffInvite {
  id: string;
  email: string;
  displayName: string;
  department: string;
  role: UserRole;
  active: boolean;
  claimed: boolean;
  claimedBy: string;
  createdBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AccessRequest {
  id: string;
  uid: string;
  username?: string | null;
  email: string;
  displayName: string;
  department: string;
  reason: string;
  status: RequestStatus;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AuditLog {
  id: string;
  actorUid: string | null;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string | null;
}

export const dhakaToday = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

export const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : null;
};

export const fmt = (v: unknown, d = 2): string => {
  const nv = numOrNull(v);
  if (nv === null) return 'N/A';
  return nv.toLocaleString('en', { maximumFractionDigits: d });
};
