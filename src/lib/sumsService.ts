import {
  SUMS_FIELDS,
  dhakaToday,
  numOrNull,
  type AccessRequest,
  type AuditLog,
  type StaffInvite,
  type SumsCollection,
  type SumsRecord,
  type UserProfile,
  type UserRole,
  type UserStatus,
} from '../data/sumsSchema';
import {
  assertSupabaseConfigured,
  generateSafeId,
  handleDbError,
  OperationType,
  supabase,
} from './supabase';
import {
  DEFAULT_THRESHOLDS,
  makeReportDocId,
  type GeneratorThreshold,
  type MonthlyGeneratorReport,
  type MonthlyGeneratorReportInput,
} from './generatorCalculations';
import {
  makeDailyLogDocId,
  recomputeGeneratorChain,
  type DailyGeneratorLog,
  type DailyGeneratorLogInput,
  type GeneratorMaintenanceLog,
  type GeneratorMaintenanceLogInput,
  type HourMeterHistory,
} from './dailyLogbookCalculations';
import {
  DEFAULT_ENERGY_SETTINGS,
  makeEnergyDocId,
  type ElectricityTariff,
  type ElectricityTariffInput,
  type EnergyAuditLog,
  type EnergyMeterReading,
  type EnergyMeterReadingInput,
  type EnergyMeterSettings,
} from './energyTransformerCalculations';

function cleanStr(val: unknown, maxLen: number): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  return s.slice(0, maxLen);
}

/** Normalize PostgreSQL NUMERIC strings to JS numbers cleanly. */
function normalizeRowNumbers<T extends object>(row: T, numericKeys: readonly string[]): T {
  const copy: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  for (const k of numericKeys) {
    if (copy[k] !== null && copy[k] !== undefined && copy[k] !== '') {
      const n = Number(copy[k]);
      copy[k] = Number.isFinite(n) ? n : null;
    }
  }
  return copy as T;
}

const GENERATOR_NUMERIC_KEYS = ['capacity_kva', 'rated_pf', 'tank_capacity', 'service_hours'] as const;
const MONTHLY_REPORT_NUMERIC_KEYS = [
  'capacity_kva', 'rated_pf', 'report_year', 'report_month',
  'opening_fuel', 'fuel_purchased', 'transfer_in', 'transfer_out', 'closing_fuel', 'diesel_price',
  'hour_opening', 'hour_closing', 'manual_hours', 'manual_minutes', 'total_starts', 'testing_hours',
  'kwh_opening', 'kwh_closing', 'kwh_multiplier', 'manual_kwh', 'actual_avg_pf',
] as const;
const THRESHOLD_NUMERIC_KEYS = ['max_lph', 'min_lph', 'max_sfc', 'min_kwh_per_l', 'max_load_pct', 'warning_ratio'] as const;
const DAILY_LOG_NUMERIC_KEYS = [
  'capacity_kva', 'prev_hour_reading', 'curr_hour_reading', 'daily_running_hours', 'cumulative_hours',
  'fuel_refill_liters', 'diesel_received_liters', 'fuel_opening_stock', 'fuel_closing_stock',
  'prev_kwh', 'curr_kwh',
] as const;
const MAINT_NUMERIC_KEYS = ['interval_hours', 'last_service_hours', 'cost'] as const;
const HMH_NUMERIC_KEYS = ['old_reading', 'new_reading'] as const;
const ENERGY_READING_NUMERIC_KEYS = ['total_kwh', 'peak_kwh', 'off_peak_kwh', 'kvah', 'kvarh', 'power_factor', 'load_kw'] as const;
const TARIFF_NUMERIC_KEYS = ['peak_rate', 'off_peak_rate', 'flat_rate', 'demand_charge', 'fixed_charge', 'meter_rent', 'pf_penalty_rate', 'vat_percent', 'other_charges'] as const;
const ENERGY_SETTINGS_NUMERIC_KEYS = ['transformer_capacity_kva', 'tolerance_kwh', 'target_pf', 'load_normal_pct', 'load_high_pct', 'no_load_loss_kw', 'full_load_loss_kw'] as const;
const ENERGY_AUDIT_NUMERIC_KEYS = ['old_total_kwh', 'new_total_kwh'] as const;

export async function logAudit(
  actor: Pick<UserProfile, 'uid' | 'displayName' | 'role'>,
  action: string,
  targetType: string,
  targetId: string,
  summary: string
): Promise<void> {
  const id = generateSafeId('aud');
  try {
    const { error } = await supabase.from('audit_logs').insert({
      id,
      actorUid: actor.uid,
      actorName: (actor.displayName || 'Staff').slice(0, 80),
      actorRole: actor.role,
      action: action.slice(0, 60),
      targetType: targetType.slice(0, 40),
      targetId: targetId.slice(0, 128),
      summary: summary.slice(0, 300),
    });
    if (error) console.warn('Audit log write skipped:', error.message);
  } catch (error) {
    console.warn('Audit log write skipped:', error);
  }
}

export async function ensureOrClaimUserProfile(authUser: {
  uid: string;
  email: string;
  displayName: string | null;
}): Promise<{ profile: UserProfile | null; pendingRequest: AccessRequest | null }> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.rpc('ensure_or_claim_user_profile', {
    p_display_name: authUser.displayName ?? null,
  });
  if (error) {
    handleDbError(error, OperationType.WRITE, 'rpc/ensure_or_claim_user_profile');
  }
  const payload = (data ?? {}) as {
    profile?: UserProfile | null;
    pendingRequest?: AccessRequest | null;
  };
  return {
    profile: payload.profile ?? null,
    pendingRequest: payload.pendingRequest ?? null,
  };
}

