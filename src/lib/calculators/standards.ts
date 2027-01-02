import type { CalcCategoryMeta, CalcInputs, StandardProfileId, StandardProfileMeta } from './types';

export const CALC_CATEGORIES: CalcCategoryMeta[] = [
  {
    id: 'cable',
    code: 'A',
    labelEn: 'Electrical Cable',
    labelBn: 'ইলেকট্রিক্যাল কেবল',
    descEn: 'Sizing, ampacity, voltage drop, power loss, derating, SC withstand, tray & conduit',
    descBn: 'কেবল সাইজ, অ্যাম্পাসিটি, ভোল্টেজ ড্রপ, পাওয়ার লস ও শর্ট-সার্কিট',
    iconName: 'Cable',
  },
  {
    id: 'load_power',
    code: 'B',
    labelEn: 'Load & Power',
    labelBn: 'লোড ও পাওয়ার',
    descEn: '1Φ/3Φ power, kW/kVAR/kVA, PF, current, demand, diversity, bill & UPS load',
    descBn: 'সিঙ্গেল/থ্রি-ফেজ পাওয়ার, ডিমান্ড, ডাইভারসিটি ও বিল হিসাব',
    iconName: 'Zap',
  },
  {
    id: 'busbar',
    code: 'C',
    labelEn: 'Busbar Engineering',
    labelBn: 'বাসবার ইঞ্জিনিয়ারিং',
    descEn: 'Cu/Al busbar sizing, temp rise, SC withstand, voltage drop, weight & expansion',
    descBn: 'কপার/অ্যালুমিনিয়াম বাসবার সাইজ, তাপমাত্রা ও শর্ট-সার্কিট',
    iconName: 'Layers',
  },
  {
    id: 'transformer',
    code: 'D',
    labelEn: 'Transformer & Substation',
    labelBn: 'ট্রান্সফরমার ও সাবস্টেশন',
    descEn: 'kVA sizing, losses, efficiency, %Z, tap, CT/PT, capacitor bank & NGR',
    descBn: 'ট্রান্সফরমার সাইজিং, লস, CT/PT, ক্যাপাসিটর ব্যাংক ও সাবস্টেশন',
    iconName: 'Cpu',
  },
  {
    id: 'protection',
    code: 'E',
    labelEn: 'Breaker & Protection',
    labelBn: 'ব্রেকার ও প্রোটেকশন',
    descEn: 'MCB/MCCB/ACB/VCB, RCCB/RCBO, fuse, short circuit, IDMT relay & SPD',
    descBn: 'ব্রেকার নির্বাচন, শর্ট-সার্কিট, রিলে সেটিং ও SPD',
    iconName: 'ShieldCheck',
  },
  {
    id: 'motor',
    code: 'F',
    labelEn: 'Motor & Industrial',
    labelBn: 'মোটর ও ইন্ডাস্ট্রিয়াল',
    descEn: '1Φ/3Φ motor FLC, starter, VFD, slip, torque, RPM, pump, fan & compressor',
    descBn: 'মোটর FLC, স্টার্টার, VFD, টর্ক, পাম্প ও ফ্যান পাওয়ার',
    iconName: 'Cog',
  },
  {
    id: 'earthing',
    code: 'G',
    labelEn: 'Earthing & Lightning',
    labelBn: 'আর্থিং ও লাইটনিং',
    descEn: 'Earth rod, soil resistivity, grid resistance, step/touch voltage & LPS',
    descBn: 'আর্থ রড, গ্রিড রেজিস্ট্যান্স, স্টেপ/টাচ ভোল্টেজ ও লাইটনিং',
    iconName: 'Activity',
  },
  {
    id: 'hvac',
    code: 'H',
    labelEn: 'HVAC & Air Conditioning',
    labelBn: 'এসি ও এইচভিএসি',
    descEn: 'BTU cooling load, tonnage, room area/volume, ACH, CFM, duct & EER/SEER',
    descBn: 'এসি BTU, টনেজ, কুলিং লোড, CFM ও ডাক্ট সাইজিং',
    iconName: 'Wind',
  },
  {
    id: 'electronics',
    code: 'I',
    labelEn: 'Electronics Circuits',
    labelBn: 'ইলেকট্রনিক্স সার্কিট',
    descEn: 'Ohm/Kirchhoff, resistor/SMD/color codes, RLC, resonance, divider, LED & rectifier',
    descBn: 'ওহমস ল, রেজিস্টর কালার/SMD কোড, RLC, ডায়োড ও রেকটিফায়ার',
    iconName: 'CircuitBoard',
  },
  {
    id: 'semiconductor',
    code: 'J',
    labelEn: 'Semiconductor & Devices',
    labelBn: 'সেমিকন্ডাক্টর ও ট্রানজিস্টর',
    descEn: 'BJT, MOSFET, IGBT, SCR/TRIAC, losses, gate drive & heatsink thermal sizing',
    descBn: 'BJT, MOSFET, IGBT লস, গেট ড্রাইভ ও হিটসিংক সাইজিং',
    iconName: 'Microchip',
  },
  {
    id: 'solar_battery',
    code: 'K',
    labelEn: 'Battery, Solar & Energy',
    labelBn: 'ব্যাটারি, সোলার ও এনার্জি',
    descEn: 'Battery bank, backup time, PV sizing, MPPT, DC cable, on-grid/off-grid/hybrid',
    descBn: 'ব্যাটারি ব্যাকআপ, সোলার প্যানেল, MPPT ও DC কেবল',
    iconName: 'Sun',
  },
  {
    id: 'lighting_equipment',
    code: 'L',
    labelEn: 'Lighting & Equipment',
    labelBn: 'লাইটিং ও ইকুইপমেন্ট',
    descEn: 'Lux/lumen LED sizing, lighting circuit, fan/heater/pump, generator & UPS sizing',
    descBn: 'LED লাইটিং, লাক্স, লুমেন, ফ্যান, হিটার, জেনারেটর ও UPS',
    iconName: 'Lightbulb',
  },
];

