import type { Timestamp } from 'firebase/firestore';

export type GeneratorPresetId = 'gen-50' | 'gen-300' | 'gen-400';

export interface GeneratorPreset {
  id: GeneratorPresetId;
  name: string;
  labelBn: string;
  capacity_kva: number;
  rated_pf: number;
  fuel_type: string;
  meter_available: boolean;
  tank_label: string;
  color: string;
}

export const GENERATOR_PRESETS: GeneratorPreset[] = [
  {
    id: 'gen-50',
    name: 'Generator 01 (50 kVA)',
    labelBn: 'জেনারেটর ০১ (৫০ kVA)',
    capacity_kva: 50,
    rated_pf: 0.8,
    fuel_type: 'Diesel',
    meter_available: false,
    tank_label: 'Tank 01 (50 kVA)',
    color: '#059669',
  },
  {
    id: 'gen-300',
    name: 'Generator 02 (300 kVA)',
    labelBn: 'জেনারেটর ০২ (৩০০ kVA)',
    capacity_kva: 300,
    rated_pf: 0.8,
    fuel_type: 'Diesel',
    meter_available: true,
    tank_label: 'Tank 02 (300 kVA)',
    color: '#0284c7',
  },
  {
    id: 'gen-400',
    name: 'Generator 03 (400 kVA)',
    labelBn: 'জেনারেটর ০৩ (৪০০ kVA)',
    capacity_kva: 400,
    rated_pf: 0.8,
    fuel_type: 'Diesel',
    meter_available: true,
    tank_label: 'Tank 03 (400 kVA)',
    color: '#d97706',
  },
];

export const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export const MONTH_SHORT_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

export const MONTH_NAMES_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
] as const;

export interface FuelPurchaseEntry {
  qty: number;
  unit_price: number;
  supplier: string | null;
  date: string | null;
}

export interface MonthlyGeneratorReportInput {
  generator_id: string;
  generator_name: string;
  capacity_kva: number;
  rated_pf: number;
  fuel_type: string;
  report_year: number;
  report_month: number;
  opening_fuel: number;
  fuel_purchased: number;
  transfer_in: number | null;
  transfer_out: number | null;
  closing_fuel: number;
  diesel_price: number | null;
  purchases: FuelPurchaseEntry[];
  hour_opening: number | null;
  hour_closing: number | null;
  manual_hours: number | null;
  manual_minutes: number | null;
  total_starts: number | null;
  testing_hours: number | null;
  kwh_opening: number | null;
  kwh_closing: number | null;
  kwh_multiplier: number | null;
  manual_kwh: number | null;
  actual_avg_pf: number | null;
  meter_reset: boolean;
  remarks: string | null;
}

export interface MonthlyGeneratorReport extends MonthlyGeneratorReportInput {
  id: string;
  month_str: string;
  updated_by?: string;
  created_by?: string;
  created_at?: Timestamp | null;
  updated_at?: Timestamp | null;
}

export interface GeneratorThreshold {
  generator_id: string;
  max_lph: number | null;
  min_lph: number | null;
  max_sfc: number | null;
  min_kwh_per_l: number | null;
  max_load_pct: number | null;
  warning_ratio: number | null;
  created_by?: string;
  created_at?: Timestamp | null;
  updated_at?: Timestamp | null;
}

export const DEFAULT_THRESHOLDS: Record<string, Omit<GeneratorThreshold, 'created_by' | 'created_at' | 'updated_at'>> = {
  'gen-50': {
    generator_id: 'gen-50',
    max_lph: 14,
    min_lph: 1.5,
    max_sfc: 0.42,
    min_kwh_per_l: 2.3,
    max_load_pct: 95,
    warning_ratio: 0.85,
  },
  'gen-300': {
    generator_id: 'gen-300',
    max_lph: 65,
    min_lph: 6,
    max_sfc: 0.36,
    min_kwh_per_l: 2.8,
    max_load_pct: 95,
    warning_ratio: 0.85,
  },
  'gen-400': {
    generator_id: 'gen-400',
    max_lph: 88,
    min_lph: 8,
    max_sfc: 0.35,
    min_kwh_per_l: 2.9,
    max_load_pct: 95,
    warning_ratio: 0.85,
  },
};

export type AlertStatus = 'Normal' | 'Warning' | 'High Consumption' | 'Data Review Required';