export async function checkBootstrapNeeded(): Promise<{ needed: boolean; migrationMissing: boolean }> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.rpc('check_bootstrap_needed');
  if (error) {
    const code = String((error as { code?: string }).code ?? '').toLowerCase();
    const msg = String(error.message ?? '').toLowerCase();
    if (
      code === 'pgrst202' ||
      code === '42p01' ||
      msg.includes('could not find the function') ||
      msg.includes('does not exist')
    ) {
      return { needed: false, migrationMissing: true };
    }
    return { needed: false, migrationMissing: false };
  }
  return { needed: Boolean(data), migrationMissing: false };
}

export async function registerUsernameAccount(input: {
  username: string;
  password: string;
  displayName: string;
  department: string;
  reason: string;
}): Promise<{ uid: string; username: string; status: 'admin_created' | 'pending_approval' }> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.rpc('register_username_account', {
    p_username: input.username,
    p_password: input.password,
    p_display_name: input.displayName,
    p_department: input.department,
    p_reason: input.reason,
  });
  if (error) {
    handleDbError(error, OperationType.CREATE, 'rpc/register_username_account');
  }
  return data as { uid: string; username: string; status: 'admin_created' | 'pending_approval' };
}

export async function adminCreateUser(input: {
  username: string;
  password: string;
  displayName: string;
  department: string;
  role: UserRole;
}): Promise<{ uid: string; username: string; role: UserRole }> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.rpc('admin_create_user', {
    p_username: input.username,
    p_password: input.password,
    p_display_name: input.displayName,
    p_department: input.department,
    p_role: input.role,
  });
  if (error) {
    handleDbError(error, OperationType.CREATE, 'rpc/admin_create_user');
  }
  return data as { uid: string; username: string; role: UserRole };
}

export async function adminResetUserPassword(targetUid: string, newPassword: string): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.rpc('admin_reset_user_password', {
    p_target_uid: targetUid,
    p_new_password: newPassword,
  });
  if (error) {
    handleDbError(error, OperationType.UPDATE, `rpc/admin_reset_user_password/${targetUid}`);
  }
}

export async function approvePendingUser(requestId: string, role: UserRole): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.rpc('approve_pending_user', {
    p_request_id: requestId,
    p_role: role,
  });
  if (error) {
    handleDbError(error, OperationType.WRITE, `rpc/approve_pending_user/${requestId}`);
  }
}

export async function submitAccessRequest(params: {
  uid: string;
  email: string;
  displayName: string;
  department: string;
  reason: string;
}): Promise<AccessRequest> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('access_requests')
    .insert({
      id: params.uid,
      uid: params.uid,
      email: params.email.trim().toLowerCase(),
      displayName: params.displayName.trim().slice(0, 80),
      department: params.department.trim().slice(0, 60) || 'Operations',
      reason: params.reason.trim().slice(0, 300) || 'CSE Utility Log Management access request',
      status: 'pending',
    })
    .select()
    .single();
  if (error) {
    handleDbError(error, OperationType.CREATE, `access_requests/${params.uid}`);
  }
  return data as AccessRequest;
}

export async function fetchCollectionRows(colName: SumsCollection): Promise<SumsRecord[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.from(colName).select('*').limit(500);
  if (error) {
    handleDbError(error, OperationType.LIST, colName);
  }
  return (data ?? []).map((row) =>
    normalizeRowNumbers(row as SumsRecord, GENERATOR_NUMERIC_KEYS)
  );
}

export async function saveModuleRecord(
  actor: UserProfile,
  colName: SumsCollection,
  rawValues: Record<string, unknown>,
  existingId?: string
): Promise<string> {
  assertSupabaseConfigured();
  const id = existingId || generateSafeId(colName.slice(0, 3));
  const payload: Record<string, unknown> = {};

  for (const field of SUMS_FIELDS[colName]) {
    const val = rawValues[field.key];
    if (field.type === 'check') {
      payload[field.key] = Boolean(val);
    } else if (field.type === 'number') {
      payload[field.key] = numOrNull(val);
    } else if (field.type === 'generators') {
      payload[field.key] = String(val || '');
    } else if (field.key === 'name') {
      payload[field.key] = cleanStr(val, 120) || 'Unnamed';
    } else {
      payload[field.key] = cleanStr(val, field.key === 'remarks' ? 500 : field.key === 'reason' ? 400 : 120);
    }
  }

  if (existingId) {
    const { error } = await supabase.from(colName).update(payload).eq('id', id);
    if (error) handleDbError(error, OperationType.UPDATE, `${colName}/${id}`);
    await logAudit(actor, `UPDATE_${colName.toUpperCase()}`, colName, id, `Updated ${colName} record`);
  } else {
    const { error } = await supabase.from(colName).insert({
      id,
      ...payload,
      created_by: actor.uid,
    });
    if (error) handleDbError(error, OperationType.CREATE, `${colName}/${id}`);
    await logAudit(actor, `CREATE_${colName.toUpperCase()}`, colName, id, `Created ${colName} record`);
  }
  return id;
}

export async function deleteModuleRecord(
  actor: UserProfile,
  colName: SumsCollection,
  id: string
): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.from(colName).delete().eq('id', id);
  if (error) handleDbError(error, OperationType.DELETE, `${colName}/${id}`);
  await logAudit(actor, `DELETE_${colName.toUpperCase()}`, colName, id, `Deleted ${colName} record`);
}

