import { errResult, fNum, nVal, nearestE24, sVal } from './standards';
import type { CalcDefinition } from './types';

const COLOR_DIGITS: Record<string, { digit: number; hex: string; label: string }> = {
  black: { digit: 0, hex: '#111827', label: 'Black' },
  brown: { digit: 1, hex: '#78350f', label: 'Brown' },
  red: { digit: 2, hex: '#dc2626', label: 'Red' },
  orange: { digit: 3, hex: '#ea580c', label: 'Orange' },
  yellow: { digit: 4, hex: '#eab308', label: 'Yellow' },
  green: { digit: 5, hex: '#16a34a', label: 'Green' },
  blue: { digit: 6, hex: '#2563eb', label: 'Blue' },
  violet: { digit: 7, hex: '#7c3aed', label: 'Violet' },
  grey: { digit: 8, hex: '#6b7280', label: 'Grey' },
  white: { digit: 9, hex: '#f8fafc', label: 'White' },
};

const MULTIPLIERS: Record<string, { mult: number; hex: string; label: string }> = {
  black: { mult: 1, hex: '#111827', label: '×1 Ω' },
  brown: { mult: 10, hex: '#78350f', label: '×10 Ω' },
  red: { mult: 100, hex: '#dc2626', label: '×100 Ω' },
  orange: { mult: 1e3, hex: '#ea580c', label: '×1 kΩ' },
  yellow: { mult: 1e4, hex: '#eab308', label: '×10 kΩ' },
  green: { mult: 1e5, hex: '#16a34a', label: '×100 kΩ' },
  blue: { mult: 1e6, hex: '#2563eb', label: '×1 MΩ' },
  gold: { mult: 0.1, hex: '#ca8a04', label: '×0.1 Ω' },
  silver: { mult: 0.01, hex: '#94a3b8', label: '×0.01 Ω' },
};

const TOLERANCES: Record<string, { pct: string; hex: string }> = {
  brown: { pct: '±1%', hex: '#78350f' },
  red: { pct: '±2%', hex: '#dc2626' },
  green: { pct: '±0.5%', hex: '#16a34a' },
  blue: { pct: '±0.25%', hex: '#2563eb' },
  gold: { pct: '±5%', hex: '#ca8a04' },
  silver: { pct: '±10%', hex: '#94a3b8' },
};

function fmtOhms(ohms: number): string {
  if (!Number.isFinite(ohms) || ohms < 0) return '—';
  if (ohms >= 1e6) return `${fNum(ohms / 1e6, 3)} MΩ`;
  if (ohms >= 1e3) return `${fNum(ohms / 1e3, 3)} kΩ`;
  return `${fNum(ohms, 3)} Ω`;
}