export interface AlertEvaluation {
  status: AlertStatus;
  reasons: string[];
  reasonsBn: string[];
}

export interface CalculatedMonthlyMetrics {
  running_hours: number | null;
  fuel_added: number;
  fuel_consumed: number | null;
  litres_per_hour: number | null;
  generated_kwh: number | null;
  sfc_l_per_kwh: number | null;
  sfc_ml_per_kwh: number | null;
  kwh_per_litre: number | null;
  avg_load_kw: number | null;
  rated_kw: number | null;
  load_percent: number | null;
  effective_diesel_price: number | null;
  total_fuel_cost: number | null;
  cost_per_hour: number | null;
  cost_per_kwh: number | null;
  avg_runtime_per_start: number | null;
  warnings: string[];
  warningsBn: string[];
}

export interface PeriodAggregation {
  count: number;
  total_running_hours: number;
  total_fuel_added: number;
  total_fuel_consumed: number;
  weighted_lph: number | null;
  total_kwh: number;
  weighted_sfc_l_per_kwh: number | null;
  weighted_sfc_ml_per_kwh: number | null;
  weighted_kwh_per_litre: number | null;
  weighted_avg_load_kw: number | null;
  weighted_load_percent: number | null;
  total_fuel_cost: number;
  weighted_diesel_price: number | null;
  weighted_cost_per_hour: number | null;
  weighted_cost_per_kwh: number | null;
  total_starts: number;
  avg_runtime_per_start: number | null;
}

export interface ComparisonDelta {
  prevFuel: number | null;
  fuelDeltaPct: number | null;
  prevCost: number | null;
  costDeltaPct: number | null;
  prevLph: number | null;
  lphDeltaPct: number | null;
}

export const makeReportDocId = (generatorId: string, year: number, month: number): string =>
  `${generatorId}_${year}_${String(month).padStart(2, '0')}`;

export const cleanNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export const safeDiv = (num: number | null, den: number | null): number | null => {
  if (num === null || den === null || !Number.isFinite(num) || !Number.isFinite(den) || den <= 0) {
    return null;
  }
  const res = num / den;
  return Number.isFinite(res) ? res : null;
};

export function calcWeightedPurchasePrice(
  purchases: FuelPurchaseEntry[] | undefined,
  fallbackPrice: number | null
): { totalQty: number; weightedPrice: number | null; totalValue: number } {
  if (!purchases || purchases.length === 0) {
    return { totalQty: 0, weightedPrice: fallbackPrice, totalValue: 0 };
  }
  let totalQty = 0;
  let totalValue = 0;
  for (const item of purchases) {
    const qty = Number(item.qty) || 0;
    const price = Number(item.unit_price) || 0;
    if (qty > 0 && price >= 0) {
      totalQty += qty;
      totalValue += qty * price;
    }
  }
  if (totalQty <= 0) {
    return { totalQty: 0, weightedPrice: fallbackPrice, totalValue: 0 };
  }
  return {
    totalQty,
    weightedPrice: totalValue / totalQty,
    totalValue,
  };
}