// ─────────────────────────────────────────────
// Admin Access Control Queries
// ─────────────────────────────────────────────
export async function fetchUsers(): Promise<UserProfile[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.from('users').select('*').limit(100);
  if (error) handleDbError(error, OperationType.LIST, 'users');
  return (data ?? []) as UserProfile[];
}

export async function fetchInvites(): Promise<StaffInvite[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.from('invites').select('*').limit(100);
  if (error) handleDbError(error, OperationType.LIST, 'invites');
  return (data ?? []) as StaffInvite[];
}

export async function fetchAccessRequests(): Promise<AccessRequest[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.from('access_requests').select('*').limit(100);
  if (error) handleDbError(error, OperationType.LIST, 'access_requests');
  return (data ?? []) as AccessRequest[];
}

export async function fetchAuditLogs(): Promise<AuditLog[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('createdAt', { ascending: false })
    .limit(100);
  if (error) handleDbError(error, OperationType.LIST, 'audit_logs');
  return (data ?? []) as AuditLog[];
}

export async function createStaffInvite(
  admin: UserProfile,
  input: { email: string; displayName: string; department: string; role: UserRole }
): Promise<string> {
  assertSupabaseConfigured();
  const email = input.email.trim().toLowerCase();
  const id = generateSafeId('inv');
  const { error } = await supabase.from('invites').insert({
    id,
    email,
    displayName: input.displayName.trim().slice(0, 80),
    department: input.department.trim().slice(0, 60) || 'Operations',
    role: input.role,
    active: true,
    claimed: false,
    claimedBy: '',
    createdBy: admin.uid,
  });
  if (error) handleDbError(error, OperationType.CREATE, `invites/${id}`);
  await logAudit(admin, 'CREATE_INVITE', 'invites', id, `Invited ${email} as ${input.role}`);
  return id;
}

export async function toggleStaffInvite(admin: UserProfile, inv: StaffInvite): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase
    .from('invites')
    .update({ active: !inv.active })
    .eq('id', inv.id);
  if (error) handleDbError(error, OperationType.UPDATE, `invites/${inv.id}`);
  await logAudit(admin, 'UPDATE_INVITE', 'invites', inv.id, `${inv.active ? 'Paused' : 'Enabled'} invite ${inv.email}`);
}

export async function deleteStaffInvite(admin: UserProfile, inv: StaffInvite): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.from('invites').delete().eq('id', inv.id);
  if (error) handleDbError(error, OperationType.DELETE, `invites/${inv.id}`);
  await logAudit(admin, 'DELETE_INVITE', 'invites', inv.id, `Removed invite ${inv.email}`);
}

export async function updateUserRoleOrStatus(
  admin: UserProfile,
  target: UserProfile,
  role: UserRole,
  status: UserStatus
): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase
    .from('users')
    .update({ role, status })
    .eq('uid', target.uid);
  if (error) handleDbError(error, OperationType.UPDATE, `users/${target.uid}`);
  await logAudit(admin, 'UPDATE_USER_ROLE', 'users', target.uid, `Set ${target.email} → ${role} (${status})`);
}

export async function deleteUserProfile(_admin: UserProfile, target: UserProfile): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.rpc('admin_delete_user', {
    p_target_uid: target.uid,
  });
  if (error) handleDbError(error, OperationType.DELETE, `rpc/admin_delete_user/${target.uid}`);
}

export async function approveAccessRequest(
  _admin: UserProfile,
  req: AccessRequest,
  role: UserRole
): Promise<void> {
  await approvePendingUser(req.id, role);
}

export async function rejectAccessRequest(admin: UserProfile, req: AccessRequest): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase
    .from('access_requests')
    .update({ status: 'rejected' })
    .eq('id', req.id);
  if (error) handleDbError(error, OperationType.UPDATE, `access_requests/${req.id}`);
  await logAudit(admin, 'REJECT_REQUEST', 'access_requests', req.id, `Rejected ${req.email}`);
}

export async function seedSampleSumsData(admin: UserProfile): Promise<void> {
  assertSupabaseConfigured();
  void dhakaToday();
  const { error } = await supabase.from('generators').upsert({
    id: 'gen-main-01',
    name: 'Main DG-315 kVA',
    capacity_kva: 315,
    rated_pf: 0.8,
    tank_capacity: 1500,
    meter_available: true,
    service_hours: 250,
    created_by: admin.uid,
  });
  if (error) handleDbError(error, OperationType.WRITE, 'generators');
  await logAudit(admin, 'SEED_SAMPLE_DATA', 'generators', 'gen-main-01', 'Loaded starter generator record');
}