export const STANDARD_PROFILES: Record<StandardProfileId, StandardProfileMeta> = {
  BNBC_2020: {
    id: 'BNBC_2020',
    label: 'BNBC 2020 (Bangladesh)',
    region: 'Bangladesh',
    defaultFreqHz: 50,
    defaultLv1Ph: 230,
    defaultLv3Ph: 400,
    vdLimitLightingPct: 3,
    vdLimitPowerPct: 5,
    defaultAmbientC: 40,
    note: 'Bangladesh context (50 Hz, 230/400 V, 40 °C reference ambient). Verify exact clauses against official BNBC 2020 Part 8 Ch. 1–2.',
  },
  IEC: {
    id: 'IEC',
    label: 'IEC (International)',
    region: 'International',
    defaultFreqHz: 50,
    defaultLv1Ph: 230,
    defaultLv3Ph: 400,
    vdLimitLightingPct: 3,
    vdLimitPowerPct: 5,
    defaultAmbientC: 30,
    note: 'IEC 60364 / 60287 / 60909 baseline (50 Hz, 230/400 V, 30 °C air ambient reference).',
  },
  BS_7671: {
    id: 'BS_7671',
    label: 'BS 7671 (UK Wiring)',
    region: 'United Kingdom',
    defaultFreqHz: 50,
    defaultLv1Ph: 230,
    defaultLv3Ph: 400,
    vdLimitLightingPct: 3,
    vdLimitPowerPct: 5,
    defaultAmbientC: 30,
    note: 'BS 7671 18th Edition guidance (50 Hz, 230/400 V, Appendix 4 voltage drop: 3% lighting, 5% other).',
  },
  NEC_NFPA70: {
    id: 'NEC_NFPA70',
    label: 'NEC / NFPA 70 (US)',
    region: 'North America',
    defaultFreqHz: 60,
    defaultLv1Ph: 120,
    defaultLv3Ph: 208,
    vdLimitLightingPct: 3,
    vdLimitPowerPct: 5,
    defaultAmbientC: 30,
    note: 'NFPA 70 baseline (60 Hz, 30 °C ambient). Metric mm² equivalents shown; verify exact AWG/kcmil tables in NEC Ch. 3.',
  },
  IEEE: {
    id: 'IEEE',
    label: 'IEEE (Power Systems)',
    region: 'Global Utility / Industrial',
    defaultFreqHz: 50,
    defaultLv1Ph: 230,
    defaultLv3Ph: 400,
    vdLimitLightingPct: 3,
    vdLimitPowerPct: 5,
    defaultAmbientC: 35,
    note: 'IEEE 80 / 519 / 1584 / 43 power systems context. Confirm utility-specific nominal voltage & fault duty.',
  },
};

