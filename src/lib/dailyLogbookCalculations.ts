import type { Timestamp } from 'firebase/firestore';

export type DailyGenId = 'gen-50' | 'gen-300' | 'gen-400';

export interface DailyGeneratorPreset {
  id: DailyGenId;
  name: string;
  labelBn: string;
  capacity_kva: number;
  rated_pf: number;
  meter_available: boolean;
  tank_name: string;
}

export const DAILY_GEN_PRESETS: DailyGeneratorPreset[] = [
  {
    id: 'gen-50',
    name: 'Generator 1 – 50 kVA',
    labelBn: 'জেনারেটর ১ – ৫০ kVA',
    capacity_kva: 50,
    rated_pf: 0.8,
    meter_available: false,
    tank_name: 'Tank 1 (50 kVA)',
  },
  {
    id: 'gen-300',
    name: 'Generator 2 – 300 kVA',
    labelBn: 'জেনারেটর ২ – ৩০০ kVA',
    capacity_kva: 300,
    rated_pf: 0.8,
    meter_available: true,
    tank_name: 'Tank 2 (300 kVA)',
  },
  {
    id: 'gen-400',
    name: 'Generator 3 – 400 kVA',
    labelBn: 'জেনারেটর ৩ – ৪০০ kVA',
    capacity_kva: 400,
    rated_pf: 0.8,
    meter_available: true,
    tank_name: 'Tank 3 (400 kVA)',
  },
];

export type MaintenanceTaskType =
  | 'engine_oil'
  | 'oil_filter'
  | 'fuel_filter'
  | 'air_filter'
  | 'battery'
  | 'coolant'
  | 'general_service'
  | 'hour_meter_replacement';

export const MAINTENANCE_TASKS: { type: MaintenanceTaskType; en: string; bn: string; defaultInterval: number }[] = [
  { type: 'engine_oil', en: 'Engine oil change', bn: 'ইঞ্জিন অয়েল পরিবর্তন', defaultInterval: 250 },
  { type: 'oil_filter', en: 'Oil filter change', bn: 'অয়েল ফিল্টার পরিবর্তন', defaultInterval: 250 },
  { type: 'fuel_filter', en: 'Fuel filter change', bn: 'ফুয়েল ফিল্টার পরিবর্তন', defaultInterval: 250 },
  { type: 'air_filter', en: 'Air filter change', bn: 'এয়ার ফিল্টার পরিবর্তন', defaultInterval: 500 },
  { type: 'battery', en: 'Battery maintenance', bn: 'ব্যাটারি রক্ষণাবেক্ষণ', defaultInterval: 500 },
  { type: 'coolant', en: 'Coolant inspection', bn: 'কুল্যান্ট পরিদর্শন', defaultInterval: 500 },
  { type: 'general_service', en: 'General servicing', bn: 'সাধারণ সার্ভিসিং', defaultInterval: 1000 },
  { type: 'hour_meter_replacement', en: 'Hour meter replacement', bn: 'আওয়ার মিটার পরিবর্তন', defaultInterval: 10000 },
];

export interface DailyGeneratorLogInput {
  generator_id: string;
  generator_name: string;
  capacity_kva: number;
  log_date: string; // YYYY-MM-DD
  reading_time: string | null; // HH:mm (24h)
  prev_hour_reading: number | null;
  curr_hour_reading: number | null;
  daily_running_hours: number | null;
  cumulative_hours: number | null;
  meter_reset: boolean;
  reset_note: string | null;
  fuel_refill_liters: number | null;
  fuel_refill_date: string | null;
  diesel_received_liters: number | null;
  fuel_opening_stock: number | null;
  fuel_closing_stock: number | null;
  prev_kwh: number | null;
  curr_kwh: number | null;
  remarks: string | null;
  recorded_by: string | null;
}

export interface DailyGeneratorLog extends DailyGeneratorLogInput {
  id: string;
  created_by?: string;
  updated_by?: string;
  created_at?: Timestamp | null;
  updated_at?: Timestamp | null;
}

export interface GeneratorMaintenanceLogInput {
  generator_id: string;
  generator_name: string;
  task_type: MaintenanceTaskType;
  interval_hours: number | null;
  last_service_date: string | null;
  last_service_hours: number;
  technician: string | null;
  cost: number | null;
  remarks: string | null;
}