export function formatTimestamp(ts: string | null | undefined): string {
  if (!ts) return 'Just now';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

// ─────────────────────────────────────────────
// Monthly Generator Fuel Management (Supabase PostgreSQL)
// ─────────────────────────────────────────────
export async function fetchMonthlyGeneratorReports(): Promise<MonthlyGeneratorReport[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('monthly_generator_reports')
    .select('*')
    .order('report_year', { ascending: false })
    .order('report_month', { ascending: false })
    .limit(500);
  if (error) handleDbError(error, OperationType.LIST, 'monthly_generator_reports');
  return (data ?? [])
    .map((r) => normalizeRowNumbers(r as MonthlyGeneratorReport, MONTHLY_REPORT_NUMERIC_KEYS))
    .sort((a, b) => (b.report_year - a.report_year) || (b.report_month - a.report_month) || a.generator_id.localeCompare(b.generator_id));
}

export async function saveMonthlyGeneratorReport(
  actor: UserProfile,
  input: MonthlyGeneratorReportInput,
  options?: { allowOverwrite?: boolean }
): Promise<{ id: string; overwritten: boolean }> {
  assertSupabaseConfigured();
  const monthStr = String(input.report_month).padStart(2, '0');
  const id = makeReportDocId(input.generator_id, input.report_year, input.report_month);

  const { data: existing, error: lookupError } = await supabase
    .from('monthly_generator_reports')
    .select('id')
    .eq('id', id)
    .maybeSingle();
  if (lookupError) handleDbError(lookupError, OperationType.GET, `monthly_generator_reports/${id}`);

  const exists = Boolean(existing);
  if (exists && !options?.allowOverwrite) {
    throw new Error(`DUPLICATE_REPORT:${id}`);
  }

  const normalizedPurchases = (input.purchases || [])
    .filter((p) => Number(p.qty) > 0)
    .slice(0, 30)
    .map((p) => ({
      qty: Number(p.qty),
      unit_price: Math.max(0, Number(p.unit_price) || 0),
      supplier: cleanStr(p.supplier, 120),
      date: p.date && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : null,
    }));

  const body = {
    generator_name: cleanStr(input.generator_name, 120) || 'Generator',
    capacity_kva: Number(input.capacity_kva),
    rated_pf: Number(input.rated_pf),
    fuel_type: cleanStr(input.fuel_type, 40) || 'Diesel',
    opening_fuel: Math.max(0, Number(input.opening_fuel) || 0),
    fuel_purchased: Math.max(0, Number(input.fuel_purchased) || 0),
    transfer_in: numOrNull(input.transfer_in),
    transfer_out: numOrNull(input.transfer_out),
    closing_fuel: Math.max(0, Number(input.closing_fuel) || 0),
    diesel_price: numOrNull(input.diesel_price),
    purchases: normalizedPurchases,
    hour_opening: numOrNull(input.hour_opening),
    hour_closing: numOrNull(input.hour_closing),
    manual_hours: numOrNull(input.manual_hours),
    manual_minutes: numOrNull(input.manual_minutes),
    total_starts: numOrNull(input.total_starts),
    testing_hours: numOrNull(input.testing_hours),
    kwh_opening: numOrNull(input.kwh_opening),
    kwh_closing: numOrNull(input.kwh_closing),
    kwh_multiplier: numOrNull(input.kwh_multiplier) ?? 1,
    manual_kwh: numOrNull(input.manual_kwh),
    actual_avg_pf: numOrNull(input.actual_avg_pf),
    meter_reset: Boolean(input.meter_reset),
    remarks: cleanStr(input.remarks, 600),
    updated_by: actor.uid,
  };

  if (exists) {
    const { error } = await supabase.from('monthly_generator_reports').update(body).eq('id', id);
    if (error) handleDbError(error, OperationType.UPDATE, `monthly_generator_reports/${id}`);
    await logAudit(actor, 'UPDATE_MONTHLY_GEN_REPORT', 'monthly_generator_reports', id, `Updated ${input.generator_name} (${input.report_year}-${monthStr})`);
  } else {
    const { error } = await supabase.from('monthly_generator_reports').insert({
      id,
      generator_id: input.generator_id,
      report_year: input.report_year,
      report_month: input.report_month,
      month_str: monthStr,
      ...body,
      created_by: actor.uid,
    });
    if (error) handleDbError(error, OperationType.CREATE, `monthly_generator_reports/${id}`);
    await logAudit(actor, 'CREATE_MONTHLY_GEN_REPORT', 'monthly_generator_reports', id, `Created ${input.generator_name} (${input.report_year}-${monthStr})`);
  }

  return { id, overwritten: exists };
}

export async function deleteMonthlyGeneratorReport(actor: UserProfile, id: string): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.from('monthly_generator_reports').delete().eq('id', id);
  if (error) handleDbError(error, OperationType.DELETE, `monthly_generator_reports/${id}`);
  await logAudit(actor, 'DELETE_MONTHLY_GEN_REPORT', 'monthly_generator_reports', id, `Deleted monthly generator report ${id}`);
}

export async function fetchGeneratorThresholds(): Promise<Record<string, GeneratorThreshold>> {
  assertSupabaseConfigured();
  const result: Record<string, GeneratorThreshold> = { ...DEFAULT_THRESHOLDS };
  const { data, error } = await supabase.from('generator_thresholds').select('*').limit(20);
  if (error) handleDbError(error, OperationType.LIST, 'generator_thresholds');
  for (const row of data ?? []) {
    const normalized = normalizeRowNumbers(row as GeneratorThreshold, THRESHOLD_NUMERIC_KEYS);
    result[normalized.generator_id] = normalized;
  }
  return result;
}

export async function saveGeneratorThreshold(
  admin: UserProfile,
  threshold: Omit<GeneratorThreshold, 'created_by' | 'created_at' | 'updated_at'>
): Promise<void> {
  assertSupabaseConfigured();
  const id = threshold.generator_id;
  const { data: existing, error: lookupError } = await supabase
    .from('generator_thresholds')
    .select('generator_id')
    .eq('generator_id', id)
    .maybeSingle();
  if (lookupError) handleDbError(lookupError, OperationType.GET, `generator_thresholds/${id}`);

  const body = {
    max_lph: numOrNull(threshold.max_lph),
    min_lph: numOrNull(threshold.min_lph),
    max_sfc: numOrNull(threshold.max_sfc),
    min_kwh_per_l: numOrNull(threshold.min_kwh_per_l),
    max_load_pct: numOrNull(threshold.max_load_pct),
    warning_ratio: numOrNull(threshold.warning_ratio) ?? 0.85,
  };

  if (existing) {
    const { error } = await supabase.from('generator_thresholds').update(body).eq('generator_id', id);
    if (error) handleDbError(error, OperationType.UPDATE, `generator_thresholds/${id}`);
  } else {
    const { error } = await supabase.from('generator_thresholds').insert({
      generator_id: id,
      ...body,
      created_by: admin.uid,
    });
    if (error) handleDbError(error, OperationType.CREATE, `generator_thresholds/${id}`);
  }
  await logAudit(admin, 'UPDATE_GEN_THRESHOLD', 'generator_thresholds', id, `Updated alert limits for ${id}`);
}

