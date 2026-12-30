import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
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
import { db, generateSafeId, handleFirestoreError, OperationType } from './firebase';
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

export async function logAudit(
  actor: Pick<UserProfile, 'uid' | 'displayName' | 'role'>,
  action: string,
  targetType: string,
  targetId: string,
  summary: string
): Promise<void> {
  const id = generateSafeId('aud');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      actorUid: actor.uid,
      actorName: (actor.displayName || 'Staff').slice(0, 80),
      actorRole: actor.role,
      action: action.slice(0, 60),
      targetType: targetType.slice(0, 40),
      targetId: targetId.slice(0, 128),
      summary: summary.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Audit log write skipped:', error);
  }
}

export async function ensureOrClaimUserProfile(authUser: {
  uid: string;
  email: string;
  displayName: string | null;
}): Promise<{ profile: UserProfile | null; pendingRequest: AccessRequest | null }> {
  const lowerEmail = authUser.email.trim().toLowerCase();
  const userRef = doc(db, 'users', authUser.uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${authUser.uid}`);
  }

  if (existingSnap.exists()) {
    return { profile: existingSnap.data() as UserProfile, pendingRequest: null };
  }

  const rawName =
    authUser.displayName && authUser.displayName.trim().length >= 2
      ? authUser.displayName.trim()
      : lowerEmail.split('@')[0].replace(/[._-]+/g, ' ');
  const safeName = rawName.length >= 2 ? rawName.slice(0, 80) : 'CSE Staff';

  if (lowerEmail === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    try {
      await setDoc(userRef, {
        uid: authUser.uid,
        email: lowerEmail,
        displayName: safeName,
        role: 'admin' as UserRole,
        status: 'active' as UserStatus,
        department: 'Substation Administration',
        inviteId: 'bootstrap-admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${authUser.uid}`);
    }
    const createdSnap = await getDoc(userRef);
    const created = createdSnap.data() as UserProfile;
    await logAudit(created, 'BOOTSTRAP_ADMIN', 'users', authUser.uid, `Initialized Admin (${lowerEmail})`);
    return { profile: created, pendingRequest: null };
  }

  let inviteSnap;
  try {
    const inviteQ = query(collection(db, 'invites'), where('email', '==', lowerEmail), limit(10));
    inviteSnap = await getDocs(inviteQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'invites');
  }

  const match = inviteSnap.docs.find((d) => {
    const v = d.data();
    return v.active === true && v.claimed === false;
  });

  if (match) {
    const inv = match.data();
    try {
      const batch = writeBatch(db);
      batch.set(userRef, {
        uid: authUser.uid,
        email: lowerEmail,
        displayName: String(inv.displayName || safeName).slice(0, 80),
        role: inv.role as UserRole,
        status: 'active' as UserStatus,
        department: String(inv.department || 'Operations').slice(0, 60),
        inviteId: match.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'invites', match.id), {
        claimed: true,
        claimedBy: authUser.uid,
        active: false,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${authUser.uid}`);
    }
    const claimedSnap = await getDoc(userRef);
    const claimed = claimedSnap.data() as UserProfile;
    await logAudit(claimed, 'INVITE_CLAIMED', 'invites', match.id, `Claimed ${claimed.role} invite`);
    return { profile: claimed, pendingRequest: null };
  }

  let reqSnap;
  try {
    reqSnap = await getDoc(doc(db, 'access_requests', authUser.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `access_requests/${authUser.uid}`);
  }

  if (reqSnap.exists()) {
    return {
      profile: null,
      pendingRequest: { id: reqSnap.id, ...(reqSnap.data() as Omit<AccessRequest, 'id'>) },
    };
  }
  return { profile: null, pendingRequest: null };
}

export async function submitAccessRequest(params: {
  uid: string;
  email: string;
  displayName: string;
  department: string;
  reason: string;
}): Promise<AccessRequest> {
  try {
    await setDoc(doc(db, 'access_requests', params.uid), {
      uid: params.uid,
      email: params.email.trim().toLowerCase(),
      displayName: params.displayName.trim().slice(0, 80),
      department: params.department.trim().slice(0, 60) || 'Operations',
      reason: params.reason.trim().slice(0, 300) || 'CSE Utility Log Management access request',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `access_requests/${params.uid}`);
  }
  const snap = await getDoc(doc(db, 'access_requests', params.uid));
  return { id: snap.id, ...(snap.data() as Omit<AccessRequest, 'id'>) };
}

export async function fetchCollectionRows(colName: SumsCollection): Promise<SumsRecord[]> {
  try {
    const q = query(collection(db, colName), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

export async function saveModuleRecord(
  actor: UserProfile,
  colName: SumsCollection,
  rawValues: Record<string, unknown>,
  existingId?: string
): Promise<string> {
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

  try {
    if (existingId) {
      await updateDoc(doc(db, colName, id), {
        ...payload,
        updated_at: serverTimestamp(),
      });
      await logAudit(actor, `UPDATE_${colName.toUpperCase()}`, colName, id, `Updated ${colName} record`);
    } else {
      await setDoc(doc(db, colName, id), {
        ...payload,
        created_by: actor.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      await logAudit(actor, `CREATE_${colName.toUpperCase()}`, colName, id, `Created ${colName} record`);
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, `${colName}/${id}`);
  }
  return id;
}

export async function deleteModuleRecord(
  actor: UserProfile,
  colName: SumsCollection,
  id: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, colName, id));
    await logAudit(actor, `DELETE_${colName.toUpperCase()}`, colName, id, `Deleted ${colName} record`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${colName}/${id}`);
  }
}

// Admin Access Control queries
export async function fetchUsers(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function fetchInvites(): Promise<StaffInvite[]> {
  try {
    const snap = await getDocs(query(collection(db, 'invites'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffInvite, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'invites');
  }
}

export async function fetchAccessRequests(): Promise<AccessRequest[]> {
  try {
    const snap = await getDocs(query(collection(db, 'access_requests'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AccessRequest, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'access_requests');
  }
}

export async function fetchAuditLogs(): Promise<AuditLog[]> {
  try {
    const snap = await getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }
}

export async function createStaffInvite(
  admin: UserProfile,
  input: { email: string; displayName: string; department: string; role: UserRole }
): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const id = generateSafeId('inv');
  try {
    await setDoc(doc(db, 'invites', id), {
      email,
      displayName: input.displayName.trim().slice(0, 80),
      department: input.department.trim().slice(0, 60) || 'Operations',
      role: input.role,
      active: true,
      claimed: false,
      claimedBy: '',
      createdBy: admin.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit(admin, 'CREATE_INVITE', 'invites', id, `Invited ${email} as ${input.role}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invites/${id}`);
  }
  return id;
}

export async function toggleStaffInvite(admin: UserProfile, inv: StaffInvite): Promise<void> {
  try {
    await updateDoc(doc(db, 'invites', inv.id), {
      active: !inv.active,
      updatedAt: serverTimestamp(),
    });
    await logAudit(admin, 'UPDATE_INVITE', 'invites', inv.id, `${inv.active ? 'Paused' : 'Enabled'} invite ${inv.email}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invites/${inv.id}`);
  }
}

export async function deleteStaffInvite(admin: UserProfile, inv: StaffInvite): Promise<void> {
  try {
    await deleteDoc(doc(db, 'invites', inv.id));
    await logAudit(admin, 'DELETE_INVITE', 'invites', inv.id, `Removed invite ${inv.email}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `invites/${inv.id}`);
  }
}

export async function updateUserRoleOrStatus(
  admin: UserProfile,
  target: UserProfile,
  role: UserRole,
  status: UserStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', target.uid), {
      role,
      status,
      updatedAt: serverTimestamp(),
    });
    await logAudit(admin, 'UPDATE_USER_ROLE', 'users', target.uid, `Set ${target.email} → ${role} (${status})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${target.uid}`);
  }
}

export async function deleteUserProfile(admin: UserProfile, target: UserProfile): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', target.uid));
    await logAudit(admin, 'DELETE_USER', 'users', target.uid, `Removed user ${target.email}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${target.uid}`);
  }
}

export async function approveAccessRequest(
  admin: UserProfile,
  req: AccessRequest,
  role: UserRole
): Promise<void> {
  const inviteId = generateSafeId('inv');
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'access_requests', req.id), {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'invites', inviteId), {
      email: req.email.toLowerCase(),
      displayName: req.displayName.slice(0, 80),
      department: req.department.slice(0, 60) || 'Operations',
      role,
      active: true,
      claimed: false,
      claimedBy: '',
      createdBy: admin.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAudit(admin, 'APPROVE_REQUEST', 'access_requests', req.id, `Approved ${req.email} as ${role}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `access_requests/${req.id}`);
  }
}

export async function rejectAccessRequest(admin: UserProfile, req: AccessRequest): Promise<void> {
  try {
    await updateDoc(doc(db, 'access_requests', req.id), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
    await logAudit(admin, 'REJECT_REQUEST', 'access_requests', req.id, `Rejected ${req.email}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `access_requests/${req.id}`);
  }
}

// Explicit one-time sample data button for Admin (never runs automatically!)
export async function seedSampleSumsData(admin: UserProfile): Promise<void> {
  const d = dhakaToday();
  try {
    const batch1 = writeBatch(db);
    batch1.set(doc(db, 'generators', 'gen-main-01'), {
      name: 'Main DG-315 kVA',
      capacity_kva: 315,
      rated_pf: 0.8,
      tank_capacity: 1500,
      meter_available: true,
      service_hours: 250,
      created_by: admin.uid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await batch1.commit();
    await logAudit(admin, 'SEED_SAMPLE_DATA', 'generators', 'gen-main-01', 'Loaded starter generator record');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'generators');
  }
}

export function formatTimestamp(ts: Timestamp | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  try {
    return ts.toDate().toLocaleString(undefined, {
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
// Monthly Generator Fuel Management (Firestore)
// ─────────────────────────────────────────────
export async function fetchMonthlyGeneratorReports(): Promise<MonthlyGeneratorReport[]> {
  try {
    const q = query(collection(db, 'monthly_generator_reports'), limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MonthlyGeneratorReport, 'id'>) }))
      .sort((a, b) => (b.report_year - a.report_year) || (b.report_month - a.report_month) || a.generator_id.localeCompare(b.generator_id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'monthly_generator_reports');
  }
}

export async function saveMonthlyGeneratorReport(
  actor: UserProfile,
  input: MonthlyGeneratorReportInput,
  options?: { allowOverwrite?: boolean }
): Promise<{ id: string; overwritten: boolean }> {
  const monthStr = String(input.report_month).padStart(2, '0');
  const id = makeReportDocId(input.generator_id, input.report_year, input.report_month);
  const docRef = doc(db, 'monthly_generator_reports', id);

  let exists = false;
  try {
    const snap = await getDoc(docRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `monthly_generator_reports/${id}`);
  }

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
    updated_at: serverTimestamp(),
  };

  try {
    if (exists) {
      await updateDoc(docRef, body);
      await logAudit(
        actor,
        'UPDATE_MONTHLY_GEN_REPORT',
        'monthly_generator_reports',
        id,
        `Updated ${input.generator_name} (${input.report_year}-${monthStr})`
      );
    } else {
      await setDoc(docRef, {
        generator_id: input.generator_id,
        report_year: input.report_year,
        report_month: input.report_month,
        month_str: monthStr,
        ...body,
        created_by: actor.uid,
        created_at: serverTimestamp(),
      });
      await logAudit(
        actor,
        'CREATE_MONTHLY_GEN_REPORT',
        'monthly_generator_reports',
        id,
        `Created ${input.generator_name} (${input.report_year}-${monthStr})`
      );
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, `monthly_generator_reports/${id}`);
  }

  return { id, overwritten: exists };
}

export async function deleteMonthlyGeneratorReport(actor: UserProfile, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'monthly_generator_reports', id));
    await logAudit(actor, 'DELETE_MONTHLY_GEN_REPORT', 'monthly_generator_reports', id, `Deleted monthly generator report ${id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `monthly_generator_reports/${id}`);
  }
}

export async function fetchGeneratorThresholds(): Promise<Record<string, GeneratorThreshold>> {
  const result: Record<string, GeneratorThreshold> = { ...DEFAULT_THRESHOLDS };
  try {
    const snap = await getDocs(query(collection(db, 'generator_thresholds'), limit(20)));
    snap.docs.forEach((d) => {
      const data = d.data() as GeneratorThreshold;
      result[d.id] = data;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'generator_thresholds');
  }
  return result;
}

export async function saveGeneratorThreshold(
  admin: UserProfile,
  threshold: Omit<GeneratorThreshold, 'created_by' | 'created_at' | 'updated_at'>
): Promise<void> {
  const id = threshold.generator_id;
  const docRef = doc(db, 'generator_thresholds', id);
  let exists = false;
  try {
    exists = (await getDoc(docRef)).exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `generator_thresholds/${id}`);
  }

  const body = {
    max_lph: numOrNull(threshold.max_lph),
    min_lph: numOrNull(threshold.min_lph),
    max_sfc: numOrNull(threshold.max_sfc),
    min_kwh_per_l: numOrNull(threshold.min_kwh_per_l),
    max_load_pct: numOrNull(threshold.max_load_pct),
    warning_ratio: numOrNull(threshold.warning_ratio) ?? 0.85,
    updated_at: serverTimestamp(),
  };

  try {
    if (exists) {
      await updateDoc(docRef, body);
    } else {
      await setDoc(docRef, {
        generator_id: id,
        ...body,
        created_by: admin.uid,
        created_at: serverTimestamp(),
      });
    }
    await logAudit(admin, 'UPDATE_GEN_THRESHOLD', 'generator_thresholds', id, `Updated alert limits for ${id}`);
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, `generator_thresholds/${id}`);
  }
}

// ─────────────────────────────────────────────
// Daily Generator Logbook, Maintenance & Audit History
// ─────────────────────────────────────────────
export async function fetchDailyGeneratorLogs(): Promise<DailyGeneratorLog[]> {
  try {
    const snap = await getDocs(query(collection(db, 'generator_daily_logs'), limit(1000)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<DailyGeneratorLog, 'id'>) }))
      .sort((a, b) => a.log_date.localeCompare(b.log_date) || a.generator_id.localeCompare(b.generator_id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'generator_daily_logs');
  }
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
    await setDoc(doc(db, 'generator_hour_meter_history', id), {
      daily_log_id: entry.daily_log_id,
      generator_id: entry.generator_id,
      log_date: entry.log_date,
      action: entry.action,
      old_reading: entry.old_reading,
      new_reading: entry.new_reading,
      reason: cleanStr(entry.reason, 400),
      actor_uid: actor.uid,
      actor_name: cleanStr(actor.displayName, 120) || 'Staff',
      created_at: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Hour meter history write skipped:', error);
  }
}

async function recalculateAndPersistChain(
  actor: UserProfile,
  generatorId: string,
  allGenLogs: DailyGeneratorLog[]
): Promise<number> {
  const updates = recomputeGeneratorChain(allGenLogs).filter((u) => u.changed);
  if (updates.length === 0) return 0;

  // Apply in safe batches (Firestore batch limit = 500)
  for (let i = 0; i < updates.length; i += 400) {
    const chunk = updates.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const u of chunk) {
      batch.update(doc(db, 'generator_daily_logs', u.id), {
        prev_hour_reading: u.prev_hour_reading,
        daily_running_hours: u.daily_running_hours,
        cumulative_hours: u.cumulative_hours,
        updated_by: actor.uid,
        updated_at: serverTimestamp(),
      });
    }
    await batch.commit();
  }
  return updates.length;
}

export async function saveDailyGeneratorLog(
  actor: UserProfile,
  input: DailyGeneratorLogInput,
  options?: { isEdit?: boolean }
): Promise<{ id: string; recalculatedCount: number }> {
  const id = makeDailyLogDocId(input.generator_id, input.log_date);
  const docRef = doc(db, 'generator_daily_logs', id);

  let existingSnap;
  try {
    existingSnap = await getDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `generator_daily_logs/${id}`);
  }

  const exists = existingSnap.exists();
  if (exists && !options?.isEdit) {
    throw new Error(`DUPLICATE_DAILY_LOG:${id}`);
  }

  const oldReading = exists ? numOrNull(existingSnap.data()?.curr_hour_reading) : null;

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
    updated_at: serverTimestamp(),
  };

  try {
    if (exists) {
      await updateDoc(docRef, body);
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
      await setDoc(docRef, {
        generator_id: input.generator_id,
        log_date: input.log_date,
        ...body,
        created_by: actor.uid,
        created_at: serverTimestamp(),
      });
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
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, `generator_daily_logs/${id}`);
  }

  // Recalculate all subsequent records for this generator automatically
  const genSnap = await getDocs(query(collection(db, 'generator_daily_logs'), where('generator_id', '==', input.generator_id), limit(1000)));
  const allGenLogs = genSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DailyGeneratorLog, 'id'>) }));
  const recalculatedCount = await recalculateAndPersistChain(actor, input.generator_id, allGenLogs);

  return { id, recalculatedCount };
}

export async function deleteDailyGeneratorLog(actor: UserProfile, target: DailyGeneratorLog): Promise<number> {
  try {
    await deleteDoc(doc(db, 'generator_daily_logs', target.id));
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
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `generator_daily_logs/${target.id}`);
  }

  const genSnap = await getDocs(query(collection(db, 'generator_daily_logs'), where('generator_id', '==', target.generator_id), limit(1000)));
  const remaining = genSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DailyGeneratorLog, 'id'>) }));
  return recalculateAndPersistChain(actor, target.generator_id, remaining);
}