export function calculateMonthlyMetrics(input: MonthlyGeneratorReportInput): CalculatedMonthlyMetrics {
  const warnings: string[] = [];
  const warningsBn: string[] = [];

  // 1. Running hours (never double count meter vs manual)
  let running_hours: number | null = null;
  const hOpen = cleanNum(input.hour_opening);
  const hClose = cleanNum(input.hour_closing);
  const mHours = cleanNum(input.manual_hours);
  const mMins = cleanNum(input.manual_minutes);

  if (mMins !== null && (mMins < 0 || mMins > 59)) {
    warnings.push('Manual minutes must be between 0 and 59.');
    warningsBn.push('ম্যানুয়াল মিনিট ০ থেকে ৫৯ এর মধ্যে হতে হবে।');
  }

  if (hOpen !== null && hClose !== null) {
    if (hClose < hOpen && !input.meter_reset) {
      warnings.push('Closing hour meter is lower than opening reading (enable Meter Reset if replaced).');
      warningsBn.push('শেষের আওয়ার মিটার শুরুর চেয়ে কম (মিটার পরিবর্তন হলে Meter Reset চালু করুন)।');
      running_hours = null;
    } else if (hClose >= hOpen) {
      running_hours = hClose - hOpen;
    } else if (input.meter_reset && (mHours !== null || mMins !== null)) {
      const clampedMins = mMins !== null ? Math.min(59, Math.max(0, mMins)) : 0;
      running_hours = (mHours ?? 0) + clampedMins / 60;
    }
  } else if (mHours !== null || mMins !== null) {
    const clampedMins = mMins !== null ? Math.min(59, Math.max(0, mMins)) : 0;
    running_hours = (mHours ?? 0) + clampedMins / 60;
  }

  // 2. Fuel purchased & weighted average diesel price
  const purchaseSummary = calcWeightedPurchasePrice(input.purchases, cleanNum(input.diesel_price));
  const fuelPurchased = purchaseSummary.totalQty > 0 ? purchaseSummary.totalQty : Math.max(0, input.fuel_purchased || 0);
  const transferIn = Math.max(0, cleanNum(input.transfer_in) ?? 0);
  const transferOut = Math.max(0, cleanNum(input.transfer_out) ?? 0);
  const fuelAdded = fuelPurchased + transferIn - transferOut;

  // 3. Total Fuel Consumed = Opening + Purchased + Transfer In - Transfer Out - Closing
  const openingFuel = Math.max(0, input.opening_fuel || 0);
  const closingFuel = Math.max(0, input.closing_fuel || 0);
  const rawFuelConsumed = openingFuel + fuelPurchased + transferIn - transferOut - closingFuel;
  let fuel_consumed: number | null = rawFuelConsumed;
  if (rawFuelConsumed < 0) {
    warnings.push(`Calculated fuel consumed is negative (${rawFuelConsumed.toFixed(2)} L). Please verify tank readings.`);
    warningsBn.push(`ব্যবহৃত জ্বালানি ঋণাত্মক (${rawFuelConsumed.toFixed(2)} L)। ট্যাংকের হিসাব পুনরায় যাচাই করুন।`);
    fuel_consumed = null;
  }

  // 4. Average Fuel Consumption Rate (L/h)
  const litres_per_hour = running_hours !== null && running_hours > 0 ? safeDiv(fuel_consumed, running_hours) : null;

  // 5. Total Generated Energy (kWh)
  let generated_kwh: number | null = null;
  const kOpen = cleanNum(input.kwh_opening);
  const kClose = cleanNum(input.kwh_closing);
  const mult = (cleanNum(input.kwh_multiplier) ?? 1) > 0 ? (cleanNum(input.kwh_multiplier) ?? 1) : 1;
  const manualKwh = cleanNum(input.manual_kwh);

  if (kOpen !== null && kClose !== null) {
    if (kClose < kOpen && !input.meter_reset) {
      warnings.push('Closing kWh meter is lower than opening reading (enable Meter Reset if replaced).');
      warningsBn.push('শেষের kWh মিটার শুরুর চেয়ে কম (মিটার পরিবর্তন হলে Meter Reset চালু করুন)।');
      generated_kwh = null;
    } else if (kClose >= kOpen) {
      generated_kwh = (kClose - kOpen) * mult;
    } else if (input.meter_reset && manualKwh !== null) {
      generated_kwh = manualKwh;
    }
  } else if (manualKwh !== null) {
    generated_kwh = manualKwh;
  }

  // 6. SFC (L/kWh and mL/kWh)
  const sfc_l_per_kwh =
    generated_kwh !== null && generated_kwh > 0 ? safeDiv(fuel_consumed, generated_kwh) : null;
  const sfc_ml_per_kwh = sfc_l_per_kwh !== null ? sfc_l_per_kwh * 1000 : null;

  // 7. Energy Efficiency (kWh/L)
  const kwh_per_litre =
    fuel_consumed !== null && fuel_consumed > 0 ? safeDiv(generated_kwh, fuel_consumed) : null;

  // 8. Average Load (kW)
  const avg_load_kw =
    running_hours !== null && running_hours > 0 ? safeDiv(generated_kwh, running_hours) : null;

  // 9. Rated kW & Load %
  const rated_kw =
    input.capacity_kva > 0 && input.rated_pf > 0 ? input.capacity_kva * input.rated_pf : null;
  const load_percent =
    avg_load_kw !== null && rated_kw !== null && rated_kw > 0 ? (avg_load_kw / rated_kw) * 100 : null;

  if (load_percent !== null && load_percent > 100) {
    warnings.push(`Calculated load (${load_percent.toFixed(1)}%) exceeds 100% rated capacity.`);
    warningsBn.push(`লোড পার্সেন্টেজ (${load_percent.toFixed(1)}%) রেটেড ক্ষমতার (১০০%) বেশি।`);
  }

  // 10. Total Fuel Cost (BDT)
  const effective_diesel_price = purchaseSummary.weightedPrice;
  const total_fuel_cost =
    fuel_consumed !== null && effective_diesel_price !== null
      ? fuel_consumed * effective_diesel_price
      : null;

  // 11. Cost per Operating Hour (BDT/h)
  const cost_per_hour =
    running_hours !== null && running_hours > 0 ? safeDiv(total_fuel_cost, running_hours) : null;

  // 12. Fuel Cost per kWh (BDT/kWh)
  const cost_per_kwh =
    generated_kwh !== null && generated_kwh > 0 ? safeDiv(total_fuel_cost, generated_kwh) : null;

  // Optional: Average Runtime per Start
  const starts = cleanNum(input.total_starts);
  const avg_runtime_per_start =
    running_hours !== null && starts !== null && starts > 0 ? running_hours / starts : null;

  return {
    running_hours,
    fuel_added: fuelAdded,
    fuel_consumed,
    litres_per_hour,
    generated_kwh,
    sfc_l_per_kwh,
    sfc_ml_per_kwh,
    kwh_per_litre,
    avg_load_kw,
    rated_kw,
    load_percent,
    effective_diesel_price,
    total_fuel_cost,
    cost_per_hour,
    cost_per_kwh,
    avg_runtime_per_start,
    warnings,
    warningsBn,
  };
}