// ─────────────────────────────────────────────
// Daily Generator Logbook, Maintenance & Audit History
// ─────────────────────────────────────────────
export async function fetchDailyGeneratorLogs(): Promise<DailyGeneratorLog[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('generator_daily_logs')
    .select('*')
    .order('log_date', { ascending: true })
    .limit(1000);
  if (error) handleDbError(error, OperationType.LIST, 'generator_daily_logs');
  return (data ?? [])
    .map((r) => normalizeRowNumbers(r as DailyGeneratorLog, DAILY_LOG_NUMERIC_KEYS))
    .sort((a, b) => a.log_date.localeCompare(b.log_date) || a.generator_id.localeCompare(b.generator_id));
}

async function writeHourMeterHistory(
  actor: UserProfile,
  entry: {
    daily_log_id: string;
    generator_id: string;
    log_date: string;
    action: 'edit' | 'meter_reset' | 'delete';
    old_reading: number | null;
    new_reading: number | null;
    reason: string | null;
  }
): Promise<void> {
  const id = generateSafeId('hmh');
  try {
    const { error } = await supabase.from('generator_hour_meter_history').insert({
      id,
      daily_log_id: entry.daily_log_id,
      generator_id: entry.generator_id,
      log_date: entry.log_date,
      action: entry.action,
      old_reading: entry.old_reading,
      new_reading: entry.new_reading,
      reason: cleanStr(entry.reason, 400),
      actor_uid: actor.uid,
      actor_name: cleanStr(actor.displayName, 120) || 'Staff',
    });
    if (error) console.warn('Hour meter history write skipped:', error.message);
  } catch (error) {
    console.warn('Hour meter history write skipped:', error);
  }
}

async function recalculateAndPersistChain(
  actor: UserProfile,
  allGenLogs: DailyGeneratorLog[]
): Promise<number> {
  const updates = recomputeGeneratorChain(allGenLogs).filter((u) => u.changed);
  if (updates.length === 0) return 0;

  await Promise.all(
    updates.map(async (u) => {
      const { error } = await supabase
        .from('generator_daily_logs')
        .update({
          prev_hour_reading: u.prev_hour_reading,
          daily_running_hours: u.daily_running_hours,
          cumulative_hours: u.cumulative_hours,
          updated_by: actor.uid,
        })
        .eq('id', u.id);
      if (error) handleDbError(error, OperationType.UPDATE, `generator_daily_logs/${u.id}`);
    })
  );
  return updates.length;
}

export async function saveDailyGeneratorLog(
  actor: UserProfile,
  input: DailyGeneratorLogInput,
  options?: { isEdit?: boolean }
): Promise<{ id: string; recalculatedCount: number }> {
  assertSupabaseConfigured();
  const id = makeDailyLogDocId(input.generator_id, input.log_date);

  const { data: existing, error: lookupError } = await supabase
    .from('generator_daily_logs')
    .select('id, curr_hour_reading')
    .eq('id', id)
    .maybeSingle();
  if (lookupError) handleDbError(lookupError, OperationType.GET, `generator_daily_logs/${id}`);

  const exists = Boolean(existing);
  if (exists && !options?.isEdit) {
    throw new Error(`DUPLICATE_DAILY_LOG:${id}`);
  }

  const oldReading = exists ? numOrNull((existing as Record<string, unknown>).curr_hour_reading) : null;

  const body = {
    generator_name: cleanStr(input.generator_name, 120) || 'Generator',
    capacity_kva: Number(input.capacity_kva),
    reading_time: cleanStr(input.reading_time, 16),
    prev_hour_reading: numOrNull(input.prev_hour_reading),
    curr_hour_reading: numOrNull(input.curr_hour_reading),
    daily_running_hours: numOrNull(input.daily_running_hours),
    cumulative_hours: numOrNull(input.cumulative_hours),
    meter_reset: Boolean(input.meter_reset),
    reset_note: cleanStr(input.reset_note, 300),
    fuel_refill_liters: numOrNull(input.fuel_refill_liters),
    fuel_refill_date: input.fuel_refill_date && /^\d{4}-\d{2}-\d{2}$/.test(input.fuel_refill_date) ? input.fuel_refill_date : null,
    diesel_received_liters: numOrNull(input.diesel_received_liters),
    fuel_opening_stock: numOrNull(input.fuel_opening_stock),
    fuel_closing_stock: numOrNull(input.fuel_closing_stock),
    prev_kwh: numOrNull(input.prev_kwh),
    curr_kwh: numOrNull(input.curr_kwh),
    remarks: cleanStr(input.remarks, 600),
    recorded_by: cleanStr(input.recorded_by, 120) || actor.displayName,
    updated_by: actor.uid,
  };

  if (exists) {
    const { error } = await supabase.from('generator_daily_logs').update(body).eq('id', id);
    if (error) handleDbError(error, OperationType.UPDATE, `generator_daily_logs/${id}`);
    await writeHourMeterHistory(actor, {
      daily_log_id: id,
      generator_id: input.generator_id,
      log_date: input.log_date,
      action: input.meter_reset ? 'meter_reset' : 'edit',
      old_reading: oldReading,
      new_reading: body.curr_hour_reading,
      reason: body.reset_note || body.remarks || 'Edited daily logbook entry',
    });
    await logAudit(actor, 'UPDATE_DAILY_GEN_LOG', 'generator_daily_logs', id, `Updated ${input.generator_name} (${input.log_date})`);
  } else {
    const { error } = await supabase.from('generator_daily_logs').insert({
      id,
      generator_id: input.generator_id,
      log_date: input.log_date,
      ...body,
      created_by: actor.uid,
    });
    if (error) handleDbError(error, OperationType.CREATE, `generator_daily_logs/${id}`);
    if (input.meter_reset) {
      await writeHourMeterHistory(actor, {
        daily_log_id: id,
        generator_id: input.generator_id,
        log_date: input.log_date,
        action: 'meter_reset',
        old_reading: body.prev_hour_reading,
        new_reading: body.curr_hour_reading,
        reason: body.reset_note || 'Hour meter reset/replacement confirmed',
      });
    }
    await logAudit(actor, 'CREATE_DAILY_GEN_LOG', 'generator_daily_logs', id, `Added ${input.generator_name} (${input.log_date})`);
  }

  const { data: genRows, error: chainErr } = await supabase
    .from('generator_daily_logs')
    .select('*')
    .eq('generator_id', input.generator_id)
    .order('log_date', { ascending: true })
    .limit(1000);
  if (chainErr) handleDbError(chainErr, OperationType.LIST, 'generator_daily_logs');
  const allGenLogs = (genRows ?? []).map((r) => normalizeRowNumbers(r as DailyGeneratorLog, DAILY_LOG_NUMERIC_KEYS));
  const recalculatedCount = await recalculateAndPersistChain(actor, allGenLogs);

  return { id, recalculatedCount };
}

