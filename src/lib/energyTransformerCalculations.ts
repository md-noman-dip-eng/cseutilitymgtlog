import type { Timestamp } from 'firebase/firestore';

export interface EnergyMeterReadingInput {
  reading_date: string; // YYYY-MM-DD
  reading_time: string | null; // HH:mm
  total_kwh: number;
  peak_kwh: number;
  off_peak_kwh: number;
  kvah: number | null;
  kvarh: number | null;
  power_factor: number | null;
  load_kw: number | null;
  meter_reset: boolean;
  reset_note: string | null;
  remarks: string | null;
  operator_name: string | null;
}

export interface EnergyMeterReading extends EnergyMeterReadingInput {
  id: string;
  created_by?: string;
  updated_by?: string;
  created_at?: Timestamp | null;
  updated_at?: Timestamp | null;
}

export interface ElectricityTariffInput {
  name: string;
  effective_start: string; // YYYY-MM-DD
  effective_end: string | null; // YYYY-MM-DD or open
  peak_rate: number | null;
  off_peak_rate: number | null;
  flat_rate: number | null;
  demand_charge: number | null;
  demand_unit: 'kw' | 'kva';
  fixed_charge: number | null;
  meter_rent: number | null;
  pf_penalty_rate: number | null;
  vat_percent: number | null;
  other_charges: number | null;
}

export interface ElectricityTariff extends ElectricityTariffInput {
  id: string;
  created_by?: string;
  updated_by?: string;
  created_at?: Timestamp | null;
  updated_at?: Timestamp | null;
}

export interface EnergyMeterSettings {
  transformer_capacity_kva: number;
  system_voltage_hv: string | null;
  system_voltage_lv: string | null;
  meter_name: string | null;
  tolerance_kwh: number | null;
  target_pf: number | null;
  load_normal_pct: number | null;
  load_high_pct: number | null;
  no_load_loss_kw: number | null;
  full_load_loss_kw: number | null;
  updated_by?: string;
  updated_at?: Timestamp | null;
}

export const DEFAULT_ENERGY_SETTINGS: EnergyMeterSettings = {
  transformer_capacity_kva: 315,
  system_voltage_hv: '11 kV',
  system_voltage_lv: '415 V',
  meter_name: 'ST Energy Meter (3-Phase)',
  tolerance_kwh: 1,
  target_pf: 0.9,
  load_normal_pct: 50,
  load_high_pct: 80,
  no_load_loss_kw: null,
  full_load_loss_kw: null,
};

export interface EnergyAuditLog {
  id: string;
  reading_id: string;
  reading_date: string;
  action: 'edit' | 'meter_reset' | 'delete';
  old_total_kwh: number | null;
  new_total_kwh: number | null;
  reason: string | null;
  actor_uid: string;
  actor_name: string | null;
  created_at?: Timestamp | null;
}

export interface ComputedReadingRow {
  reading: EnergyMeterReading;
  prev: EnergyMeterReading | null;
  daysGap: number;
  daily_total_kwh: number | null;
  daily_peak_kwh: number | null;
  daily_off_peak_kwh: number | null;
  daily_kvah: number | null;
  daily_kvarh: number | null;
  calculated_sum_kwh: number | null;
  discrepancy_kwh: number | null;
  hasMismatchWarning: boolean;
  hasDecreaseWarning: boolean;
  energy_pf: number | null; // kWh / kVAh
  apparent_kva: number | null;
  transformer_loading_pct: number | null;
  tariff: ElectricityTariff | null;
  peak_cost: number | null;
  off_peak_cost: number | null;
  energy_cost: number | null; // peak + off-peak (or flat)
  avg_rate: number | null;
}

export type LoadStatus = 'Low Load' | 'Normal Load' | 'High Load' | 'Overload Warning' | 'N/A';