export function evaluateAlertStatus(
  input: MonthlyGeneratorReportInput,
  metrics: CalculatedMonthlyMetrics,
  threshold: Omit<GeneratorThreshold, 'created_by' | 'created_at' | 'updated_at'>
): AlertEvaluation {
  const reasons: string[] = [...metrics.warnings];
  const reasonsBn: string[] = [...metrics.warningsBn];

  // Structural data integrity problems take top priority
  if (metrics.warnings.length > 0) {
    return { status: 'Data Review Required', reasons, reasonsBn };
  }

  const warnRatio = threshold.warning_ratio ?? 0.85;
  let high = false;
  let warn = false;

  if (metrics.litres_per_hour !== null && threshold.max_lph !== null && threshold.max_lph > 0) {
    if (metrics.litres_per_hour > threshold.max_lph) {
      high = true;
      reasons.push(`Fuel rate ${metrics.litres_per_hour.toFixed(2)} L/h exceeds limit (${threshold.max_lph} L/h).`);
      reasonsBn.push(`জ্বালানি খরচ ${metrics.litres_per_hour.toFixed(2)} L/h সীমা (${threshold.max_lph} L/h) অতিক্রম করেছে।`);
    } else if (metrics.litres_per_hour >= threshold.max_lph * warnRatio) {
      warn = true;
      reasons.push(`Fuel rate ${metrics.litres_per_hour.toFixed(2)} L/h is near limit (${threshold.max_lph} L/h).`);
      reasonsBn.push(`জ্বালানি খরচ ${metrics.litres_per_hour.toFixed(2)} L/h সীমার কাছাকাছি।`);
    }
  }

  if (metrics.litres_per_hour !== null && threshold.min_lph !== null && metrics.litres_per_hour < threshold.min_lph && (metrics.running_hours ?? 0) > 0) {
    warn = true;
    reasons.push(`Unusually low fuel rate (${metrics.litres_per_hour.toFixed(2)} L/h < ${threshold.min_lph} L/h).`);
    reasonsBn.push(`অস্বাভাবিক কম জ্বালানি খরচ (${metrics.litres_per_hour.toFixed(2)} L/h)।`);
  }

  if (metrics.sfc_l_per_kwh !== null && threshold.max_sfc !== null && threshold.max_sfc > 0) {
    if (metrics.sfc_l_per_kwh > threshold.max_sfc) {
      high = true;
      reasons.push(`SFC ${metrics.sfc_l_per_kwh.toFixed(3)} L/kWh exceeds max (${threshold.max_sfc} L/kWh).`);
      reasonsBn.push(`SFC ${metrics.sfc_l_per_kwh.toFixed(3)} L/kWh সর্বোচ্চ সীমা (${threshold.max_sfc}) অতিক্রম করেছে।`);
    } else if (metrics.sfc_l_per_kwh >= threshold.max_sfc * warnRatio) {
      warn = true;
      reasons.push(`SFC ${metrics.sfc_l_per_kwh.toFixed(3)} L/kWh approaching limit.`);
      reasonsBn.push(`SFC ${metrics.sfc_l_per_kwh.toFixed(3)} L/kWh সীমার কাছাকাছি।`);
    }
  }

  if (metrics.kwh_per_litre !== null && threshold.min_kwh_per_l !== null && metrics.kwh_per_litre < threshold.min_kwh_per_l) {
    warn = true;
    reasons.push(`Efficiency ${metrics.kwh_per_litre.toFixed(2)} kWh/L below target (${threshold.min_kwh_per_l}).`);
    reasonsBn.push(`দক্ষতা ${metrics.kwh_per_litre.toFixed(2)} kWh/L লক্ষ্যমাত্রার (${threshold.min_kwh_per_l}) নিচে।`);
  }

  if (metrics.load_percent !== null && threshold.max_load_pct !== null && metrics.load_percent > threshold.max_load_pct) {
    warn = true;
    reasons.push(`Average load ${metrics.load_percent.toFixed(1)}% exceeds alert limit (${threshold.max_load_pct}%).`);
    reasonsBn.push(`গড় লোড ${metrics.load_percent.toFixed(1)}% সতর্ক সীমা (${threshold.max_load_pct}%) অতিক্রম করেছে।`);
  }

  if (high) return { status: 'High Consumption', reasons, reasonsBn };
  if (warn) return { status: 'Warning', reasons, reasonsBn };
  return {
    status: 'Normal',
    reasons: [`Operating within configured limits for ${input.generator_name}.`],
    reasonsBn: [`${input.generator_name} নির্ধারিত স্বাভাবিক সীমার মধ্যে চলছে।`],
  };
}