export async function deleteDailyGeneratorLog(actor: UserProfile, target: DailyGeneratorLog): Promise<number> {
  assertSupabaseConfigured();
  const { error } = await supabase.from('generator_daily_logs').delete().eq('id', target.id);
  if (error) handleDbError(error, OperationType.DELETE, `generator_daily_logs/${target.id}`);
  await writeHourMeterHistory(actor, {
    daily_log_id: target.id,
    generator_id: target.generator_id,
    log_date: target.log_date,
    action: 'delete',
    old_reading: target.curr_hour_reading,
    new_reading: null,
    reason: 'Deleted by Admin',
  });
  await logAudit(actor, 'DELETE_DAILY_GEN_LOG', 'generator_daily_logs', target.id, `Deleted ${target.generator_name} (${target.log_date})`);

  const { data: genRows, error: chainErr } = await supabase
    .from('generator_daily_logs')
    .select('*')
    .eq('generator_id', target.generator_id)
    .order('log_date', { ascending: true })
    .limit(1000);
  if (chainErr) handleDbError(chainErr, OperationType.LIST, 'generator_daily_logs');
  const remaining = (genRows ?? []).map((r) => normalizeRowNumbers(r as DailyGeneratorLog, DAILY_LOG_NUMERIC_KEYS));
  return recalculateAndPersistChain(actor, remaining);
}

export async function fetchGeneratorMaintenanceLogs(): Promise<GeneratorMaintenanceLog[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.from('generator_maintenance_logs').select('*').limit(500);
  if (error) handleDbError(error, OperationType.LIST, 'generator_maintenance_logs');
  return (data ?? [])
    .map((r) => normalizeRowNumbers(r as GeneratorMaintenanceLog, MAINT_NUMERIC_KEYS))
    .sort((a, b) => (b.last_service_date || '').localeCompare(a.last_service_date || ''));
}

export async function saveGeneratorMaintenanceLog(
  actor: UserProfile,
  input: GeneratorMaintenanceLogInput,
  existingId?: string
): Promise<string> {
  assertSupabaseConfigured();
  const id = existingId || generateSafeId('gmnt');
  const body = {
    generator_name: cleanStr(input.generator_name, 120) || 'Generator',
    task_type: input.task_type,
    interval_hours: numOrNull(input.interval_hours) ?? 250,
    last_service_date: input.last_service_date && /^\d{4}-\d{2}-\d{2}$/.test(input.last_service_date) ? input.last_service_date : null,
    last_service_hours: Math.max(0, Number(input.last_service_hours) || 0),
    technician: cleanStr(input.technician, 120),
    cost: numOrNull(input.cost),
    remarks: cleanStr(input.remarks, 500),
    updated_by: actor.uid,
  };

  if (existingId) {
    const { error } = await supabase.from('generator_maintenance_logs').update(body).eq('id', id);
    if (error) handleDbError(error, OperationType.UPDATE, `generator_maintenance_logs/${id}`);
    await logAudit(actor, 'UPDATE_GEN_MAINT', 'generator_maintenance_logs', id, `Updated ${input.task_type} for ${input.generator_name}`);
  } else {
    const { error } = await supabase.from('generator_maintenance_logs').insert({
      id,
      generator_id: input.generator_id,
      ...body,
      created_by: actor.uid,
    });
    if (error) handleDbError(error, OperationType.CREATE, `generator_maintenance_logs/${id}`);
    await logAudit(actor, 'CREATE_GEN_MAINT', 'generator_maintenance_logs', id, `Logged ${input.task_type} for ${input.generator_name}`);
  }
  return id;
}