// Standard IEC 60228 metric cable cross-sections (mm²) with indicative reference ampacity
// NOTE: Preliminary reference values modeled from IEC 60364-5-52 Table B.52.3/B.52.5 ranges.
// Always verify exact rating against manufacturer datasheet & official edition.
export interface CableSizeRow {
  area: number;
  cuPvc3Ph: number; // Method C/E reference @ 30°C air, 70°C PVC
  cuXlpe3Ph: number; // Method C/E reference @ 30°C air, 90°C XLPE
  alPvc3Ph: number;
  alXlpe3Ph: number;
  /** Indicative AC reactance at 50 Hz (Ohm/km) */
  reactanceOhmKm: number;
  /** Indicative cable outer diameter mm (4-core approx) */
  odMmApprox: number;
}

export const METRIC_CABLE_TABLE: CableSizeRow[] = [
  { area: 1.5, cuPvc3Ph: 15.5, cuXlpe3Ph: 20, alPvc3Ph: 12, alXlpe3Ph: 15.5, reactanceOhmKm: 0.115, odMmApprox: 11 },
  { area: 2.5, cuPvc3Ph: 21, cuXlpe3Ph: 27, alPvc3Ph: 16.5, alXlpe3Ph: 21, reactanceOhmKm: 0.11, odMmApprox: 12.5 },
  { area: 4, cuPvc3Ph: 28, cuXlpe3Ph: 36, alPvc3Ph: 22, alXlpe3Ph: 28, reactanceOhmKm: 0.105, odMmApprox: 14 },
  { area: 6, cuPvc3Ph: 36, cuXlpe3Ph: 46, alPvc3Ph: 28, alXlpe3Ph: 36, reactanceOhmKm: 0.1, odMmApprox: 15.5 },
  { area: 10, cuPvc3Ph: 50, cuXlpe3Ph: 63, alPvc3Ph: 39, alXlpe3Ph: 49, reactanceOhmKm: 0.094, odMmApprox: 18 },
  { area: 16, cuPvc3Ph: 68, cuXlpe3Ph: 85, alPvc3Ph: 53, alXlpe3Ph: 66, reactanceOhmKm: 0.09, odMmApprox: 20.5 },
  { area: 25, cuPvc3Ph: 89, cuXlpe3Ph: 112, alPvc3Ph: 70, alXlpe3Ph: 87, reactanceOhmKm: 0.086, odMmApprox: 24 },
  { area: 35, cuPvc3Ph: 110, cuXlpe3Ph: 138, alPvc3Ph: 86, alXlpe3Ph: 107, reactanceOhmKm: 0.083, odMmApprox: 27 },
  { area: 50, cuPvc3Ph: 134, cuXlpe3Ph: 168, alPvc3Ph: 104, alXlpe3Ph: 130, reactanceOhmKm: 0.082, odMmApprox: 31 },
  { area: 70, cuPvc3Ph: 171, cuXlpe3Ph: 213, alPvc3Ph: 133, alXlpe3Ph: 166, reactanceOhmKm: 0.08, odMmApprox: 35.5 },
  { area: 95, cuPvc3Ph: 207, cuXlpe3Ph: 258, alPvc3Ph: 161, alXlpe3Ph: 201, reactanceOhmKm: 0.079, odMmApprox: 40.5 },
  { area: 120, cuPvc3Ph: 239, cuXlpe3Ph: 299, alPvc3Ph: 186, alXlpe3Ph: 233, reactanceOhmKm: 0.078, odMmApprox: 44.5 },
  { area: 150, cuPvc3Ph: 272, cuXlpe3Ph: 344, alPvc3Ph: 212, alXlpe3Ph: 268, reactanceOhmKm: 0.077, odMmApprox: 49 },
  { area: 185, cuPvc3Ph: 310, cuXlpe3Ph: 392, alPvc3Ph: 242, alXlpe3Ph: 306, reactanceOhmKm: 0.076, odMmApprox: 53.5 },
  { area: 240, cuPvc3Ph: 364, cuXlpe3Ph: 461, alPvc3Ph: 284, alXlpe3Ph: 360, reactanceOhmKm: 0.075, odMmApprox: 60 },
  { area: 300, cuPvc3Ph: 419, cuXlpe3Ph: 530, alPvc3Ph: 327, alXlpe3Ph: 414, reactanceOhmKm: 0.074, odMmApprox: 66 },
  { area: 400, cuPvc3Ph: 486, cuXlpe3Ph: 615, alPvc3Ph: 379, alXlpe3Ph: 480, reactanceOhmKm: 0.073, odMmApprox: 74 },
  { area: 500, cuPvc3Ph: 545, cuXlpe3Ph: 690, alPvc3Ph: 425, alXlpe3Ph: 538, reactanceOhmKm: 0.072, odMmApprox: 82 },
  { area: 630, cuPvc3Ph: 615, cuXlpe3Ph: 775, alPvc3Ph: 480, alXlpe3Ph: 605, reactanceOhmKm: 0.071, odMmApprox: 90 },
];