export async function fetchGeneratorMaintenanceLogs(): Promise<GeneratorMaintenanceLog[]> {
  try {
    const snap = await getDocs(query(collection(db, 'generator_maintenance_logs'), limit(500)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GeneratorMaintenanceLog, 'id'>) }))
      .sort((a, b) => (b.last_service_date || '').localeCompare(a.last_service_date || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'generator_maintenance_logs');
  }
}

export async function saveGeneratorMaintenanceLog(
  actor: UserProfile,
  input: GeneratorMaintenanceLogInput,
  existingId?: string
): Promise<string> {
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
    updated_at: serverTimestamp(),
  };

  try {
    if (existingId) {
      await updateDoc(doc(db, 'generator_maintenance_logs', id), body);
      await logAudit(actor, 'UPDATE_GEN_MAINT', 'generator_maintenance_logs', id, `Updated ${input.task_type} for ${input.generator_name}`);
    } else {
      await setDoc(doc(db, 'generator_maintenance_logs', id), {
        generator_id: input.generator_id,
        ...body,
        created_by: actor.uid,
        created_at: serverTimestamp(),
      });
      await logAudit(actor, 'CREATE_GEN_MAINT', 'generator_maintenance_logs', id, `Logged ${input.task_type} for ${input.generator_name}`);
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, `generator_maintenance_logs/${id}`);
  }
  return id;
}