export async function deleteGeneratorMaintenanceLog(admin: UserProfile, id: string): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.from('generator_maintenance_logs').delete().eq('id', id);
  if (error) handleDbError(error, OperationType.DELETE, `generator_maintenance_logs/${id}`);
  await logAudit(admin, 'DELETE_GEN_MAINT', 'generator_maintenance_logs', id, `Deleted maintenance log ${id}`);
}

export async function fetchHourMeterHistory(): Promise<HourMeterHistory[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('generator_hour_meter_history')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) handleDbError(error, OperationType.LIST, 'generator_hour_meter_history');
  return (data ?? []).map((r) => normalizeRowNumbers(r as HourMeterHistory, HMH_NUMERIC_KEYS));
}

// ─────────────────────────────────────────────
// Smart Energy Meter & 315 kVA Transformer Management
// ─────────────────────────────────────────────
export async function fetchEnergyMeterReadings(): Promise<EnergyMeterReading[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('energy_meter_readings')
    .select('*')
    .order('reading_date', { ascending: true })
    .limit(1000);
  if (error) handleDbError(error, OperationType.LIST, 'energy_meter_readings');
  return (data ?? [])
    .map((r) => normalizeRowNumbers(r as EnergyMeterReading, ENERGY_READING_NUMERIC_KEYS))
    .sort((a, b) => a.reading_date.localeCompare(b.reading_date));
}

async function writeEnergyAudit(
  actor: UserProfile,
  entry: {
    reading_id: string;
    reading_date: string;
    action: 'edit' | 'meter_reset' | 'delete';
    old_total_kwh: number | null;
    new_total_kwh: number | null;
    reason: string | null;
  }
): Promise<void> {
  const id = generateSafeId('eau');
  try {
    const { error } = await supabase.from('energy_audit_logs').insert({
      id,
      reading_id: entry.reading_id,
      reading_date: entry.reading_date,
      action: entry.action,
      old_total_kwh: entry.old_total_kwh,
      new_total_kwh: entry.new_total_kwh,
      reason: cleanStr(entry.reason, 400),
      actor_uid: actor.uid,
      actor_name: cleanStr(actor.displayName, 120) || 'Staff',
    });
    if (error) console.warn('Energy audit write skipped:', error.message);
  } catch (error) {
    console.warn('Energy audit write skipped:', error);
  }
}

export async function saveEnergyMeterReading(
  actor: UserProfile,
  input: EnergyMeterReadingInput,
  options?: { isEdit?: boolean }
): Promise<string> {
  assertSupabaseConfigured();
  const id = makeEnergyDocId(input.reading_date);

  const { data: existing, error: lookupError } = await supabase
    .from('energy_meter_readings')
    .select('id, total_kwh')
    .eq('id', id)
    .maybeSingle();
  if (lookupError) handleDbError(lookupError, OperationType.GET, `energy_meter_readings/${id}`);

  const exists = Boolean(existing);
  if (exists && !options?.isEdit) {
    throw new Error(`DUPLICATE_ENERGY_READING:${id}`);
  }
  const oldTotal = exists ? numOrNull((existing as Record<string, unknown>).total_kwh) : null;

  const body = {
    reading_time: cleanStr(input.reading_time, 16),
    total_kwh: Math.max(0, Number(input.total_kwh) || 0),
    peak_kwh: Math.max(0, Number(input.peak_kwh) || 0),
    off_peak_kwh: Math.max(0, Number(input.off_peak_kwh) || 0),
    kvah: numOrNull(input.kvah),
    kvarh: numOrNull(input.kvarh),
    power_factor: numOrNull(input.power_factor),
    load_kw: numOrNull(input.load_kw),
    meter_reset: Boolean(input.meter_reset),
    reset_note: cleanStr(input.reset_note, 300),
    remarks: cleanStr(input.remarks, 600),
    operator_name: cleanStr(input.operator_name, 120) || actor.displayName,
    updated_by: actor.uid,
  };

  if (exists) {
    const { error } = await supabase.from('energy_meter_readings').update(body).eq('id', id);
    if (error) handleDbError(error, OperationType.UPDATE, `energy_meter_readings/${id}`);
    await writeEnergyAudit(actor, {
      reading_id: id,
      reading_date: input.reading_date,
      action: input.meter_reset ? 'meter_reset' : 'edit',
      old_total_kwh: oldTotal,
      new_total_kwh: body.total_kwh,
      reason: body.reset_note || body.remarks || 'Edited ST Energy Meter reading',
    });
    await logAudit(actor, 'UPDATE_ENERGY_READING', 'energy_meter_readings', id, `Updated ST meter reading (${input.reading_date})`);
  } else {
    const { error } = await supabase.from('energy_meter_readings').insert({
      id,
      reading_date: input.reading_date,
      ...body,
      created_by: actor.uid,
    });
    if (error) handleDbError(error, OperationType.CREATE, `energy_meter_readings/${id}`);
    if (input.meter_reset) {
      await writeEnergyAudit(actor, {
        reading_id: id,
        reading_date: input.reading_date,
        action: 'meter_reset',
        old_total_kwh: null,
        new_total_kwh: body.total_kwh,
        reason: body.reset_note || 'Meter reset/replacement',
      });
    }
    await logAudit(actor, 'CREATE_ENERGY_READING', 'energy_meter_readings', id, `Added ST meter reading (${input.reading_date})`);
  }
  return id;
}