export interface GeneratorMaintenanceLog extends GeneratorMaintenanceLogInput {
  id: string;
  created_by?: string;
  updated_by?: string;
  created_at?: Timestamp | null;
  updated_at?: Timestamp | null;
}

export interface HourMeterHistory {
  id: string;
  daily_log_id: string;
  generator_id: string;
  log_date: string;
  action: 'edit' | 'meter_reset' | 'delete';
  old_reading: number | null;
  new_reading: number | null;
  reason: string | null;
  actor_uid: string;
  actor_name: string | null;
  created_at?: Timestamp | null;
}

export interface MonthlyCalendarRow {
  date: string; // YYYY-MM-DD
  dateDisplay: string; // DD-MM-YYYY
  dayName: string;
  status: 'Completed' | 'Pending';
  record: DailyGeneratorLog | null;
}

export interface MonthlyLogSummary {
  total_running_hours: number;
  total_running_days: number;
  total_zero_days: number;
  total_pending_days: number;
  completed_entries: number;
  opening_hour_reading: number | null;
  closing_hour_reading: number | null;
  total_diesel_refilled: number;
  total_diesel_received: number;
  actual_fuel_consumed: number | null; // null => "Insufficient Data"
  avg_fuel_lph: number | null;
  generated_kwh: number | null;
  avg_load_kw: number | null;
  sfc_l_per_kwh: number | null;
}

export const makeDailyLogDocId = (generatorId: string, logDate: string): string =>
  `${generatorId}_${logDate}`;

/** Bangladesh current date (YYYY-MM-DD) in Asia/Dhaka */
export const dhakaDateISO = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

/** Bangladesh current 24h time (HH:mm) in Asia/Dhaka */
export const dhakaTime24 = (): string =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());

/** Format YYYY-MM-DD -> DD-MM-YYYY (Bangladesh display format) */
export const formatBDDate = (iso: string | null | undefined): string => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '—';
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
};

export const getDayName = (iso: string, bn = false): string => {
  const dt = new Date(`${iso}T12:00:00+06:00`);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-US', {
    weekday: 'long',
    timeZone: 'Asia/Dhaka',
  }).format(dt);
};

export const round2 = (n: number): number => Math.round(n * 100) / 100;

export const fmtHours = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'N/A';
  return n.toFixed(2);
};

/**
 * Find the latest valid hour meter reading strictly before `targetDate`
 * (automatically carries the last reading of the previous month into day 1).
 */
export function findPreviousReading(
  logs: DailyGeneratorLog[],
  generatorId: string,
  targetDate: string
): { reading: number | null; cumulative: number | null; date: string | null } {
  const prior = logs
    .filter((l) => l.generator_id === generatorId && l.log_date < targetDate && l.curr_hour_reading !== null)
    .sort((a, b) => b.log_date.localeCompare(a.log_date));
  if (prior.length === 0) return { reading: null, cumulative: null, date: null };
  return {
    reading: prior[0].curr_hour_reading,
    cumulative: prior[0].cumulative_hours ?? prior[0].curr_hour_reading,
    date: prior[0].log_date,
  };
}

/**
 * Pure daily running-hour calculation:
 * Daily Running Hours = Current Hour Meter Reading - Previous Hour Meter Reading
 * Returns warning if Current < Previous and !meterReset.
 */
export function computeDailyHours(params: {
  prevReading: number | null;
  currReading: number | null;
  prevCumulative: number | null;
  meterReset: boolean;
}): {
  dailyHours: number | null;
  cumulativeHours: number | null;
  isLowerWarning: boolean;
} {
  const { prevReading, currReading, prevCumulative, meterReset } = params;
  if (currReading === null || !Number.isFinite(currReading)) {
    return { dailyHours: null, cumulativeHours: prevCumulative, isLowerWarning: false };
  }
  if (prevReading === null || !Number.isFinite(prevReading)) {
    return {
      dailyHours: 0,
      cumulativeHours: round2(currReading),
      isLowerWarning: false,
    };
  }
  if (currReading < prevReading) {
    if (!meterReset) {
      return { dailyHours: null, cumulativeHours: null, isLowerWarning: true };
    }
    // Meter was replaced/reset — start new meter without losing historical cumulative total
    const dailyHours = round2(currReading);
    const baseCum = prevCumulative ?? prevReading;
    return {
      dailyHours,
      cumulativeHours: round2(baseCum + currReading),
      isLowerWarning: false,
    };
  }
  const diff = round2(currReading - prevReading);
  const baseCum = prevCumulative ?? prevReading;
  return {
    dailyHours: diff,
    cumulativeHours: round2(baseCum + diff),
    isLowerWarning: false,
  };
}