export async function deleteGeneratorMaintenanceLog(admin: UserProfile, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'generator_maintenance_logs', id));
    await logAudit(admin, 'DELETE_GEN_MAINT', 'generator_maintenance_logs', id, `Deleted maintenance log ${id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `generator_maintenance_logs/${id}`);
  }
}

export async function fetchHourMeterHistory(): Promise<HourMeterHistory[]> {
  try {
    const snap = await getDocs(query(collection(db, 'generator_hour_meter_history'), orderBy('created_at', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HourMeterHistory, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'generator_hour_meter_history');
  }
}

// ─────────────────────────────────────────────
// Smart Energy Meter & 315 kVA Transformer Management
// ─────────────────────────────────────────────
export async function fetchEnergyMeterReadings(): Promise<EnergyMeterReading[]> {
  try {
    const snap = await getDocs(query(collection(db, 'energy_meter_readings'), limit(1000)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<EnergyMeterReading, 'id'>) }))
      .sort((a, b) => a.reading_date.localeCompare(b.reading_date));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'energy_meter_readings');
  }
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
    await setDoc(doc(db, 'energy_audit_logs', id), {
      reading_id: entry.reading_id,
      reading_date: entry.reading_date,
      action: entry.action,
      old_total_kwh: entry.old_total_kwh,
      new_total_kwh: entry.new_total_kwh,
      reason: cleanStr(entry.reason, 400),
      actor_uid: actor.uid,
      actor_name: cleanStr(actor.displayName, 120) || 'Staff',
      created_at: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Energy audit write skipped:', error);
  }
}

export async function saveEnergyMeterReading(
  actor: UserProfile,
  input: EnergyMeterReadingInput,
  options?: { isEdit?: boolean }
): Promise<string> {
  const id = makeEnergyDocId(input.reading_date);
  const docRef = doc(db, 'energy_meter_readings', id);
  let snap;
  try {
    snap = await getDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `energy_meter_readings/${id}`);
  }
  const exists = snap.exists();
  if (exists && !options?.isEdit) {
    throw new Error(`DUPLICATE_ENERGY_READING:${id}`);
  }
  const oldTotal = exists ? numOrNull(snap.data()?.total_kwh) : null;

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
    updated_at: serverTimestamp(),
  };

  try {
    if (exists) {
      await updateDoc(docRef, body);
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
      await setDoc(docRef, {
        reading_date: input.reading_date,
        ...body,
        created_by: actor.uid,
        created_at: serverTimestamp(),
      });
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
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, `energy_meter_readings/${id}`);
  }
  return id;
}

export async function deleteEnergyMeterReading(admin: UserProfile, target: EnergyMeterReading): Promise<void> {
  try {
    await deleteDoc(doc(db, 'energy_meter_readings', target.id));
    await writeEnergyAudit(admin, {
      reading_id: target.id,
      reading_date: target.reading_date,
      action: 'delete',
      old_total_kwh: target.total_kwh,
      new_total_kwh: null,
      reason: 'Deleted by Admin',
    });
    await logAudit(admin, 'DELETE_ENERGY_READING', 'energy_meter_readings', target.id, `Deleted reading (${target.reading_date})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `energy_meter_readings/${target.id}`);
  }
}