export const ELECTRONICS_SEMI_CALCULATORS: CalcDefinition[] = [
  // ─── Category I: Electronics Circuits ───
  {
    id: 'ohms_law_ac_waveforms',
    category: 'electronics',
    titleEn: "Ohm's Law, Power & AC Waveforms (RMS/Peak/Avg)",
    titleBn: 'ওহমস ল ও AC ওয়েভফর্ম (RMS/Peak/Avg)',
    subtitleEn: 'Solve V, I, R, P plus sine-wave Vrms, Vpk, Vpp & Vavg conversion',
    keywords: ['ohms law', 'kirchhoff', 'resistor', 'power', 'rms', 'peak', 'average', 'wavelength', 'frequency'],
    phaseSupport: 'general',
    standardRefs: [{ code: 'IEC 60050' }],
    fields: [
      {
        key: 'mode',
        labelEn: 'Solve From',
        type: 'select',
        defaultValue: 'vr',
        options: [
          { value: 'vr', labelEn: 'Voltage (V) + Resistance (Ω)' },
          { value: 'vi', labelEn: 'Voltage (V) + Current (A)' },
          { value: 'ir', labelEn: 'Current (A) + Resistance (Ω)' },
          { value: 'vp', labelEn: 'Voltage (V) + Power (W)' },
        ],
      },
      { key: 'v', labelEn: 'Voltage (Vrms or DC)', type: 'number', unit: 'V', defaultValue: 24, min: 0.001, step: 'any' },
      { key: 'i', labelEn: 'Current', type: 'number', unit: 'A', defaultValue: 2, min: 0.0001, step: 'any' },
      { key: 'r', labelEn: 'Resistance', type: 'number', unit: 'Ω', defaultValue: 12, min: 0.0001, step: 'any' },
      { key: 'p', labelEn: 'Power', type: 'number', unit: 'W', defaultValue: 48, min: 0.0001, step: 'any' },
      { key: 'freqHz', labelEn: 'Frequency (for period / λ)', type: 'number', unit: 'Hz', defaultValue: 50, min: 0.01, step: 'any' },
    ],
    compute: (inputs) => {
      const m = sVal(inputs, 'mode', 'vr');
      let V = nVal(inputs, 'v', 0);
      let I = nVal(inputs, 'i', 0);
      let R = nVal(inputs, 'r', 0);
      let P = nVal(inputs, 'p', 0);
      const f = nVal(inputs, 'freqHz', 50);

      if (m === 'vr') {
        if (V <= 0 || R <= 0) return errResult('V and R must be > 0.');
        I = V / R; P = V * I;
      } else if (m === 'vi') {
        if (V <= 0 || I <= 0) return errResult('V and I must be > 0.');
        R = V / I; P = V * I;
      } else if (m === 'ir') {
        if (I <= 0 || R <= 0) return errResult('I and R must be > 0.');
        V = I * R; P = V * I;
      } else {
        if (V <= 0 || P <= 0) return errResult('V and P must be > 0.');
        I = P / V; R = V / I;
      }

      const vPk = V * Math.SQRT2;
      const vPp = 2 * vPk;
      const vAvg = (2 * vPk) / Math.PI;
      const wavelengthM = f > 0 ? 299792458 / f : 0;

      return {
        outputs: [
          { labelEn: 'Voltage (Vrms)', value: fNum(V, 4), unit: 'V', primary: true },
          { labelEn: 'Current (I)', value: fNum(I, 4), unit: 'A', primary: true },
          { labelEn: 'Resistance (R)', value: fmtOhms(R), primary: true },
          { labelEn: 'Power (P)', value: fNum(P, 4), unit: 'W' },
          { labelEn: 'Peak Voltage (Vp)', value: fNum(vPk, 3), unit: 'V' },
          { labelEn: 'Peak-to-Peak (Vpp)', value: fNum(vPp, 3), unit: 'V' },
          { labelEn: 'Rectified Avg (Vavg)', value: fNum(vAvg, 3), unit: 'V' },
          { labelEn: 'EM Wavelength (λ)', value: wavelengthM >= 1000 ? `${fNum(wavelengthM / 1000, 2)} km` : `${fNum(wavelengthM, 3)} m` },
        ],
        formulaSummary: 'V = I·R · P = V·I = I²R = V²/R · Vpk = Vrms·√2 · λ = c/f',
        steps: [
          { title: "Ohm's Law", formula: 'V = I×R, P = V×I', substitution: `V=${fNum(V, 3)}, I=${fNum(I, 3)}, R=${fNum(R, 3)}`, result: `P = ${fNum(P, 3)} W` },
        ],
        interpretation: `Circuit dissipates ${fNum(P, 3)} W. Use resistor power rating ≥ ${fNum(P * 2, 2)} W (2× derating).`,
        assumptions: ['Pure resistive load for DC/RMS; sinusoidal waveform for Vpk/Vavg.'],
        limitations: ['For reactive AC loads use RLC Impedance calculator.'],
        warnings: [],
        standardRefs: [{ code: 'IEC 60050' }],
        requiresProVerification: false,
        status: 'ok',
      };
    },
  },
  {
    id: 'resistor_color_code',
    category: 'electronics',
    titleEn: 'Resistor Color Code Decoder (4-Band & 5-Band)',
    titleBn: 'রেজিস্টর কালার কোড ডিকোডার',
    subtitleEn: 'Interactive visual color-band resistor calculator with tolerance & min/max range',
    keywords: ['resistor color code', '4 band', '5 band', 'color', 'ohm', 'tolerance'],
    phaseSupport: 'general',
    standardRefs: [{ code: 'IEC 60062', edition: 'Ed. 6.0' }],
    fields: [
      { key: 'band1', labelEn: 'Band 1 (1st Digit)', type: 'select', defaultValue: 'brown', options: Object.entries(COLOR_DIGITS).filter(([k]) => k !== 'black').map(([k, v]) => ({ value: k, labelEn: `${v.label} (${v.digit})` })) },
      { key: 'band2', labelEn: 'Band 2 (2nd Digit)', type: 'select', defaultValue: 'black', options: Object.entries(COLOR_DIGITS).map(([k, v]) => ({ value: k, labelEn: `${v.label} (${v.digit})` })) },
      { key: 'multiplier', labelEn: 'Multiplier Band', type: 'select', defaultValue: 'red', options: Object.entries(MULTIPLIERS).map(([k, v]) => ({ value: k, labelEn: `${k[0].toUpperCase() + k.slice(1)} (${v.label})` })) },
      { key: 'tolerance', labelEn: 'Tolerance Band', type: 'select', defaultValue: 'gold', options: Object.entries(TOLERANCES).map(([k, v]) => ({ value: k, labelEn: `${k[0].toUpperCase() + k.slice(1)} (${v.pct})` })) },
    ],
    compute: (inputs) => {
      const b1 = COLOR_DIGITS[sVal(inputs, 'band1', 'brown')] ?? COLOR_DIGITS.brown;
      const b2 = COLOR_DIGITS[sVal(inputs, 'band2', 'black')] ?? COLOR_DIGITS.black;
      const mKey = sVal(inputs, 'multiplier', 'red');
      const m = MULTIPLIERS[mKey] ?? MULTIPLIERS.red;
      const tKey = sVal(inputs, 'tolerance', 'gold');
      const t = TOLERANCES[tKey] ?? TOLERANCES.gold;

      const valueOhm = (b1.digit * 10 + b2.digit) * m.mult;
      const tolFrac = Number(t.pct.replace(/[^0-9.]/g, '')) / 100;
      const formatted = fmtOhms(valueOhm);

      return {
        outputs: [
          { labelEn: 'Resistance Value', value: formatted, primary: true },
          { labelEn: 'Tolerance', value: t.pct, primary: true },
          { labelEn: 'Min Value', value: fmtOhms(valueOhm * (1 - tolFrac)) },
          { labelEn: 'Max Value', value: fmtOhms(valueOhm * (1 + tolFrac)) },
        ],
        formulaSummary: 'R = (D1 × 10 + D2) × Multiplier ± Tolerance',
        steps: [
          { title: 'Decode Bands', formula: 'R = (D1D2) × M', substitution: `(${b1.digit}${b2.digit}) × ${m.mult}`, result: `${formatted} ${t.pct}` },
        ],
        interpretation: `Decoded resistor value is ${formatted} with ${t.pct} tolerance.`,
        assumptions: ['Standard 4-band axial resistor marking (IEC 60062).'],
        limitations: [],
        warnings: [],
        standardRefs: [{ code: 'IEC 60062' }],
        requiresProVerification: false,
        status: 'ok',
        visual: {
          type: 'resistor_bands',
          bands: [
            { color: b1.hex, label: `${b1.digit}`, meaning: `1st: ${b1.label}` },
            { color: b2.hex, label: `${b2.digit}`, meaning: `2nd: ${b2.label}` },
            { color: m.hex, label: m.label, meaning: `Mult: ${mKey}` },
            { color: t.hex, label: t.pct, meaning: `Tol: ${tKey}` },
          ],
          formattedValue: formatted,
          toleranceText: t.pct,
        },
      };
    },
  },
  {
    id: 'smd_resistor_decoder',
    category: 'electronics',
    titleEn: 'SMD Resistor Code Decoder (3-Digit / 4-Digit / R)',
    titleBn: 'SMD রেজিস্টর কোড ডিকোডার',
    subtitleEn: 'Decode SMD chip markings like 472, 1003, 4R7, R015 instantly',
    keywords: ['smd resistor', 'smd code', '472', '103', '4r7', 'surface mount'],
    phaseSupport: 'general',
    standardRefs: [{ code: 'IEC 60062' }],
    fields: [
      { key: 'code', labelEn: 'SMD Code (e.g. 472, 1003, 4R7, R022)', type: 'text', defaultValue: '472' },
    ],
    compute: (inputs) => {
      const raw = sVal(inputs, 'code', '').trim().toUpperCase();
      if (!raw) return errResult('Enter an SMD resistor marking such as 472, 1003, or 4R7.');
      let ohms = NaN;
      let rule = '';
      if (/^\d*R\d+$/.test(raw)) {
        ohms = Number(raw.replace('R', '.'));
        rule = 'Decimal-point "R" notation';
      } else if (/^\d{3}$/.test(raw)) {
        ohms = Number(raw.slice(0, 2)) * Math.pow(10, Number(raw[2]));
        rule = '3-digit standard (±5%)';
      } else if (/^\d{4}$/.test(raw)) {
        ohms = Number(raw.slice(0, 3)) * Math.pow(10, Number(raw[3]));
        rule = '4-digit precision (±1%)';
      } else {
        return errResult(`Unsupported SMD code "${raw}". Use 3-digit (472), 4-digit (1002), or R notation (4R7).`);
      }

      const formatted = fmtOhms(ohms);
      return {
        outputs: [
          { labelEn: 'Decoded Value', value: formatted, primary: true },
          { labelEn: 'Raw Ohms', value: `${ohms}`, unit: 'Ω' },
          { labelEn: 'Marking Format', value: rule },
        ],
        formulaSummary: 'ABC → AB × 10^C Ω · ABCD → ABC × 10^D Ω · xRy → x.y Ω',
        steps: [{ title: 'Decode Marking', formula: rule, substitution: raw, result: formatted }],
        interpretation: `SMD marking "${raw}" equals ${formatted}.`,
        assumptions: ['Standard IEC 60062 numeric/R markings.'],
        limitations: ['EIA-96 2-digit+letter codes (e.g. 01C) are not parsed by this simplified field.'],
        warnings: [],
        standardRefs: [{ code: 'IEC 60062' }],
        requiresProVerification: false,
        status: 'ok',
      };
    },
  },
  {
    id: 'series_parallel_rlc_resonance',
    category: 'electronics',
    titleEn: 'Series/Parallel R-L-C, Time Constant & Resonance',
    titleBn: 'RLC, RC/RL টাইম কনস্ট্যান্ট ও রেজোন্যান্স',
    subtitleEn: 'Reactance (XL/XC), impedance (Z), resonant frequency (f0), Q-factor, RC & RL τ',
    keywords: ['rlc', 'lc resonance', 'rc time constant', 'rl time constant', 'reactance', 'impedance', 'inductor', 'capacitor', 'series', 'parallel'],
    phaseSupport: 'general',
    standardRefs: [{ code: 'IEC 60050' }],
    fields: [
      { key: 'rOhm', labelEn: 'Resistance (R)', type: 'number', unit: 'Ω', defaultValue: 100, min: 0.001, step: 'any' },
      { key: 'lMh', labelEn: 'Inductance (L)', type: 'number', unit: 'mH', defaultValue: 10, min: 0.0001, step: 'any' },
      { key: 'cUf', labelEn: 'Capacitance (C)', type: 'number', unit: 'µF', defaultValue: 1, min: 0.00001, step: 'any' },
      { key: 'freqHz', labelEn: 'Operating Frequency (f)', type: 'number', unit: 'Hz', defaultValue: 1000, min: 0.1, step: 'any' },
    ],
    compute: (inputs) => {
      const R = nVal(inputs, 'rOhm', 100);
      const L = nVal(inputs, 'lMh', 10) / 1000;
      const C = nVal(inputs, 'cUf', 1) / 1e6;
      const f = nVal(inputs, 'freqHz', 1000);
      if (R <= 0 || L <= 0 || C <= 0 || f <= 0) return errResult('R, L, C, and f must all be > 0.');

      const omega = 2 * Math.PI * f;
      const xl = omega * L;
      const xc = 1 / (omega * C);
      const zSeries = Math.hypot(R, xl - xc);
      const phaseDeg = (Math.atan2(xl - xc, R) * 180) / Math.PI;
      const f0 = 1 / (2 * Math.PI * Math.sqrt(L * C));
      const qFactor = (1 / R) * Math.sqrt(L / C);
      const tauRcMs = R * C * 1000;
      const tauRlMs = (L / R) * 1000;

      return {
        outputs: [
          { labelEn: 'Series Impedance (Z)', value: fmtOhms(zSeries), primary: true },
          { labelEn: 'Resonant Frequency (f0)', value: f0 >= 1000 ? `${fNum(f0 / 1000, 3)} kHz` : `${fNum(f0, 2)} Hz`, primary: true },
          { labelEn: 'Inductive Reactance (XL)', value: fmtOhms(xl) },
          { labelEn: 'Capacitive Reactance (XC)', value: fmtOhms(xc) },
          { labelEn: 'Phase Angle (θ)', value: fNum(phaseDeg, 2), unit: '°' },
          { labelEn: 'Quality Factor (Q)', value: fNum(qFactor, 2) },
          { labelEn: 'RC Time Constant (τ = RC)', value: fNum(tauRcMs, 3), unit: 'ms' },
          { labelEn: 'RL Time Constant (τ = L/R)', value: fNum(tauRlMs, 3), unit: 'ms' },
        ],
        formulaSummary: 'XL = 2πfL · XC = 1/(2πfC) · Z = √(R² + (XL−XC)²) · f0 = 1/(2π√LC)',
        steps: [
          { title: 'Reactances', formula: 'XL=2πfL, XC=1/2πfC', substitution: `f=${f} Hz, L=${L} H, C=${C} F`, result: `XL=${fNum(xl, 2)} Ω, XC=${fNum(xc, 2)} Ω` },
          { title: 'Resonance & Q', formula: 'f0 = 1/(2π√LC)', substitution: `Q = (1/R)√(L/C)`, result: `f0=${fNum(f0, 1)} Hz, Q=${fNum(qFactor, 2)}` },
        ],
        interpretation: `Circuit is ${xl > xc ? 'inductive (+θ)' : xl < xc ? 'capacitive (−θ)' : 'at resonance'} at ${f} Hz. Full RC charge (5τ) takes ${fNum(5 * tauRcMs, 2)} ms.`,
        assumptions: ['Ideal lumped linear R, L, C components.'],
        limitations: ['Real inductors/capacitors have ESR and parasitic capacitance.'],
        warnings: [],
        standardRefs: [{ code: 'IEC 60050' }],
        requiresProVerification: false,
        status: 'ok',
      };
    },
  },
  {
    id: 'divider_led_zener_rectifier',
    category: 'electronics',
    titleEn: 'Voltage Divider, LED Resistor & Rectifier',
    titleBn: 'ভোল্টেজ ডিভাইডার, LED রেজিস্টর ও রেকটিফায়ার',
    subtitleEn: 'Resistor divider, Wheatstone balance, LED series R (nearest E24), Zener & bridge ripple',
    keywords: ['voltage divider', 'current divider', 'wheatstone', 'led resistor', 'diode', 'zener', 'rectifier', 'filter'],
    phaseSupport: 'dc',
    standardRefs: [{ code: 'Electronics Fundamentals' }],
    fields: [
      { key: 'vin', labelEn: 'Supply Voltage (Vin)', type: 'number', unit: 'V', defaultValue: 12, min: 0.5, step: 'any' },
      { key: 'r1Ohm', labelEn: 'Divider R1 (top)', type: 'number', unit: 'Ω', defaultValue: 10000, min: 1, step: 'any' },
      { key: 'r2Ohm', labelEn: 'Divider R2 (bottom)', type: 'number', unit: 'Ω', defaultValue: 4700, min: 1, step: 'any' },
      { key: 'ledVf', labelEn: 'LED Forward Voltage (Vf)', type: 'number', unit: 'V', defaultValue: 2.1, min: 0.2, step: 0.1 },
      { key: 'ledMa', labelEn: 'LED Target Current', type: 'number', unit: 'mA', defaultValue: 20, min: 1, max: 1000, step: 1 },
      { key: 'filterCapUf', labelEn: 'Rectifier Filter Cap (C)', type: 'number', unit: 'µF', defaultValue: 1000, min: 1, step: 'any' },
      { key: 'loadCurrentA', labelEn: 'Rectifier Load Current', type: 'number', unit: 'A', defaultValue: 0.5, min: 0.001, step: 'any' },
    ],
    compute: (inputs) => {
      const vin = nVal(inputs, 'vin', 12);
      const r1 = nVal(inputs, 'r1Ohm', 10000);
      const r2 = nVal(inputs, 'r2Ohm', 4700);
      const vf = nVal(inputs, 'ledVf', 2.1);
      const iLed = nVal(inputs, 'ledMa', 20) / 1000;
      const cap = nVal(inputs, 'filterCapUf', 1000) / 1e6;
      const iLoad = nVal(inputs, 'loadCurrentA', 0.5);

      if (vin <= 0 || r1 <= 0 || r2 <= 0 || iLed <= 0) return errResult('Check all values are positive.');
      const vOut = (vin * r2) / (r1 + r2);
      const ledR = vin > vf ? (vin - vf) / iLed : 0;
      const ledE24 = ledR > 0 ? nearestE24(ledR) : 0;
      const ledPw = vin > vf ? (vin - vf) * iLed : 0;
      // Full-wave bridge 50 Hz -> 100 Hz ripple
      const vRipplePp = iLoad / (100 * cap);

      return {
        outputs: [
          { labelEn: 'Divider Vout (unloaded)', value: fNum(vOut, 3), unit: 'V', primary: true },
          { labelEn: 'LED Resistor (exact)', value: fmtOhms(ledR), primary: true, status: vin > vf ? 'ok' : 'danger' },
          { labelEn: 'Nearest E24 Resistor', value: fmtOhms(ledE24) },
          { labelEn: 'LED Resistor Power', value: fNum(ledPw * 1000, 1), unit: 'mW' },
          { labelEn: '50 Hz Bridge Ripple (Vpp)', value: fNum(vRipplePp, 2), unit: 'V' },
          { labelEn: 'Divider Current', value: fNum((vin / (r1 + r2)) * 1000, 3), unit: 'mA' },
        ],
        formulaSummary: 'Vout = Vin·R2/(R1+R2) · R_LED = (Vin−Vf)/If · Vr(pp) ≈ Iload / (2·f·C)',
        steps: [
          { title: 'LED Series Resistor', formula: 'R = (Vin − Vf) / If', substitution: `(${vin} − ${vf}) / ${iLed}`, result: `${fmtOhms(ledR)} → E24 ${fmtOhms(ledE24)}` },
        ],
        interpretation: `Use ≥ ${fmtOhms(ledE24)} resistor rated ≥ ${fNum(ledPw * 2, 2)} W for the LED.`,
        assumptions: ['Full-wave bridge ripple calculated for 50 Hz AC mains (100 Hz ripple).'],
        limitations: ['Loaded voltage divider drops below Vout if load impedance is not ≫ R2.'],
        warnings: vin <= vf ? ['Vin must be greater than LED Vf to turn on the LED!'] : [],
        standardRefs: [{ code: 'IEC 60062' }],
        requiresProVerification: false,
        status: vin <= vf ? 'danger' : 'ok',
      };
    },
  },

  // ─── Category J: Semiconductor & Transistor ───
  {
    id: 'bjt_base_bias',
    category: 'semiconductor',
    titleEn: 'BJT (NPN/PNP) Base Resistor & Biasing',
    titleBn: 'BJT ট্রানজিস্টর বেস রেজিস্টর ও বায়াসিং',
    subtitleEn: 'Calculate forced-beta base resistor, IB, IC power dissipation & nearest E24 value',
    keywords: ['bjt', 'npn', 'pnp', 'transistor', 'base resistor', 'biasing', 'gain', 'hfe', 'vce', 'vbe'],
    phaseSupport: 'dc',
    standardRefs: [{ code: 'Datasheet-Based Design' }],
    fields: [
      { key: 'vCtrl', labelEn: 'Control / GPIO Voltage', type: 'number', unit: 'V', defaultValue: 5, min: 1, step: 'any' },
      { key: 'vbe', labelEn: 'Base-Emitter Drop (VBE)', type: 'number', unit: 'V', defaultValue: 0.7, min: 0.3, max: 1.5, step: 0.05 },
      { key: 'icMa', labelEn: 'Collector Load Current (IC)', type: 'number', unit: 'mA', defaultValue: 200, min: 0.1, step: 'any' },
      { key: 'hfeMin', labelEn: 'Datasheet Min Gain (hFE)', type: 'number', defaultValue: 100, min: 5, max: 1000, step: 5 },
      { key: 'satFactor', labelEn: 'Saturation Overdrive (typical 2–10)', type: 'number', defaultValue: 5, min: 1, max: 20, step: 1 },
      { key: 'vceSat', labelEn: 'VCE(sat) from Datasheet', type: 'number', unit: 'V', defaultValue: 0.2, min: 0.05, max: 3, step: 0.05 },
    ],
    compute: (inputs) => {
      const vc = nVal(inputs, 'vCtrl', 5);
      const vbe = nVal(inputs, 'vbe', 0.7);
      const ic = nVal(inputs, 'icMa', 200) / 1000;
      const hfe = nVal(inputs, 'hfeMin', 100);
      const sf = Math.max(1, nVal(inputs, 'satFactor', 5));
      const vce = nVal(inputs, 'vceSat', 0.2);

      if (vc <= vbe || ic <= 0 || hfe <= 0) return errResult('Control voltage must exceed VBE; IC and hFE must be > 0.');
      const ib = (ic / hfe) * sf;
      const rb = (vc - vbe) / ib;
      const rbE24 = nearestE24(rb);
      const pdW = ic * vce + ib * vbe;

      return {
        outputs: [
          { labelEn: 'Base Resistor (exact)', value: fmtOhms(rb), primary: true },
          { labelEn: 'Recommended E24 Value', value: fmtOhms(rbE24), primary: true },
          { labelEn: 'Required Base Current (IB)', value: fNum(ib * 1000, 2), unit: 'mA' },
          { labelEn: 'Forced Beta (IC / IB)', value: fNum(ic / ib, 1) },
          { labelEn: 'Transistor Power (Pd)', value: fNum(pdW * 1000, 1), unit: 'mW' },
        ],
        formulaSummary: 'IB = (IC / hFE_min) × overdrive · RB = (Vctrl − VBE) / IB · Pd = IC·VCE(sat) + IB·VBE',
        steps: [
          { title: 'Base Current & Resistor', formula: 'RB = (Vctrl − VBE) / IB', substitution: `(${vc} − ${vbe}) / ${fNum(ib * 1000, 2)} mA`, result: `${fmtOhms(rb)} → E24 ${fmtOhms(rbE24)}` },
        ],
        interpretation: `Use ${fmtOhms(rbE24)} base resistor for reliable saturation switching (Pd ≈ ${fNum(pdW * 1000, 1)} mW).`,
        assumptions: ['Saturated low-side NPN (or high-side PNP) switch mode.'],
        limitations: ['Check microcontroller GPIO max output current limit against IB.'],
        warnings: ib * 1000 > 20 ? ['IB > 20 mA may overload standard MCU pins! Consider a Darlington or logic MOSFET.'] : [],
        standardRefs: [{ code: 'Device Datasheet' }],
        requiresProVerification: false,
        status: ib * 1000 > 20 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'mosfet_igbt_loss_heatsink',
    category: 'semiconductor',
    titleEn: 'MOSFET / IGBT Loss & Heat Sink Sizing',
    titleBn: 'MOSFET/IGBT লস ও হিটসিংক সাইজিং',
    subtitleEn: 'Conduction loss, switching loss, gate drive power & max thermal resistance (RθSA)',
    keywords: ['mosfet', 'igbt', 'gate charge', 'rds on', 'conduction loss', 'switching loss', 'heatsink', 'thermal resistance', 'tj', 'scr', 'triac'],
    phaseSupport: 'dc',
    standardRefs: [{ code: 'Datasheet-Based Thermal Design' }],
    requiresProVerification: true,
    fields: [
      { key: 'idA', labelEn: 'RMS / Load Current (ID / IC)', type: 'number', unit: 'A', defaultValue: 18, min: 0.1, step: 'any' },
      { key: 'vdsV', labelEn: 'Switching Bus Voltage (VDS / VCE)', type: 'number', unit: 'V', defaultValue: 48, min: 1, step: 'any' },
      { key: 'rdsMohm', labelEn: 'RDS(on) @ Operating Temp', type: 'number', unit: 'mΩ', defaultValue: 12, min: 0.1, step: 'any' },
      { key: 'dutyPct', labelEn: 'Duty Cycle', type: 'number', unit: '%', defaultValue: 50, min: 1, max: 100, step: 1 },
      { key: 'fswKhz', labelEn: 'Switching Frequency (fsw)', type: 'number', unit: 'kHz', defaultValue: 25, min: 0.05, step: 'any' },
      { key: 'trPlusTfNs', labelEn: 'Rise + Fall Time (tr + tf)', type: 'number', unit: 'ns', defaultValue: 80, min: 1, step: 5 },
      { key: 'qgNc', labelEn: 'Total Gate Charge (Qg)', type: 'number', unit: 'nC', defaultValue: 65, min: 0, step: 1 },
      { key: 'vgsV', labelEn: 'Gate Drive Voltage (VGS)', type: 'number', unit: 'V', defaultValue: 12, min: 3, max: 20, step: 1 },
      { key: 'taC', labelEn: 'Ambient Temp (Ta)', type: 'number', unit: '°C', defaultValue: 40, min: -20, max: 85, step: 1 },
      { key: 'tjMaxC', labelEn: 'Target Max Junction Temp (Tj)', type: 'number', unit: '°C', defaultValue: 125, min: 60, max: 175, step: 5 },
      { key: 'rjc', labelEn: 'Thermal RθJC (Datasheet)', type: 'number', unit: '°C/W', defaultValue: 0.8, min: 0.05, step: 0.05 },
      { key: 'rcs', labelEn: 'Pad/Paste RθCS', type: 'number', unit: '°C/W', defaultValue: 0.5, min: 0, step: 0.05 },
    ],
    compute: (inputs) => {
      const id = nVal(inputs, 'idA', 18);
      const vds = nVal(inputs, 'vdsV', 48);
      const rds = nVal(inputs, 'rdsMohm', 12) / 1000;
      const d = Math.max(0.01, Math.min(1, nVal(inputs, 'dutyPct', 50) / 100));
      const fsw = nVal(inputs, 'fswKhz', 25) * 1000;
      const tSw = nVal(inputs, 'trPlusTfNs', 80) / 1e9;
      const qg = nVal(inputs, 'qgNc', 65) / 1e9;
      const vgs = nVal(inputs, 'vgsV', 12);
      const ta = nVal(inputs, 'taC', 40);
      const tjMax = nVal(inputs, 'tjMaxC', 125);
      const rjc = nVal(inputs, 'rjc', 0.8);
      const rcs = nVal(inputs, 'rcs', 0.5);

      if (id <= 0 || vds <= 0 || tjMax <= ta) return errResult('Ensure ID, VDS > 0 and Tj_max > Ta.');
      const pCond = id * id * rds * d;
      const pSw = 0.5 * vds * id * tSw * fsw;
      const pGate = qg * vgs * fsw;
      const pTotal = pCond + pSw;
      const maxTotalRth = (tjMax - ta) / Math.max(0.001, pTotal);
      const reqRsa = maxTotalRth - rjc - rcs;
      const noHeatsinkOk = maxTotalRth >= 62; // typical TO-220 RθJA

      return {
        outputs: [
          { labelEn: 'Total Device Loss (Pd)', value: fNum(pTotal, 2), unit: 'W', primary: true },
          { labelEn: 'Max Heat Sink RθSA', value: reqRsa > 0 ? fNum(reqRsa, 2) : 'INSUFFICIENT', unit: reqRsa > 0 ? '°C/W' : '', primary: true, status: reqRsa <= 0 ? 'danger' : reqRsa < 2 ? 'warning' : 'ok' },
          { labelEn: 'Conduction Loss (I²RD)', value: fNum(pCond, 2), unit: 'W' },
          { labelEn: 'Switching Loss', value: fNum(pSw, 2), unit: 'W' },
          { labelEn: 'Gate Drive Power', value: fNum(pGate * 1000, 1), unit: 'mW' },
          { labelEn: 'Max Total RθJA Allowed', value: fNum(maxTotalRth, 2), unit: '°C/W' },
          { labelEn: 'Heat Sink Needed?', value: noHeatsinkOk ? 'Probably No (Free Air)' : 'Yes — Required' },
        ],
        formulaSummary: 'Pcond = I²·RDS·D · Psw = 0.5·V·I·(tr+tf)·fsw · Pgate = Qg·Vgs·fsw · RθSA ≤ (Tj−Ta)/Pd − RθJC − RθCS',
        steps: [
          { title: 'Power Losses', formula: 'Pd = Pcond + Psw', substitution: `${fNum(pCond, 2)} W + ${fNum(pSw, 2)} W`, result: `${fNum(pTotal, 2)} W` },
          { title: 'Heat Sink Thermal Resistance', formula: 'RθSA = (Tj−Ta)/Pd − RθJC − RθCS', substitution: `(${tjMax}−${ta})/${fNum(pTotal, 2)} − ${rjc} − ${rcs}`, result: `${fNum(reqRsa, 2)} °C/W` },
        ],
        interpretation: reqRsa > 0
          ? `Select a heat sink with RθSA ≤ ${fNum(reqRsa, 2)} °C/W (lower is cooler).`
          : 'Device cannot dissipate this loss even with an ideal heat sink — parallel devices or lower RDS(on)/fsw.',
        assumptions: ['Linear switching transition overlap approximation; datasheet-derived RDS(on) at hot Tj.'],
        limitations: ['Reverse recovery & Coss losses excluded — validate with oscilloscope thermal imaging.'],
        warnings: reqRsa <= 0 ? ['Thermal limit exceeded! RθSA ≤ 0 °C/W is physically impossible.'] : [],
        standardRefs: [{ code: 'Device Datasheet' }],
        requiresProVerification: true,
        status: reqRsa <= 0 ? 'danger' : 'ok',
      };
    },
  },
];