export interface PeriodEnergySummary {
  readingCount: number;
  openingReading: EnergyMeterReading | null;
  closingReading: EnergyMeterReading | null;
  total_kwh: number | null;
  peak_kwh: number | null;
  off_peak_kwh: number | null;
  total_kvah: number | null;
  total_kvarh: number | null;
  peak_cost: number | null;
  off_peak_cost: number | null;
  energy_cost: number | null;
  monthly_fixed_charges: number | null; // demand + fixed + meter rent + other + PF penalty + VAT (applied per period, NOT duplicated daily)
  estimated_bill_total: number | null;
  avg_rate: number | null;
  avg_daily_kwh: number | null;
  highest_day: { date: string; kwh: number } | null;
  lowest_day: { date: string; kwh: number } | null;
  working_day_kwh: number;
  weekend_kwh: number; // Friday/Saturday in Bangladesh
  energy_pf: number | null;
  avg_pf: number | null;
  lowest_pf: number | null;
  avg_load_kw: number | null;
  max_load_kw: number | null;
  load_factor_pct: number | null;
  transformer_efficiency_pct: number | null; // null => "Insufficient Data"
  missingDates: string[];
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;
export const makeEnergyDocId = (date: string): string => `st_${date}`;

/** Match the active tariff whose effective date window covers `targetDate`. Never hardcode rates. */
export function findApplicableTariff(
  tariffs: ElectricityTariff[],
  targetDate: string
): ElectricityTariff | null {
  const candidates = tariffs
    .filter((t) => {
      if (t.effective_start > targetDate) return false;
      if (t.effective_end && t.effective_end < targetDate) return false;
      return true;
    })
    .sort((a, b) => b.effective_start.localeCompare(a.effective_start));
  return candidates[0] ?? null;
}

export function daysBetween(d1: string, d2: string): number {
  const t1 = new Date(`${d1}T00:00:00+06:00`).getTime();
  const t2 = new Date(`${d2}T00:00:00+06:00`).getTime();
  const diff = Math.round((t2 - t1) / 86400000);
  return diff > 0 ? diff : 1;
}

export function isBangladeshWeekend(iso: string): boolean {
  const day = new Date(`${iso}T12:00:00+06:00`).getUTCDay();
  // Friday (5) and Saturday (6)
  return day === 5 || day === 6;
}

export function getLoadStatus(loadingPct: number | null, settings: EnergyMeterSettings): LoadStatus {
  if (loadingPct === null || !Number.isFinite(loadingPct)) return 'N/A';
  const lowMax = settings.load_normal_pct ?? 50;
  const highStart = settings.load_high_pct ?? 80;
  if (loadingPct > 100) return 'Overload Warning';
  if (loadingPct >= highStart) return 'High Load';
  if (loadingPct >= lowMax) return 'Normal Load';
  return 'Low Load';
}

/**
 * Computes chronological daily deltas from cumulative ST Energy Meter readings,
 * preserves gaps across missing days/holidays without inventing values,
 * cross-checks Total vs (Peak + Off-Peak), and applies date-effective tariffs.
 */
export function computeEnergyRows(
  readings: EnergyMeterReading[],
  tariffs: ElectricityTariff[],
  settings: EnergyMeterSettings
): ComputedReadingRow[] {
  const sorted = [...readings].sort((a, b) => a.reading_date.localeCompare(b.reading_date));
  const tol = settings.tolerance_kwh ?? 1;
  const cap = settings.transformer_capacity_kva || 315;
  const out: ComputedReadingRow[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    const prev = i > 0 ? sorted[i - 1] : null;
    const tariff = findApplicableTariff(tariffs, curr.reading_date);

    let daysGap = 1;
    let daily_total_kwh: number | null = null;
    let daily_peak_kwh: number | null = null;
    let daily_off_peak_kwh: number | null = null;
    let daily_kvah: number | null = null;
    let daily_kvarh: number | null = null;
    let hasDecreaseWarning = false;

    if (prev) {
      daysGap = daysBetween(prev.reading_date, curr.reading_date);
      const tDiff = curr.total_kwh - prev.total_kwh;
      const pDiff = curr.peak_kwh - prev.peak_kwh;
      const oDiff = curr.off_peak_kwh - prev.off_peak_kwh;

      if ((tDiff < 0 || pDiff < 0 || oDiff < 0) && !curr.meter_reset) {
        hasDecreaseWarning = true;
      } else if (curr.meter_reset && tDiff < 0) {
        // Meter reset/replacement confirmed: take current reading as fresh baseline
        daily_total_kwh = round2(curr.total_kwh);
        daily_peak_kwh = round2(curr.peak_kwh);
        daily_off_peak_kwh = round2(curr.off_peak_kwh);
        daily_kvah = curr.kvah !== null ? round2(curr.kvah) : null;
        daily_kvarh = curr.kvarh !== null ? round2(curr.kvarh) : null;
      } else {
        daily_total_kwh = round2(tDiff);
        daily_peak_kwh = round2(pDiff);
        daily_off_peak_kwh = round2(oDiff);
        if (curr.kvah !== null && prev.kvah !== null && curr.kvah >= prev.kvah) {
          daily_kvah = round2(curr.kvah - prev.kvah);
        }
        if (curr.kvarh !== null && prev.kvarh !== null && curr.kvarh >= prev.kvarh) {
          daily_kvarh = round2(curr.kvarh - prev.kvarh);
        }
      }
    }

    const calculated_sum_kwh =
      daily_peak_kwh !== null && daily_off_peak_kwh !== null
        ? round2(daily_peak_kwh + daily_off_peak_kwh)
        : null;
    const discrepancy_kwh =
      daily_total_kwh !== null && calculated_sum_kwh !== null
        ? round2(Math.abs(daily_total_kwh - calculated_sum_kwh))
        : null;
    const hasMismatchWarning = discrepancy_kwh !== null && discrepancy_kwh > tol;

    // Energy-based Power Factor = Total kWh / Total kVAh
    const energy_pf =
      daily_total_kwh !== null && daily_kvah !== null && daily_kvah > 0
        ? Math.min(1, round2(daily_total_kwh / daily_kvah))
        : null;

    // Apparent power (kVA) from measured load kW / PF
    const pfForLoad = curr.power_factor ?? energy_pf;
    const apparent_kva =
      curr.load_kw !== null && pfForLoad !== null && pfForLoad > 0
        ? round2(curr.load_kw / pfForLoad)
        : null;
    const transformer_loading_pct =
      apparent_kva !== null && cap > 0 ? round2((apparent_kva / cap) * 100) : null;

    // Estimated daily energy cost ONLY (no monthly fixed/demand charges duplicated daily)
    let peak_cost: number | null = null;
    let off_peak_cost: number | null = null;
    let energy_cost: number | null = null;
    let avg_rate: number | null = null;
    if (tariff && daily_total_kwh !== null && daily_total_kwh >= 0) {
      if (tariff.peak_rate !== null && tariff.off_peak_rate !== null && daily_peak_kwh !== null && daily_off_peak_kwh !== null) {
        peak_cost = round2(daily_peak_kwh * tariff.peak_rate);
        off_peak_cost = round2(daily_off_peak_kwh * tariff.off_peak_rate);
        energy_cost = round2(peak_cost + off_peak_cost);
      } else if (tariff.flat_rate !== null) {
        energy_cost = round2(daily_total_kwh * tariff.flat_rate);
      }
      if (energy_cost !== null && daily_total_kwh > 0) {
        avg_rate = round2(energy_cost / daily_total_kwh);
      }
    }

    out.push({
      reading: curr,
      prev,
      daysGap,
      daily_total_kwh,
      daily_peak_kwh,
      daily_off_peak_kwh,
      daily_kvah,
      daily_kvarh,
      calculated_sum_kwh,
      discrepancy_kwh,
      hasMismatchWarning,
      hasDecreaseWarning,
      energy_pf,
      apparent_kva,
      transformer_loading_pct,
      tariff,
      peak_cost,
      off_peak_cost,
      energy_cost,
      avg_rate,
    });
  }

  return out;
}

/**
 * Period summary (Monthly / Quarterly / Yearly) strictly using:
 * - Opening & Closing cumulative readings for period totals
 * - Never treating missing dates as zero consumption
 * - Adding monthly fixed/demand/VAT charges once per billing month
 */
export function summarizeEnergyPeriod(
  allComputed: ComputedReadingRow[],
  startISO: string,
  endISO: string,
  tariffs: ElectricityTariff[],
  settings: EnergyMeterSettings,
  billingMonthsCount = 1
): PeriodEnergySummary {
  const periodRows = allComputed.filter(
    (c) => c.reading.reading_date >= startISO && c.reading.reading_date <= endISO
  );

  // List missing calendar dates in range (up to today for current month clarity)
  const recordedSet = new Set(periodRows.map((c) => c.reading.reading_date));
  const missingDates: string[] = [];
  const cursor = new Date(`${startISO}T12:00:00+06:00`);
  const endDt = new Date(`${endISO}T12:00:00+06:00`);
  let guard = 0;
  while (cursor <= endDt && guard < 400) {
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(cursor);
    if (!recordedSet.has(iso)) missingDates.push(iso);
    cursor.setDate(cursor.getDate() + 1);
    guard++;
  }

  const openingReading = periodRows.length > 0 ? (periodRows[0].prev ?? periodRows[0].reading) : null;
  const closingReading = periodRows.length > 0 ? periodRows[periodRows.length - 1].reading : null;

  let total_kwh: number | null = null;
  let peak_kwh: number | null = null;
  let off_peak_kwh: number | null = null;
  let total_kvah: number | null = null;
  let total_kvarh: number | null = null;

  const hasResetInside = periodRows.slice(1).some((r) => r.reading.meter_reset);
  if (openingReading && closingReading && openingReading.reading_date !== closingReading.reading_date && !hasResetInside) {
    total_kwh = closingReading.total_kwh >= openingReading.total_kwh ? round2(closingReading.total_kwh - openingReading.total_kwh) : null;
    peak_kwh = closingReading.peak_kwh >= openingReading.peak_kwh ? round2(closingReading.peak_kwh - openingReading.peak_kwh) : null;
    off_peak_kwh = closingReading.off_peak_kwh >= openingReading.off_peak_kwh ? round2(closingReading.off_peak_kwh - openingReading.off_peak_kwh) : null;
    if (closingReading.kvah !== null && openingReading.kvah !== null && closingReading.kvah >= openingReading.kvah) {
      total_kvah = round2(closingReading.kvah - openingReading.kvah);
    }
    if (closingReading.kvarh !== null && openingReading.kvarh !== null && closingReading.kvarh >= openingReading.kvarh) {
      total_kvarh = round2(closingReading.kvarh - openingReading.kvarh);
    }
  } else if (periodRows.length > 0) {
    // Fallback sum of valid positive deltas when a meter reset occurred inside the period
    const valid = periodRows.filter((r) => r.daily_total_kwh !== null && r.daily_total_kwh >= 0);
    if (valid.length > 0) {
      total_kwh = round2(valid.reduce((s, r) => s + (r.daily_total_kwh ?? 0), 0));
      peak_kwh = round2(valid.reduce((s, r) => s + (r.daily_peak_kwh ?? 0), 0));
      off_peak_kwh = round2(valid.reduce((s, r) => s + (r.daily_off_peak_kwh ?? 0), 0));
    }
  }

  let working_day_kwh = 0;
  let weekend_kwh = 0;
  let highest_day: { date: string; kwh: number } | null = null;
  let lowest_day: { date: string; kwh: number } | null = null;
  const pfs: number[] = [];
  const loads: number[] = [];
  let sumDailyCostPeak = 0;
  let sumDailyCostOff = 0;
  let sumDailyEnergyCost = 0;
  let hasAnyCost = false;

  for (const r of periodRows) {
    if (r.daily_total_kwh !== null && r.daily_total_kwh >= 0 && r.prev) {
      if (isBangladeshWeekend(r.reading.reading_date)) weekend_kwh += r.daily_total_kwh;
      else working_day_kwh += r.daily_total_kwh;

      if (r.daysGap === 1) {
        if (!highest_day || r.daily_total_kwh > highest_day.kwh) highest_day = { date: r.reading.reading_date, kwh: r.daily_total_kwh };
        if (!lowest_day || r.daily_total_kwh < lowest_day.kwh) lowest_day = { date: r.reading.reading_date, kwh: r.daily_total_kwh };
      }
    }
    if (r.reading.power_factor !== null) pfs.push(r.reading.power_factor);
    else if (r.energy_pf !== null) pfs.push(r.energy_pf);
    if (r.reading.load_kw !== null && r.reading.load_kw > 0) loads.push(r.reading.load_kw);
    if (r.energy_cost !== null) {
      hasAnyCost = true;
      sumDailyEnergyCost += r.energy_cost;
      sumDailyCostPeak += r.peak_cost ?? 0;
      sumDailyCostOff += r.off_peak_cost ?? 0;
    }
  }

  const periodTariff = findApplicableTariff(tariffs, endISO) ?? findApplicableTariff(tariffs, startISO);
  const peak_cost = hasAnyCost ? round2(sumDailyCostPeak) : (periodTariff?.peak_rate != null && peak_kwh != null ? round2(peak_kwh * periodTariff.peak_rate) : null);
  const off_peak_cost = hasAnyCost ? round2(sumDailyCostOff) : (periodTariff?.off_peak_rate != null && off_peak_kwh != null ? round2(off_peak_kwh * periodTariff.off_peak_rate) : null);
  const energy_cost = hasAnyCost
    ? round2(sumDailyEnergyCost)
    : (peak_cost !== null && off_peak_cost !== null ? round2(peak_cost + off_peak_cost) : (periodTariff?.flat_rate != null && total_kwh != null ? round2(total_kwh * periodTariff.flat_rate) : null));

  const max_load_kw = loads.length > 0 ? round2(Math.max(...loads)) : null;
  const avg_load_kw = loads.length > 0 ? round2(loads.reduce((a, b) => a + b, 0) / loads.length) : null;
  const load_factor_pct = avg_load_kw !== null && max_load_kw !== null && max_load_kw > 0
    ? round2((avg_load_kw / max_load_kw) * 100)
    : null;

  const energy_pf = total_kwh !== null && total_kvah !== null && total_kvah > 0
    ? Math.min(1, round2(total_kwh / total_kvah))
    : null;
  const avg_pf = pfs.length > 0 ? round2(pfs.reduce((a, b) => a + b, 0) / pfs.length) : energy_pf;
  const lowest_pf = pfs.length > 0 ? round2(Math.min(...pfs)) : null;

  // Apply monthly fixed/demand/meter/other/PF penalty/VAT ONCE per billing month
  let monthly_fixed_charges: number | null = null;
  let estimated_bill_total: number | null = null;
  if (periodTariff && energy_cost !== null) {
    const demandBase = max_load_kw ?? 0;
    const demandVal = (periodTariff.demand_charge ?? 0) * (
      periodTariff.demand_unit === 'kva' && avg_pf && avg_pf > 0 ? demandBase / avg_pf : demandBase
    );
    const fixedPerMonth =
      demandVal +
      (periodTariff.fixed_charge ?? 0) +
      (periodTariff.meter_rent ?? 0) +
      (periodTariff.other_charges ?? 0);
    const pfPenalty =
      periodTariff.pf_penalty_rate && settings.target_pf && avg_pf !== null && avg_pf < settings.target_pf
        ? round2((settings.target_pf - avg_pf) * 100 * periodTariff.pf_penalty_rate)
        : 0;
    const subBeforeVat = energy_cost + fixedPerMonth * billingMonthsCount + pfPenalty;
    const vat = subBeforeVat * ((periodTariff.vat_percent ?? 0) / 100);
    monthly_fixed_charges = round2(fixedPerMonth * billingMonthsCount + pfPenalty + vat);
    estimated_bill_total = round2(subBeforeVat + vat);
  }

  // Actual Transformer Efficiency ONLY when reliable no-load & full-load loss data are configured
  let transformer_efficiency_pct: number | null = null;
  if (
    settings.no_load_loss_kw !== null &&
    settings.full_load_loss_kw !== null &&
    avg_load_kw !== null &&
    avg_load_kw > 0 &&
    settings.transformer_capacity_kva > 0
  ) {
    const pf = avg_pf ?? 0.8;
    const k = (avg_load_kw / pf) / settings.transformer_capacity_kva;
    const totalLoss = settings.no_load_loss_kw + k * k * settings.full_load_loss_kw;
    transformer_efficiency_pct = round2((avg_load_kw / (avg_load_kw + totalLoss)) * 100);
  }

  const periodDays = openingReading && closingReading && openingReading.reading_date !== closingReading.reading_date
    ? daysBetween(openingReading.reading_date, closingReading.reading_date)
    : 0;

  return {
    readingCount: periodRows.length,
    openingReading,
    closingReading,
    total_kwh,
    peak_kwh,
    off_peak_kwh,
    total_kvah,
    total_kvarh,
    peak_cost,
    off_peak_cost,
    energy_cost,
    monthly_fixed_charges,
    estimated_bill_total,
    avg_rate: energy_cost !== null && total_kwh !== null && total_kwh > 0 ? round2(energy_cost / total_kwh) : null,
    avg_daily_kwh: total_kwh !== null && periodDays > 0 ? round2(total_kwh / periodDays) : null,
    highest_day,
    lowest_day,
    working_day_kwh: round2(working_day_kwh),
    weekend_kwh: round2(weekend_kwh),
    energy_pf,
    avg_pf,
    lowest_pf,
    avg_load_kw,
    max_load_kw,
    load_factor_pct,
    transformer_efficiency_pct,
    missingDates,
  };
}