/**
 * Recalculates the entire chronological chain for a single generator.
 * Used when an earlier date's reading is edited or deleted so every subsequent
 * record's previous reading, daily running hours, and cumulative hours stay accurate.
 */
export function recomputeGeneratorChain(
  generatorLogs: DailyGeneratorLog[]
): { id: string; prev_hour_reading: number | null; daily_running_hours: number | null; cumulative_hours: number | null; changed: boolean }[] {
  const sorted = [...generatorLogs].sort((a, b) => a.log_date.localeCompare(b.log_date));
  const updates: { id: string; prev_hour_reading: number | null; daily_running_hours: number | null; cumulative_hours: number | null; changed: boolean }[] = [];

  let lastReading: number | null = null;
  let lastCum: number | null = null;

  for (const row of sorted) {
    if (row.curr_hour_reading === null) {
      // Fuel-only entry without an hour meter reading does not break the chain
      updates.push({
        id: row.id,
        prev_hour_reading: row.prev_hour_reading,
        daily_running_hours: row.daily_running_hours,
        cumulative_hours: row.cumulative_hours,
        changed: false,
      });
      continue;
    }
    const calc = computeDailyHours({
      prevReading: lastReading,
      currReading: row.curr_hour_reading,
      prevCumulative: lastCum,
      meterReset: Boolean(row.meter_reset),
    });

    const newPrev = lastReading;
    const newDaily = calc.dailyHours;
    const newCum = calc.cumulativeHours;
    const changed =
      newPrev !== row.prev_hour_reading ||
      newDaily !== row.daily_running_hours ||
      newCum !== row.cumulative_hours;

    updates.push({
      id: row.id,
      prev_hour_reading: newPrev,
      daily_running_hours: newDaily,
      cumulative_hours: newCum,
      changed,
    });

    lastReading = row.curr_hour_reading;
    lastCum = newCum ?? row.curr_hour_reading;
  }

  return updates;
}

/**
 * Generates ALL calendar dates for a month (including Friday, Saturday, holidays).
 * Dates without entries are explicitly marked Pending (never assumed 0.00).
 */
export function buildMonthlyCalendar(
  logs: DailyGeneratorLog[],
  generatorId: string,
  year: number,
  month: number,
  bn = false
): MonthlyCalendarRow[] {
  const daysInMonth = new Date(year, month, 0).getDate();
  const byDate = new Map<string, DailyGeneratorLog>();
  for (const l of logs) {
    if (l.generator_id === generatorId && l.log_date.startsWith(`${year}-${String(month).padStart(2, '0')}-`)) {
      byDate.set(l.log_date, l);
    }
  }
  const rows: MonthlyCalendarRow[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const record = byDate.get(iso) ?? null;
    rows.push({
      date: iso,
      dateDisplay: formatBDDate(iso),
      dayName: getDayName(iso, bn),
      status: record ? 'Completed' : 'Pending',
      record,
    });
  }
  return rows;
}

/**
 * Computes accurate monthly/period summaries strictly honoring:
 * - Never calculates L/h from refill quantity alone
 * - Uses Actual Fuel Consumption = Opening Stock + Diesel Received - Closing Stock
 * - Shows null ("Insufficient Data" / "N/A") when required inputs are missing or denominator is 0
 */