/**
 * Weighted period aggregation — strictly sums raw totals first,
 * then computes L/h, SFC, kWh/L, Load %, and Cost ratios.
 * NEVER averages monthly ratios.
 */
export function aggregatePeriodReports(reports: MonthlyGeneratorReport[]): PeriodAggregation {
  let total_running_hours = 0;
  let total_fuel_added = 0;
  let total_fuel_consumed = 0;
  let total_kwh = 0;
  let total_fuel_cost = 0;
  let total_fuel_for_cost = 0;
  let total_starts = 0;
  let weighted_rated_kw_hours = 0;
  let hours_with_kwh = 0;
  let kwh_with_fuel = 0;
  let fuel_with_kwh = 0;
  let hours_with_fuel = 0;
  let fuel_with_hours = 0;
  let cost_with_hours = 0;
  let hours_with_cost = 0;
  let cost_with_kwh = 0;
  let kwh_with_cost = 0;

  for (const r of reports) {
    const m = calculateMonthlyMetrics(r);
    total_fuel_added += m.fuel_added;
    if (r.total_starts && r.total_starts > 0) total_starts += r.total_starts;

    if (m.running_hours !== null && m.running_hours > 0) {
      total_running_hours += m.running_hours;
      if (m.rated_kw !== null) {
        weighted_rated_kw_hours += m.rated_kw * m.running_hours;
      }
    }
    if (m.fuel_consumed !== null && m.fuel_consumed >= 0) {
      total_fuel_consumed += m.fuel_consumed;
    }
    if (m.generated_kwh !== null && m.generated_kwh >= 0) {
      total_kwh += m.generated_kwh;
    }
    if (m.total_fuel_cost !== null && m.total_fuel_cost >= 0 && m.fuel_consumed !== null && m.fuel_consumed > 0) {
      total_fuel_cost += m.total_fuel_cost;
      total_fuel_for_cost += m.fuel_consumed;
    }

    if (m.fuel_consumed !== null && m.running_hours !== null && m.running_hours > 0) {
      fuel_with_hours += m.fuel_consumed;
      hours_with_fuel += m.running_hours;
    }
    if (m.generated_kwh !== null && m.running_hours !== null && m.running_hours > 0) {
      hours_with_kwh += m.running_hours;
    }
    if (m.generated_kwh !== null && m.generated_kwh > 0 && m.fuel_consumed !== null && m.fuel_consumed > 0) {
      kwh_with_fuel += m.generated_kwh;
      fuel_with_kwh += m.fuel_consumed;
    }
    if (m.total_fuel_cost !== null && m.running_hours !== null && m.running_hours > 0) {
      cost_with_hours += m.total_fuel_cost;
      hours_with_cost += m.running_hours;
    }
    if (m.total_fuel_cost !== null && m.generated_kwh !== null && m.generated_kwh > 0) {
      cost_with_kwh += m.total_fuel_cost;
      kwh_with_cost += m.generated_kwh;
    }
  }

  const weighted_avg_load_kw = hours_with_kwh > 0 ? safeDiv(total_kwh, hours_with_kwh) : null;
  const weighted_load_percent =
    weighted_rated_kw_hours > 0 ? (total_kwh / weighted_rated_kw_hours) * 100 : null;

  return {
    count: reports.length,
    total_running_hours,
    total_fuel_added,
    total_fuel_consumed,
    weighted_lph: hours_with_fuel > 0 ? safeDiv(fuel_with_hours, hours_with_fuel) : null,
    total_kwh,
    weighted_sfc_l_per_kwh: kwh_with_fuel > 0 ? safeDiv(fuel_with_kwh, kwh_with_fuel) : null,
    weighted_sfc_ml_per_kwh: kwh_with_fuel > 0 ? (fuel_with_kwh / kwh_with_fuel) * 1000 : null,
    weighted_kwh_per_litre: fuel_with_kwh > 0 ? safeDiv(kwh_with_fuel, fuel_with_kwh) : null,
    weighted_avg_load_kw,
    weighted_load_percent,
    total_fuel_cost,
    weighted_diesel_price: total_fuel_for_cost > 0 ? total_fuel_cost / total_fuel_for_cost : null,
    weighted_cost_per_hour: hours_with_cost > 0 ? safeDiv(cost_with_hours, hours_with_cost) : null,
    weighted_cost_per_kwh: kwh_with_cost > 0 ? safeDiv(cost_with_kwh, kwh_with_cost) : null,
    total_starts,
    avg_runtime_per_start: total_starts > 0 ? total_running_hours / total_starts : null,
  };
}