/** Resistivity at 20 °C (Ohm·mm²/m) and temp coefficient (1/°C) */
export const CONDUCTOR_PROPS = {
  copper: { rho20: 0.017241, alpha: 0.00393, densityKgM3: 8960, expansionPerC: 16.5e-6 },
  aluminium: { rho20: 0.028264, alpha: 0.00403, densityKgM3: 2700, expansionPerC: 23.1e-6 },
} as const;

/** Adiabatic short-circuit k-factors (IEC 60364-4-43 / Table 43A indicative) */
export const ADIABATIC_K = {
  copper_pvc: 115,
  copper_xlpe: 143,
  aluminium_pvc: 76,
  aluminium_xlpe: 94,
} as const;

/** Ambient air temp correction factor vs 30 °C ref (formula approx IEC 60364-5-52 Table B.52.14) */
export function getAmbientFactor(ambientC: number, insulation: 'pvc' | 'xlpe', buried = false): number {
  const maxTemp = insulation === 'xlpe' ? 90 : 70;
  const refTemp = buried ? 20 : 30;
  if (ambientC >= maxTemp) return 0;
  const raw = Math.sqrt(Math.max(0, (maxTemp - ambientC) / (maxTemp - refTemp)));
  return Math.max(0, Math.min(1.22, Number(raw.toFixed(3))));
}

/** Grouping factor indicative lookup (IEC 60364-5-52 Table B.52.17 bunched/touching single layer) */
export function getGroupingFactor(numCircuits: number, installation: string): number {
  const n = Math.max(1, Math.round(numCircuits));
  if (n === 1) return 1.0;
  if (installation === 'overhead') {
    const map: Record<number, number> = { 2: 0.94, 3: 0.9, 4: 0.87, 5: 0.85, 6: 0.83 };
    return map[n] ?? Math.max(0.7, 0.83 - (n - 6) * 0.015);
  }
  const map: Record<number, number> = {
    2: 0.8,
    3: 0.7,
    4: 0.65,
    5: 0.6,
    6: 0.57,
    7: 0.54,
    8: 0.52,
    9: 0.5,
  };
  return map[n] ?? Math.max(0.38, 0.5 - (n - 9) * 0.012);
}

