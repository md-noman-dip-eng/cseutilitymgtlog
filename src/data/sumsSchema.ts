import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'operator' | 'viewer';
export type UserStatus = 'active' | 'suspended';
export type RequestStatus = 'pending' | 'approved' | 'rejected';

export const BOOTSTRAP_ADMIN_EMAIL = 'muhammadnoman1844@gmail.com';

export type SumsCollection = 'generators';

export type SumsView = 'dashboard' | 'daily_logbook' | 'monthly_generator' | 'energy_transformer' | SumsCollection | 'gmail' | 'settings';

export type FieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'datetime-local'
  | 'check'
  | 'generators';

export interface FieldDef {
  key: string;
  type: FieldType;
  labelEn: string;
  labelBn: string;
  required?: boolean;
}

export const ADMIN_ONLY_WRITE: SumsCollection[] = ['generators'];

export const SUMS_COLLECTIONS: SumsCollection[] = ['generators'];

export const VIEW_LABELS: Record<SumsView, { en: string; bn: string }> = {
  dashboard: { en: 'Dashboard', bn: 'ড্যাশবোর্ড' },
  daily_logbook: { en: 'Daily Gen Logbook', bn: 'দৈনিক জেনারেটর লগবুক' },
  monthly_generator: { en: 'Monthly Gen Fuel', bn: 'মাসিক জেনারেটর ফুয়েল' },
  energy_transformer: { en: 'Energy & Transformer', bn: 'এনার্জি ও ট্রান্সফরমার' },
  generators: { en: 'Generators', bn: 'জেনারেটর' },
  gmail: { en: 'Gmail', bn: 'জিমেইল' },
  settings: { en: 'Settings & Access', bn: 'সেটিংস ও অ্যাক্সেস' },
};

export const SUMS_FIELDS: Record<SumsCollection, FieldDef[]> = {
  generators: [
    { key: 'name', type: 'text', labelEn: 'Generator name', labelBn: 'জেনারেটরের নাম', required: true },
    { key: 'capacity_kva', type: 'number', labelEn: 'Capacity (kVA)', labelBn: 'ক্ষমতা (kVA)' },
    { key: 'rated_pf', type: 'number', labelEn: 'Rated PF', labelBn: 'রেটেড PF' },
    { key: 'tank_capacity', type: 'number', labelEn: 'Tank capacity (L)', labelBn: 'ট্যাংক ক্ষমতা (L)' },
    { key: 'meter_available', type: 'check', labelEn: 'Meter available', labelBn: 'মিটার আছে' },
    { key: 'service_hours', type: 'number', labelEn: 'Service hours', labelBn: 'সার্ভিস ঘণ্টা' },
  ],
};

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  department: string;
  inviteId: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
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
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AccessRequest {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  department: string;
  reason: string;
  status: RequestStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: Timestamp | null;
}

export type SumsRecord = {
  id: string;
  created_by?: string;
  created_at?: Timestamp | null;
  updated_at?: Timestamp | null;
  [key: string]: unknown;
};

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