export function getPreviousMonthComparison(
  target: MonthlyGeneratorReport,
  allReports: MonthlyGeneratorReport[]
): ComparisonDelta {
  const prevYear = target.report_month === 1 ? target.report_year - 1 : target.report_year;
  const prevMonth = target.report_month === 1 ? 12 : target.report_month - 1;
  const prev = allReports.find(
    (r) => r.generator_id === target.generator_id && r.report_year === prevYear && r.report_month === prevMonth
  );
  if (!prev) {
    return { prevFuel: null, fuelDeltaPct: null, prevCost: null, costDeltaPct: null, prevLph: null, lphDeltaPct: null };
  }
  const currM = calculateMonthlyMetrics(target);
  const prevM = calculateMonthlyMetrics(prev);
  const pct = (c: number | null, p: number | null): number | null => {
    if (c === null || p === null || p <= 0) return null;
    return ((c - p) / p) * 100;
  };
  return {
    prevFuel: prevM.fuel_consumed,
    fuelDeltaPct: pct(currM.fuel_consumed, prevM.fuel_consumed),
    prevCost: prevM.total_fuel_cost,
    costDeltaPct: pct(currM.total_fuel_cost, prevM.total_fuel_cost),
    prevLph: prevM.litres_per_hour,
    lphDeltaPct: pct(currM.litres_per_hour, prevM.litres_per_hour),
  };
}

export interface UnitTestCaseResult {
  metric: string;
  expected: string;
  actual: string;
  passed: boolean;
}

export interface UnitTestSummary {
  passedCount: number;
  totalCount: number;
  allPassed: boolean;
  cases: UnitTestCaseResult[];
}

