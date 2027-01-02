import { supabase, isSupabaseConfigured } from '../supabase';
import type { SavedCalculation, StandardProfileId, UnitSystem } from './types';

export interface CalculatorPreferences {
  favorites: string[];
  recentIds: string[];
  defaultStandard: StandardProfileId;
  defaultUnit: UnitSystem;
}

const DEFAULT_PREFS: CalculatorPreferences = {
  favorites: ['cable_sizing', 'power_1ph_3ph', 'transformer_sizing_efficiency', 'breaker_selector'],
  recentIds: [],
  defaultStandard: 'BNBC_2020',
  defaultUnit: 'SI',
};

const MAX_HISTORY = 100;
const MAX_RECENT = 10;

// In-memory cache so we never spam Supabase if optional migration 004 isn't installed yet
let cloudSyncAvailable: boolean | null = null;

function prefsKey(uid: string) {
  return `cse-calc-prefs:${uid || 'anon'}`;
}

function historyKey(uid: string) {
  return `cse-calc-history:${uid || 'anon'}`;
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; status?: number };
  const code = String(e.code ?? '').toUpperCase();
  const msg = String(e.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    e.status === 404 ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

export function loadLocalPrefs(uid: string): CalculatorPreferences {
  try {
    const raw = localStorage.getItem(prefsKey(uid));
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<CalculatorPreferences>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : DEFAULT_PREFS.favorites,
      recentIds: Array.isArray(parsed.recentIds) ? parsed.recentIds : [],
      defaultStandard: parsed.defaultStandard ?? 'BNBC_2020',
      defaultUnit: parsed.defaultUnit ?? 'SI',
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveLocalPrefs(uid: string, prefs: CalculatorPreferences): void {
  try {
    localStorage.setItem(prefsKey(uid), JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalHistory(uid: string): SavedCalculation[] {
  try {
    const raw = localStorage.getItem(historyKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedCalculation[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalHistory(uid: string, items: SavedCalculation[]): void {
  try {
    localStorage.setItem(historyKey(uid), JSON.stringify(items.slice(0, MAX_HISTORY)));
  } catch {
    // ignore storage quota errors
  }
}

export async function syncPrefsFromCloud(uid: string): Promise<{ prefs: CalculatorPreferences; cloudConnected: boolean }> {
  const local = loadLocalPrefs(uid);
  if (!isSupabaseConfigured || !uid || cloudSyncAvailable === false) {
    return { prefs: local, cloudConnected: false };
  }
  try {
    const { data, error } = await supabase
      .from('calculator_preferences')
      .select('favorites, recent_ids, default_standard, default_unit')
      .eq('user_id', uid)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        cloudSyncAvailable = false;
        return { prefs: local, cloudConnected: false };
      }
      return { prefs: local, cloudConnected: false };
    }

    cloudSyncAvailable = true;
    if (!data) return { prefs: local, cloudConnected: true };

    const merged: CalculatorPreferences = {
      favorites: Array.isArray(data.favorites) ? data.favorites : local.favorites,
      recentIds: Array.isArray(data.recent_ids) ? data.recent_ids : local.recentIds,
      defaultStandard: (data.default_standard as StandardProfileId) || local.defaultStandard,
      defaultUnit: (data.default_unit as UnitSystem) || local.defaultUnit,
    };
    saveLocalPrefs(uid, merged);
    return { prefs: merged, cloudConnected: true };
  } catch {
    return { prefs: local, cloudConnected: false };
  }
}

export async function persistPrefs(uid: string, prefs: CalculatorPreferences): Promise<void> {
  const trimmed: CalculatorPreferences = {
    ...prefs,
    recentIds: prefs.recentIds.slice(0, MAX_RECENT),
  };
  saveLocalPrefs(uid, trimmed);
  if (!isSupabaseConfigured || !uid || cloudSyncAvailable === false) return;
  try {
    const { error } = await supabase.from('calculator_preferences').upsert(
      {
        user_id: uid,
        favorites: trimmed.favorites,
        recent_ids: trimmed.recentIds,
        default_standard: trimmed.defaultStandard,
        default_unit: trimmed.defaultUnit,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error && isMissingTableError(error)) {
      cloudSyncAvailable = false;
    }
  } catch {
    // silently stay local
  }
}

export async function syncHistoryFromCloud(uid: string): Promise<{ history: SavedCalculation[]; cloudConnected: boolean }> {
  const local = loadLocalHistory(uid);
  if (!isSupabaseConfigured || !uid || cloudSyncAvailable === false) {
    return { history: local, cloudConnected: false };
  }
  try {
    const { data, error } = await supabase
      .from('calculator_history')
      .select('id, calc_id, calc_title, category, standard_profile, inputs, outputs, formula_summary, status, note, created_at')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(MAX_HISTORY);

    if (error) {
      if (isMissingTableError(error)) {
        cloudSyncAvailable = false;
        return { history: local, cloudConnected: false };
      }
      return { history: local, cloudConnected: false };
    }

    cloudSyncAvailable = true;
    if (!data) return { history: local, cloudConnected: true };

    const cloudItems: SavedCalculation[] = data.map((row) => ({
      id: String(row.id),
      calcId: String(row.calc_id),
      calcTitle: String(row.calc_title),
      category: row.category as SavedCalculation['category'],
      standardProfile: row.standard_profile as StandardProfileId,
      inputs: (row.inputs ?? {}) as SavedCalculation['inputs'],
      outputs: (row.outputs ?? []) as SavedCalculation['outputs'],
      formulaSummary: String(row.formula_summary ?? ''),
      status: (row.status ?? 'ok') as SavedCalculation['status'],
      note: row.note ? String(row.note) : undefined,
      createdAt: String(row.created_at),
    }));

    // Merge local-only records (by id) with cloud items
    const seen = new Set(cloudItems.map((i) => i.id));
    const merged = [...cloudItems, ...local.filter((i) => !seen.has(i.id))].slice(0, MAX_HISTORY);
    saveLocalHistory(uid, merged);
    return { history: merged, cloudConnected: true };
  } catch {
    return { history: local, cloudConnected: false };
  }
}

export async function addHistoryEntry(uid: string, entry: SavedCalculation): Promise<SavedCalculation[]> {
  const current = loadLocalHistory(uid);
  const next = [entry, ...current.filter((i) => i.id !== entry.id)].slice(0, MAX_HISTORY);
  saveLocalHistory(uid, next);

  if (isSupabaseConfigured && uid && cloudSyncAvailable !== false) {
    try {
      const { error } = await supabase.from('calculator_history').insert({
        id: entry.id,
        user_id: uid,
        calc_id: entry.calcId,
        calc_title: entry.calcTitle,
        category: entry.category,
        standard_profile: entry.standardProfile,
        inputs: entry.inputs,
        outputs: entry.outputs,
        formula_summary: entry.formulaSummary,
        status: entry.status,
        note: entry.note ?? null,
        created_at: entry.createdAt,
      });
      if (error && isMissingTableError(error)) {
        cloudSyncAvailable = false;
      }
    } catch {
      // stay local
    }
  }
  return next;
}

export async function deleteHistoryEntry(uid: string, id: string): Promise<SavedCalculation[]> {
  const next = loadLocalHistory(uid).filter((i) => i.id !== id);
  saveLocalHistory(uid, next);

  if (isSupabaseConfigured && uid && cloudSyncAvailable !== false) {
    try {
      const { error } = await supabase
        .from('calculator_history')
        .delete()
        .eq('id', id)
        .eq('user_id', uid);
      if (error && isMissingTableError(error)) {
        cloudSyncAvailable = false;
      }
    } catch {
      // stay local
    }
  }
  return next;
}

export async function clearAllHistory(uid: string): Promise<void> {
  saveLocalHistory(uid, []);
  if (isSupabaseConfigured && uid && cloudSyncAvailable !== false) {
    try {
      const { error } = await supabase
        .from('calculator_history')
        .delete()
        .eq('user_id', uid);
      if (error && isMissingTableError(error)) {
        cloudSyncAvailable = false;
      }
    } catch {
      // stay local
    }
  }
}

export function createSavedId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `calc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