export async function deleteEnergyMeterReading(admin: UserProfile, target: EnergyMeterReading): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.from('energy_meter_readings').delete().eq('id', target.id);
  if (error) handleDbError(error, OperationType.DELETE, `energy_meter_readings/${target.id}`);
  await writeEnergyAudit(admin, {
    reading_id: target.id,
    reading_date: target.reading_date,
    action: 'delete',
    old_total_kwh: target.total_kwh,
    new_total_kwh: null,
    reason: 'Deleted by Admin',
  });
  await logAudit(admin, 'DELETE_ENERGY_READING', 'energy_meter_readings', target.id, `Deleted reading (${target.reading_date})`);
}

export async function fetchElectricityTariffs(): Promise<ElectricityTariff[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('electricity_tariffs')
    .select('*')
    .order('effective_start', { ascending: false })
    .limit(100);
  if (error) handleDbError(error, OperationType.LIST, 'electricity_tariffs');
  return (data ?? [])
    .map((r) => normalizeRowNumbers(r as ElectricityTariff, TARIFF_NUMERIC_KEYS))
    .sort((a, b) => b.effective_start.localeCompare(a.effective_start));
}

export async function saveElectricityTariff(
  admin: UserProfile,
  input: ElectricityTariffInput,
  existingId?: string
): Promise<string> {
  assertSupabaseConfigured();
  const id = existingId || generateSafeId('trf');
  const body = {
    name: cleanStr(input.name, 120) || 'Tariff Schedule',
    effective_start: input.effective_start,
    effective_end: input.effective_end && /^\d{4}-\d{2}-\d{2}$/.test(input.effective_end) ? input.effective_end : null,
    peak_rate: numOrNull(input.peak_rate),
    off_peak_rate: numOrNull(input.off_peak_rate),
    flat_rate: numOrNull(input.flat_rate),
    demand_charge: numOrNull(input.demand_charge),
    demand_unit: input.demand_unit,
    fixed_charge: numOrNull(input.fixed_charge),
    meter_rent: numOrNull(input.meter_rent),
    pf_penalty_rate: numOrNull(input.pf_penalty_rate),
    vat_percent: numOrNull(input.vat_percent),
    other_charges: numOrNull(input.other_charges),
    updated_by: admin.uid,
  };

  if (existingId) {
    const { error } = await supabase.from('electricity_tariffs').update(body).eq('id', id);
    if (error) handleDbError(error, OperationType.UPDATE, `electricity_tariffs/${id}`);
    await logAudit(admin, 'UPDATE_TARIFF', 'electricity_tariffs', id, `Updated tariff ${body.name}`);
  } else {
    const { error } = await supabase.from('electricity_tariffs').insert({
      id,
      ...body,
      created_by: admin.uid,
    });
    if (error) handleDbError(error, OperationType.CREATE, `electricity_tariffs/${id}`);
    await logAudit(admin, 'CREATE_TARIFF', 'electricity_tariffs', id, `Created tariff ${body.name}`);
  }
  return id;
}

export async function deleteElectricityTariff(admin: UserProfile, id: string): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.from('electricity_tariffs').delete().eq('id', id);
  if (error) handleDbError(error, OperationType.DELETE, `electricity_tariffs/${id}`);
  await logAudit(admin, 'DELETE_TARIFF', 'electricity_tariffs', id, `Deleted tariff ${id}`);
}

export async function fetchEnergyMeterSettings(): Promise<EnergyMeterSettings> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('energy_meter_settings')
    .select('*')
    .eq('id', 'main_315kva')
    .maybeSingle();
  if (error) handleDbError(error, OperationType.GET, 'energy_meter_settings/main_315kva');
  if (data) {
    const normalized = normalizeRowNumbers(data as EnergyMeterSettings, ENERGY_SETTINGS_NUMERIC_KEYS);
    return { ...DEFAULT_ENERGY_SETTINGS, ...normalized };
  }
  return DEFAULT_ENERGY_SETTINGS;
}

export async function saveEnergyMeterSettings(
  admin: UserProfile,
  settings: Omit<EnergyMeterSettings, 'updated_by' | 'updated_at'>
): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.from('energy_meter_settings').upsert({
    id: 'main_315kva',
    transformer_capacity_kva: Math.max(1, Number(settings.transformer_capacity_kva) || 315),
    system_voltage_hv: cleanStr(settings.system_voltage_hv, 40) || '11 kV',
    system_voltage_lv: cleanStr(settings.system_voltage_lv, 40) || '415 V',
    meter_name: cleanStr(settings.meter_name, 80) || 'ST Energy Meter',
    tolerance_kwh: numOrNull(settings.tolerance_kwh) ?? 1,
    target_pf: numOrNull(settings.target_pf) ?? 0.9,
    load_normal_pct: numOrNull(settings.load_normal_pct) ?? 50,
    load_high_pct: numOrNull(settings.load_high_pct) ?? 80,
    no_load_loss_kw: numOrNull(settings.no_load_loss_kw),
    full_load_loss_kw: numOrNull(settings.full_load_loss_kw),
    updated_by: admin.uid,
  });
  if (error) handleDbError(error, OperationType.WRITE, 'energy_meter_settings/main_315kva');
  await logAudit(admin, 'UPDATE_ENERGY_SETTINGS', 'energy_meter_settings', 'main_315kva', 'Updated 315 kVA transformer settings');
}

export async function fetchEnergyAuditLogs(): Promise<EnergyAuditLog[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from('energy_audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) handleDbError(error, OperationType.LIST, 'energy_audit_logs');
  return (data ?? []).map((r) => normalizeRowNumbers(r as EnergyAuditLog, ENERGY_AUDIT_NUMERIC_KEYS));
}