export async function fetchElectricityTariffs(): Promise<ElectricityTariff[]> {
  try {
    const snap = await getDocs(query(collection(db, 'electricity_tariffs'), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ElectricityTariff, 'id'>) }))
      .sort((a, b) => b.effective_start.localeCompare(a.effective_start));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'electricity_tariffs');
  }
}

export async function saveElectricityTariff(
  admin: UserProfile,
  input: ElectricityTariffInput,
  existingId?: string
): Promise<string> {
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
    updated_at: serverTimestamp(),
  };
  try {
    if (existingId) {
      await updateDoc(doc(db, 'electricity_tariffs', id), body);
      await logAudit(admin, 'UPDATE_TARIFF', 'electricity_tariffs', id, `Updated tariff ${body.name}`);
    } else {
      await setDoc(doc(db, 'electricity_tariffs', id), {
        ...body,
        created_by: admin.uid,
        created_at: serverTimestamp(),
      });
      await logAudit(admin, 'CREATE_TARIFF', 'electricity_tariffs', id, `Created tariff ${body.name}`);
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, `electricity_tariffs/${id}`);
  }
  return id;
}

export async function deleteElectricityTariff(admin: UserProfile, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'electricity_tariffs', id));
    await logAudit(admin, 'DELETE_TARIFF', 'electricity_tariffs', id, `Deleted tariff ${id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `electricity_tariffs/${id}`);
  }
}

export async function fetchEnergyMeterSettings(): Promise<EnergyMeterSettings> {
  try {
    const snap = await getDoc(doc(db, 'energy_meter_settings', 'main_315kva'));
    if (snap.exists()) {
      return { ...DEFAULT_ENERGY_SETTINGS, ...(snap.data() as EnergyMeterSettings) };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'energy_meter_settings/main_315kva');
  }
  return DEFAULT_ENERGY_SETTINGS;
}

export async function saveEnergyMeterSettings(
  admin: UserProfile,
  settings: Omit<EnergyMeterSettings, 'updated_by' | 'updated_at'>
): Promise<void> {
  try {
    await setDoc(doc(db, 'energy_meter_settings', 'main_315kva'), {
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
      updated_at: serverTimestamp(),
    });
    await logAudit(admin, 'UPDATE_ENERGY_SETTINGS', 'energy_meter_settings', 'main_315kva', 'Updated 315 kVA transformer settings');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'energy_meter_settings/main_315kva');
  }
}

export async function fetchEnergyAuditLogs(): Promise<EnergyAuditLog[]> {
  try {
    const snap = await getDocs(query(collection(db, 'energy_audit_logs'), orderBy('created_at', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EnergyAuditLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'energy_audit_logs');
  }
}