export function summarizeLogs(
  records: DailyGeneratorLog[],
  totalCalendarDays: number
): MonthlyLogSummary {
  const sorted = [...records].sort((a, b) => a.log_date.localeCompare(b.log_date));
  const withMeter = sorted.filter((r) => r.curr_hour_reading !== null);

  let total_running_hours = 0;
  let total_running_days = 0;
  let total_zero_days = 0;
  let total_diesel_refilled = 0;
  let total_diesel_received = 0;

  for (const r of sorted) {
    if (r.daily_running_hours !== null && Number.isFinite(r.daily_running_hours)) {
      total_running_hours += r.daily_running_hours;
      if (r.daily_running_hours > 0) total_running_days++;
      else if (r.curr_hour_reading !== null) total_zero_days++;
    }
    if (r.fuel_refill_liters && r.fuel_refill_liters > 0) total_diesel_refilled += r.fuel_refill_liters;
    if (r.diesel_received_liters && r.diesel_received_liters > 0) total_diesel_received += r.diesel_received_liters;
  }

  total_running_hours = round2(total_running_hours);

  const opening_hour_reading = withMeter.length > 0
    ? (withMeter[0].prev_hour_reading ?? withMeter[0].curr_hour_reading)
    : null;
  const closing_hour_reading = withMeter.length > 0
    ? withMeter[withMeter.length - 1].curr_hour_reading
    : null;

  // Accurate fuel consumption only when opening & closing stock exist
  const withOpenStock = sorted.filter((r) => r.fuel_opening_stock !== null);
  const withCloseStock = sorted.filter((r) => r.fuel_closing_stock !== null);
  let actual_fuel_consumed: number | null = null;
  if (withOpenStock.length > 0 && withCloseStock.length > 0) {
    const openVal = withOpenStock[0].fuel_opening_stock ?? 0;
    const closeVal = withCloseStock[withCloseStock.length - 1].fuel_closing_stock ?? 0;
    const raw = openVal + total_diesel_received - closeVal;
    actual_fuel_consumed = raw >= 0 ? round2(raw) : null;
  }

  const avg_fuel_lph =
    actual_fuel_consumed !== null && total_running_hours > 0
      ? round2(actual_fuel_consumed / total_running_hours)
      : null;

  // Optional kWh performance analysis
  const withKwh = sorted.filter((r) => r.curr_kwh !== null);
  let generated_kwh: number | null = null;
  if (withKwh.length > 0) {
    const first = withKwh[0];
    const last = withKwh[withKwh.length - 1];
    const startKwh = first.prev_kwh ?? first.curr_kwh;
    const endKwh = last.curr_kwh;
    if (startKwh !== null && endKwh !== null && endKwh >= startKwh) {
      generated_kwh = round2(endKwh - startKwh);
    }
  }

  const avg_load_kw =
    generated_kwh !== null && total_running_hours > 0
      ? round2(generated_kwh / total_running_hours)
      : null;

  const sfc_l_per_kwh =
    actual_fuel_consumed !== null && generated_kwh !== null && generated_kwh > 0
      ? Number((actual_fuel_consumed / generated_kwh).toFixed(3))
      : null;

  return {
    total_running_hours,
    total_running_days,
    total_zero_days,
    total_pending_days: Math.max(0, totalCalendarDays - records.length),
    completed_entries: records.length,
    opening_hour_reading,
    closing_hour_reading,
    total_diesel_refilled: round2(total_diesel_refilled),
    total_diesel_received: round2(total_diesel_received),
    actual_fuel_consumed,
    avg_fuel_lph,
    generated_kwh,
    avg_load_kw,
    sfc_l_per_kwh,
  };
}

/**
 * Automated self-check for the prompt's exact daily logbook example workflow:
 * Day 1: 8391 -> 8392 = 1.00 h
 * Day 2: 8392 -> 8393 = 1.00 h
 * Day 3: 8393 -> 8393 = 0.00 h
 * Total: 2.00 h
 */
export function verifyDailyExampleWorkflow(): boolean {
  const mk = (date: string, curr: number): DailyGeneratorLog => ({
    id: `gen-400_${date}`,
    generator_id: 'gen-400',
    generator_name: 'Generator 3 – 400 kVA',
    capacity_kva: 400,
    log_date: date,
    reading_time: '08:30',
    prev_hour_reading: 8391,
    curr_hour_reading: curr,
    daily_running_hours: 0,
    cumulative_hours: curr,
    meter_reset: false,
    reset_note: null,
    fuel_refill_liters: null,
    fuel_refill_date: null,
    diesel_received_liters: null,
    fuel_opening_stock: null,
    fuel_closing_stock: null,
    prev_kwh: null,
    curr_kwh: null,
    remarks: null,
    recorded_by: 'Test',
  });
  const rows = [mk('2026-11-16', 8391), mk('2026-11-22', 8392), mk('2026-12-06', 8393), mk('2026-12-07', 8393)];
  const updates = recomputeGeneratorChain(rows);
  return (
    updates[0].daily_running_hours === 0 &&
    updates[1].daily_running_hours === 1 &&
    updates[2].daily_running_hours === 1 &&
    updates[3].daily_running_hours === 0
  );
}