export function runGeneratorUnitTest(): UnitTestSummary {
  const sample: MonthlyGeneratorReportInput = {
    generator_id: 'gen-300',
    generator_name: 'Generator 02 (300 kVA)',
    capacity_kva: 300,
    rated_pf: 0.8,
    fuel_type: 'Diesel',
    report_year: 2026,
    report_month: 12,
    opening_fuel: 200,
    fuel_purchased: 100,
    transfer_in: 0,
    transfer_out: 0,
    closing_fuel: 180,
    diesel_price: 105,
    purchases: [],
    hour_opening: 1000,
    hour_closing: 1010,
    manual_hours: null,
    manual_minutes: null,
    total_starts: 2,
    testing_hours: 0,
    kwh_opening: 15000,
    kwh_closing: 15400,
    kwh_multiplier: 1,
    manual_kwh: null,
    actual_avg_pf: 0.8,
    meter_reset: false,
    remarks: 'Automated unit test sample',
  };

  const m = calculateMonthlyMetrics(sample);
  const closeTo = (a: number | null, b: number, tol = 0.01) => a !== null && Math.abs(a - b) <= tol;

  const cases: UnitTestCaseResult[] = [
    { metric: 'Total Running Hours', expected: '10.00 h', actual: m.running_hours !== null ? `${m.running_hours.toFixed(2)} h` : 'N/A', passed: closeTo(m.running_hours, 10) },
    { metric: 'Total Fuel Consumed', expected: '120.00 L', actual: m.fuel_consumed !== null ? `${m.fuel_consumed.toFixed(2)} L` : 'N/A', passed: closeTo(m.fuel_consumed, 120) },
    { metric: 'Fuel Rate (L/h)', expected: '12.00 L/h', actual: m.litres_per_hour !== null ? `${m.litres_per_hour.toFixed(2)} L/h` : 'N/A', passed: closeTo(m.litres_per_hour, 12) },
    { metric: 'Generated Energy (kWh)', expected: '400.00 kWh', actual: m.generated_kwh !== null ? `${m.generated_kwh.toFixed(2)} kWh` : 'N/A', passed: closeTo(m.generated_kwh, 400) },
    { metric: 'SFC (L/kWh)', expected: '0.30 L/kWh', actual: m.sfc_l_per_kwh !== null ? `${m.sfc_l_per_kwh.toFixed(2)} L/kWh` : 'N/A', passed: closeTo(m.sfc_l_per_kwh, 0.30) },
    { metric: 'SFC (mL/kWh)', expected: '300.00 mL/kWh', actual: m.sfc_ml_per_kwh !== null ? `${m.sfc_ml_per_kwh.toFixed(2)} mL/kWh` : 'N/A', passed: closeTo(m.sfc_ml_per_kwh, 300) },
    { metric: 'Energy Efficiency (kWh/L)', expected: '3.33 kWh/L', actual: m.kwh_per_litre !== null ? `${m.kwh_per_litre.toFixed(2)} kWh/L` : 'N/A', passed: closeTo(m.kwh_per_litre, 3.3333, 0.01) },
    { metric: 'Average Load (kW)', expected: '40.00 kW', actual: m.avg_load_kw !== null ? `${m.avg_load_kw.toFixed(2)} kW` : 'N/A', passed: closeTo(m.avg_load_kw, 40) },
    { metric: 'Load Percentage (%)', expected: '16.67%', actual: m.load_percent !== null ? `${m.load_percent.toFixed(2)}%` : 'N/A', passed: closeTo(m.load_percent, 16.6667, 0.01) },
    { metric: 'Total Fuel Cost (BDT)', expected: '12,600.00 BDT', actual: m.total_fuel_cost !== null ? `${m.total_fuel_cost.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} BDT` : 'N/A', passed: closeTo(m.total_fuel_cost, 12600) },
    { metric: 'Cost per Hour (BDT/h)', expected: '1,260.00 BDT/h', actual: m.cost_per_hour !== null ? `${m.cost_per_hour.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} BDT/h` : 'N/A', passed: closeTo(m.cost_per_hour, 1260) },
    { metric: 'Cost per kWh (BDT/kWh)', expected: '31.50 BDT/kWh', actual: m.cost_per_kwh !== null ? `${m.cost_per_kwh.toFixed(2)} BDT/kWh` : 'N/A', passed: closeTo(m.cost_per_kwh, 31.50) },
  ];

  const passedCount = cases.filter((c) => c.passed).length;
  return {
    passedCount,
    totalCount: cases.length,
    allPassed: passedCount === cases.length,
    cases,
  };
}