/** Installation method factor relative to free air/clip-direct 3-phase reference */
export function getInstallationFactor(method: string): number {
  switch (method) {
    case 'overhead':
      return 1.12;
    case 'tray':
      return 1.0;
    case 'clipped':
      return 0.96;
    case 'underground':
      return 0.92;
    case 'conduit':
      return 0.78;
    default:
      return 1.0;
  }
}

export const STANDARD_BREAKER_RATINGS_A = [
  6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000,
  1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300,
];

export const STANDARD_TRANSFORMER_KVA = [
  25, 50, 75, 100, 160, 200, 250, 315, 400, 500, 630, 750, 800, 1000, 1250, 1500, 1600, 2000, 2500,
  3150, 4000, 5000,
];

export const STANDARD_FUSE_RATINGS_A = [
  2, 4, 6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800,
];

export const E24_BASE = [
  1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6,
  6.2, 6.8, 7.5, 8.2, 9.1,
];

export function nearestE24(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const exp = Math.floor(Math.log10(value));
  const scaled = value / Math.pow(10, exp);
  let best = E24_BASE[0];
  let bestDiff = Math.abs(scaled - best);
  for (const b of E24_BASE) {
    const diff = Math.abs(scaled - b);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = b;
    }
  }
  return Number((best * Math.pow(10, exp)).toPrecision(3));
}

export function nextStandardRating(value: number, list: number[]): number {
  for (const r of list) {
    if (r >= value - 1e-9) return r;
  }
  return list[list.length - 1];
}

// ─── Safe Numeric Validation Helpers ───
export function nVal(inputs: CalcInputs, key: string, fallback = 0): number {
  const v = inputs[key];
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function sVal(inputs: CalcInputs, key: string, fallback = ''): string {
  const v = inputs[key];
  return v === undefined || v === null ? fallback : String(v);
}

export function bVal(inputs: CalcInputs, key: string, fallback = false): boolean {
  const v = inputs[key];
  return typeof v === 'boolean' ? v : Boolean(v ?? fallback);
}

export function fNum(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs > 0 && abs < 0.0001) return v.toExponential(3);
  if (abs >= 1e7) return v.toExponential(3);
  return v.toLocaleString('en-US', {
    minimumFractionDigits: abs >= 1000 ? Math.min(digits, 1) : 0,
    maximumFractionDigits: digits,
  });
}

export function errResult(message: string, formulaSummary = '—', standardRefs: { code: string }[] = []) {
  return {
    outputs: [],
    formulaSummary,
    steps: [],
    interpretation: message,
    assumptions: [],
    limitations: [],
    warnings: [message],
    standardRefs,
    requiresProVerification: false,
    status: 'danger' as const,
    error: message,
  };
}

export function conductorResistanceOhmPerKm(
  areaMm2: number,
  material: 'copper' | 'aluminium',
  operatingTempC: number
): number {
  if (areaMm2 <= 0) return Infinity;
  const props = CONDUCTOR_PROPS[material];
  const rhoT = props.rho20 * (1 + props.alpha * (operatingTempC - 20));
  return (rhoT / areaMm2) * 1000;
}

export function pickCableBaseAmpacity(
  row: CableSizeRow,
  material: 'copper' | 'aluminium',
  insulation: 'pvc' | 'xlpe',
  phase: '1ph' | '3ph' | 'dc'
): number {
  const base3 =
    material === 'copper'
      ? insulation === 'xlpe'
        ? row.cuXlpe3Ph
        : row.cuPvc3Ph
      : insulation === 'xlpe'
        ? row.alXlpe3Ph
        : row.alPvc3Ph;
  // Single-phase / DC 2-loaded conductors carry ~15% more than 3-loaded conductors (IEC 60364-5-52 ref)
  return phase === '3ph' ? base3 : Math.round(base3 * 1.15 * 10) / 10;
}
