import {
  CONDUCTOR_PROPS,
  STANDARD_TRANSFORMER_KVA,
  errResult,
  fNum,
  nVal,
  nextStandardRating,
  sVal,
} from './standards';
import type { CalcDefinition } from './types';

export const BUSBAR_TRANSFORMER_CALCULATORS: CalcDefinition[] = [
  // ─── Category C: Busbar Engineering ───
  {
    id: 'busbar_sizing_thermal',
    category: 'busbar',
    titleEn: 'Busbar Sizing, Weight, Expansion & VD (MDB/SDB/PCC)',
    titleBn: 'বাসবার সাইজিং, ওজন ও ভোল্টেজ ড্রপ',
    subtitleEn: 'Cu/Al busbar current rating, temp rise, power loss, weight, surface area & thermal expansion',
    keywords: ['busbar', 'copper busbar', 'aluminium busbar', 'mdb', 'sdb', 'pcc', 'temperature rise', 'expansion', 'weight'],
    phaseSupport: '3ph',
    standardRefs: [{ code: 'IEC 61439-1', edition: 'Ed. 3.0' }, { code: 'DIN 43671' }],
    requiresProVerification: true,
    fields: [
      {
        key: 'material',
        labelEn: 'Busbar Material',
        type: 'select',
        defaultValue: 'copper',
        options: [
          { value: 'copper', labelEn: 'Electrolytic Copper (Cu)' },
          { value: 'aluminium', labelEn: 'Aluminium (Al)' },
        ],
      },
      { key: 'widthMm', labelEn: 'Bar Width (W)', type: 'number', unit: 'mm', defaultValue: 60, min: 10, max: 300, step: 5 },
      { key: 'thickMm', labelEn: 'Bar Thickness (T)', type: 'number', unit: 'mm', defaultValue: 10, min: 2, max: 30, step: 1 },
      { key: 'barsPerPhase', labelEn: 'Bars per Phase', type: 'number', defaultValue: 1, min: 1, max: 6, step: 1 },
      { key: 'loadA', labelEn: 'Design Load Current', type: 'number', unit: 'A', defaultValue: 800, min: 1, step: 'any' },
      { key: 'lengthM', labelEn: 'Busbar Length', type: 'number', unit: 'm', defaultValue: 3, min: 0.2, step: 'any' },
      { key: 'ambientC', labelEn: 'Panel Ambient Temp', type: 'number', unit: '°C', defaultValue: 40, min: 0, max: 65, step: 1 },
      { key: 'tempRiseC', labelEn: 'Target Temp Rise (ΔT)', type: 'number', unit: '°C', defaultValue: 35, min: 15, max: 65, step: 5 },
    ],
    compute: (inputs) => {
      const mat = sVal(inputs, 'material', 'copper') as 'copper' | 'aluminium';
      const W = nVal(inputs, 'widthMm', 60);
      const T = nVal(inputs, 'thickMm', 10);
      const n = Math.max(1, Math.round(nVal(inputs, 'barsPerPhase', 1)));
      const I = nVal(inputs, 'loadA', 0);
      const L = nVal(inputs, 'lengthM', 1);
      const amb = nVal(inputs, 'ambientC', 40);
      const dT = nVal(inputs, 'tempRiseC', 35);

      if (W <= 0 || T <= 0 || I <= 0 || L <= 0) return errResult('Dimensions, current, and length must be > 0.');

      const areaOne = W * T;
      const totalArea = areaOne * n;
      // Indicative rule-of-thumb current density (DIN 43671 range adjusted slightly for bars & ΔT)
      const baseDensity = mat === 'copper' ? 1.55 : 1.05; // A/mm² @ ΔT=35K approx
      const tempFactor = Math.sqrt(dT / 35);
      const multiBarFactor = n === 1 ? 1 : n === 2 ? 1.72 : n === 3 ? 2.35 : 2.35 + (n - 3) * 0.55;
      const ratingA = areaOne * baseDensity * tempFactor * multiBarFactor;
      const opTemp = amb + dT;
      const props = CONDUCTOR_PROPS[mat];
      const rhoT = props.rho20 * (1 + props.alpha * (opTemp - 20));
      const rOhms = (rhoT * L) / totalArea;
      const vd3Ph = Math.sqrt(3) * I * rOhms;
      const lossW = 3 * I * I * rOhms;
      const weightKg = (totalArea / 1e6) * L * props.densityKgM3 * 3; // 3 phases
      const surfAreaM2 = ((2 * (W + T)) / 1000) * L * n; // per phase
      const expansionMm = L * 1000 * props.expansionPerC * dT;
      const pass = ratingA >= I;

      return {
        outputs: [
          { labelEn: 'Est. Current Capacity', value: fNum(ratingA, 0), unit: 'A', primary: true, status: pass ? 'ok' : 'danger' },
          { labelEn: 'Actual Density', value: fNum(I / totalArea, 2), unit: 'A/mm²', primary: true },
          { labelEn: '3Φ Voltage Drop (R only)', value: fNum(vd3Ph, 3), unit: 'V' },
          { labelEn: '3Φ Power Loss (I²R)', value: fNum(lossW, 1), unit: 'W' },
          { labelEn: 'Weight (3 Phases)', value: fNum(weightKg, 2), unit: 'kg' },
          { labelEn: 'Surface Area / Phase', value: fNum(surfAreaM2, 3), unit: 'm²' },
          { labelEn: 'Thermal Expansion (ΔL)', value: fNum(expansionMm, 2), unit: 'mm' },
          { labelEn: 'Total Area / Phase', value: `${totalArea}`, unit: 'mm²' },
        ],
        formulaSummary: 'R = ρT·L/A · ΔP = 3·I²·R · ΔL = α·L·ΔT · W_kg = A·L·ρ_m·3',
        steps: [
          {
            title: 'Cross-Section & Ampacity',
            formula: 'Iz ≈ (W×T) × J_ref × √(ΔT/35) × k_multi',
            substitution: `${areaOne} mm² × ${baseDensity} × ${fNum(tempFactor, 2)} × ${fNum(multiBarFactor, 2)}`,
            result: `${fNum(ratingA, 0)} A (${pass ? 'OK' : 'UNDERSIZED'})`,
          },
          {
            title: 'Thermal Expansion',
            formula: 'ΔL = L × α × ΔT',
            substitution: `${L * 1000} mm × ${props.expansionPerC} × ${dT} K`,
            result: `${fNum(expansionMm, 2)} mm`,
          },
        ],
        interpretation: `${n}× ${W}×${T} mm ${mat} bar/phase gives ~${fNum(ratingA, 0)} A indicative rating (${pass ? 'suitable for' : 'below'} ${I} A load).`,
        assumptions: ['Unpainted vertical-mounted bars in ventilated enclosure (DIN 43671 indicative basis).'],
        limitations: ['Final MDB/PCC busbar assembly requires IEC 61439 type-test / temperature-rise verification.'],
        warnings: pass ? [] : ['Busbar appears undersized for target temperature rise. Increase size or bars/phase.'],
        standardRefs: [{ code: 'IEC 61439-1' }, { code: 'DIN 43671' }],
        requiresProVerification: true,
        status: pass ? 'ok' : 'danger',
      };
    },
  },
  {
    id: 'busbar_short_circuit_force',
    category: 'busbar',
    titleEn: 'Busbar Short-Circuit Force & Support Spacing',
    titleBn: 'বাসবার শর্ট-সার্কিট ফোর্স ও সাপোর্ট স্পেসিং',
    subtitleEn: 'Peak electrodynamic force (N/m), bending stress & max insulator spacing',
    keywords: ['busbar short circuit', 'spacing', 'insulator', 'force', 'electrodynamic', 'withstand'],
    phaseSupport: '3ph',
    standardRefs: [{ code: 'IEC 60865-1' }, { code: 'IEC 61439-1' }],
    requiresProVerification: true,
    fields: [
      { key: 'iscSymKa', labelEn: 'RMS Sym. Short-Circuit (I"k)', type: 'number', unit: 'kA', defaultValue: 36, min: 1, step: 'any' },
      { key: 'peakFactor', labelEn: 'Peak Factor (κ or n)', type: 'number', defaultValue: 2.1, min: 1.4, max: 2.7, step: 0.05 },
      { key: 'phaseSpacingMm', labelEn: 'Center-to-Center Spacing (d)', type: 'number', unit: 'mm', defaultValue: 150, min: 20, step: 5 },
      { key: 'supportSpanMm', labelEn: 'Insulator Support Span (L)', type: 'number', unit: 'mm', defaultValue: 500, min: 100, step: 25 },
      { key: 'barHeightMm', labelEn: 'Bar Height (bending axis)', type: 'number', unit: 'mm', defaultValue: 60, min: 10, step: 5 },
      { key: 'barThickMm', labelEn: 'Bar Thickness', type: 'number', unit: 'mm', defaultValue: 10, min: 2, step: 1 },
    ],
    compute: (inputs) => {
      const ik = nVal(inputs, 'iscSymKa', 0);
      const kappa = nVal(inputs, 'peakFactor', 2.1);
      const d = nVal(inputs, 'phaseSpacingMm', 150) / 1000;
      const span = nVal(inputs, 'supportSpanMm', 500) / 1000;
      const h = nVal(inputs, 'barHeightMm', 60);
      const t = nVal(inputs, 'barThickMm', 10);
      if (ik <= 0 || d <= 0 || span <= 0 || h <= 0 || t <= 0) return errResult('All inputs must be positive.');

      const ip = ik * kappa; // kA peak
      // 3-phase main conductor force (IEC 60865-1): F_m3 = (μ0 / 2π) * (√3 / 2) * ip^2 / d
      const forcePerM = 0.2 * (Math.sqrt(3) / 2) * (ip * ip) / d; // N/m (ip in kA, 2e-7 * (1e3)^2 = 0.2)
      const totalForceN = forcePerM * span;
      // Section modulus (weak axis flat-face bending): Z = h * t^2 / 6 (mm³)
      const Zmm3 = (h * t * t) / 6;
      const momentNmm = (forcePerM * span * span) / 10 * 1000; // continuous span M ≈ wL²/10
      const stressMPa = momentNmm / Zmm3;
      const status = stressMPa < 180 ? 'ok' : stressMPa < 250 ? 'warning' : 'danger';

      return {
        outputs: [
          { labelEn: 'Peak Fault Current (ip)', value: fNum(ip, 1), unit: 'kA', primary: true },
          { labelEn: 'Electrodynamic Force', value: fNum(forcePerM, 0), unit: 'N/m', primary: true },
          { labelEn: 'Force per Insulator Span', value: fNum(totalForceN, 0), unit: 'N' },
          { labelEn: 'Est. Bending Stress', value: fNum(stressMPa, 1), unit: 'MPa', status },
          { labelEn: 'Section Modulus (Z)', value: fNum(Zmm3, 0), unit: 'mm³' },
        ],
        formulaSummary: 'Fm3 = (μ0/2π)·(√3/2)·ip²/d · σ = M/Z (M ≈ w·L²/10)',
        steps: [
          {
            title: 'Peak Current & Force per Meter',
            formula: 'Fm3 = 0.1732 × ip² / d',
            substitution: `0.1732 × ${fNum(ip, 1)}² / ${fNum(d, 3)} m`,
            result: `${fNum(forcePerM, 0)} N/m`,
          },
          {
            title: 'Bending Stress',
            formula: 'σ = (w·L²/10) / (h·t²/6)',
            substitution: `${fNum(momentNmm, 0)} N·mm / ${fNum(Zmm3, 0)} mm³`,
            result: `${fNum(stressMPa, 1)} MPa`,
          },
        ],
        interpretation: `Each insulator support sees ~${fNum(totalForceN / 1000, 2)} kN peak force during a ${ik} kA fault.`,
        assumptions: ['Single rigid bar per phase; continuous multi-span beam approximation.'],
        limitations: ['Check insulator cantilever strength rating & resonance per IEC 60865-1.'],
        warnings: status === 'danger' ? ['High bending stress — shorten support span or add spacers/stronger bars.'] : [],
        standardRefs: [{ code: 'IEC 60865-1' }],
        requiresProVerification: true,
        status,
      };
    },
  },

  // ─── Category D: Transformer & Substation ───
  {
    id: 'transformer_sizing_efficiency',
    category: 'transformer',
    titleEn: 'Transformer Sizing, FLC, Losses & Efficiency',
    titleBn: 'ট্রান্সফরমার সাইজিং, FLC, লস ও দক্ষতা',
    subtitleEn: 'kVA sizing, HV/LV full-load current, no-load/copper losses, % efficiency & voltage regulation',
    keywords: [
      'transformer', 'kva sizing', 'full load current', 'no load', 'efficiency', 'loss',
      'voltage regulation', 'impedance', 'oil', 'tap', 'cooling',
    ],
    phaseSupport: '3ph',
    standardRefs: [{ code: 'IEC 60076-1', edition: 'Ed. 3.0' }, { code: 'BNBC 2020' }],
    requiresProVerification: true,
    fields: [
      { key: 'loadKw', labelEn: 'Connected / Max Demand Load', type: 'number', unit: 'kW', defaultValue: 220, min: 1, step: 'any' },
      { key: 'pf', labelEn: 'Load Power Factor', type: 'number', defaultValue: 0.85, min: 0.1, max: 1, step: 0.01 },
      { key: 'growthPct', labelEn: 'Future Spare / Growth Margin', type: 'number', unit: '%', defaultValue: 20, min: 0, max: 100, step: 5 },
      { key: 'hvKv', labelEn: 'Primary (HV) Voltage', type: 'number', unit: 'kV', defaultValue: 11, min: 0.4, step: 'any' },
      { key: 'lvV', labelEn: 'Secondary (LV) Voltage', type: 'number', unit: 'V', defaultValue: 415, min: 100, step: 'any' },
      { key: 'zPct', labelEn: 'Impedance (%Z)', type: 'number', unit: '%', defaultValue: 4.5, min: 1, max: 15, step: 0.1 },
      { key: 'coreLossW', labelEn: 'No-Load / Core Loss (P0)', type: 'number', unit: 'W', defaultValue: 650, min: 0, step: 'any' },
      { key: 'cuLossW', labelEn: 'Full-Load Copper Loss (Pk)', type: 'number', unit: 'W', defaultValue: 3900, min: 0, step: 'any' },
    ],
    compute: (inputs) => {
      const kw = nVal(inputs, 'loadKw', 0);
      const pf = nVal(inputs, 'pf', 0.85);
      const growth = Math.max(0, nVal(inputs, 'growthPct', 20)) / 100;
      const hvKv = nVal(inputs, 'hvKv', 11);
      const lvV = nVal(inputs, 'lvV', 415);
      const zPct = nVal(inputs, 'zPct', 4.5);
      const p0 = Math.max(0, nVal(inputs, 'coreLossW', 0));
      const pk = Math.max(0, nVal(inputs, 'cuLossW', 0));

      if (kw <= 0 || pf <= 0 || pf > 1 || hvKv <= 0 || lvV <= 0 || zPct <= 0) {
        return errResult('Enter valid positive load, voltages, impedance, and PF (0.1–1).');
      }

      const reqKva = (kw / pf) * (1 + growth);
      const stdKva = nextStandardRating(reqKva, STANDARD_TRANSFORMER_KVA);
      const loadingFrac = (kw / pf) / stdKva;
      const hvFlc = (stdKva * 1000) / (Math.sqrt(3) * hvKv * 1000);
      const lvFlc = (stdKva * 1000) / (Math.sqrt(3) * lvV);
      const iscLvKa = (lvFlc / (zPct / 100)) / 1000;
      const totalLossKw = (p0 + pk * loadingFrac * loadingFrac) / 1000;
      const effPct = (kw / (kw + totalLossKw)) * 100;
      const maxEffLoad = pk > 0 ? Math.sqrt(p0 / pk) * 100 : 0;
      const rPct = (pk / (stdKva * 1000)) * 100;
      const xPct = Math.sqrt(Math.max(0, zPct * zPct - rPct * rPct));
      const sinPhi = Math.sqrt(Math.max(0, 1 - pf * pf));
      const vrPct = loadingFrac * (rPct * pf + xPct * sinPhi);
      const oilEstL = stdKva * 0.95; // rough indicative ONAN range ~0.8–1.2 L/kVA

      return {
        outputs: [
          { labelEn: 'Recommended Rating', value: `${stdKva}`, unit: 'kVA', primary: true },
          { labelEn: 'Loading Factor', value: fNum(loadingFrac * 100, 1), unit: '%', primary: true, status: loadingFrac > 0.85 ? 'warning' : 'ok' },
          { labelEn: 'Efficiency at Load', value: fNum(effPct, 2), unit: '%', primary: true },
          { labelEn: 'HV Full-Load Current', value: fNum(hvFlc, 2), unit: 'A' },
          { labelEn: 'LV Full-Load Current', value: fNum(lvFlc, 1), unit: 'A' },
          { labelEn: 'LV Bolted SC Current', value: fNum(iscLvKa, 2), unit: 'kA' },
          { labelEn: 'Total Losses at Load', value: fNum(totalLossKw, 2), unit: 'kW' },
          { labelEn: 'Voltage Regulation', value: fNum(vrPct, 2), unit: '%' },
          { labelEn: 'Max Efficiency Load %', value: fNum(maxEffLoad, 1), unit: '%' },
          { labelEn: 'Indicative Oil Volume', value: fNum(oilEstL, 0), unit: 'L' },
        ],
        formulaSummary: 'kVA = (P/PF)·(1+m) · I_fl = S/(√3·V) · η = P/(P + P0 + x²Pk) · VR% ≈ x(R%cosφ + X%sinφ)',
        steps: [
          {
            title: 'kVA Selection',
            formula: 'S_req = (kW / PF) × (1 + growth)',
            substitution: `(${kw} / ${pf}) × ${1 + growth}`,
            result: `${fNum(reqKva, 1)} kVA → std ${stdKva} kVA`,
          },
          {
            title: 'Efficiency at Actual Load',
            formula: 'η = P / (P + P0 + x²·Pk)',
            substitution: `x = ${fNum(loadingFrac, 3)}, P0=${p0} W, Pk=${pk} W`,
            result: `${fNum(effPct, 2)}% (Loss = ${fNum(totalLossKw, 2)} kW)`,
          },
        ],
        interpretation: `Select a ${stdKva} kVA ONAN transformer (operating at ${fNum(loadingFrac * 100, 1)}% load, ~${fNum(effPct, 2)}% efficiency). LV switchgear must be rated above ${fNum(iscLvKa, 2)} kA.`,
        assumptions: ['Preliminary sizing using typical IEC 60076 ratings; oil volume ~0.95 L/kVA indicative only.'],
        limitations: ['Source impedance upstream of HV terminal reduces actual LV fault current slightly.'],
        warnings: loadingFrac > 0.85 ? ['Loading >85% leaves limited margin for ambient heat & peaks.'] : [],
        standardRefs: [{ code: 'IEC 60076-1' }, { code: 'BNBC 2020' }],
        requiresProVerification: true,
        status: loadingFrac > 0.9 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'ct_pt_ratio',
    category: 'transformer',
    titleEn: 'CT & PT / VT Ratio and Burden Calculator',
    titleBn: 'CT ও PT রেশিও এবং বার্ডেন',
    subtitleEn: 'Select standard CT/PT ratios, secondary current/voltage & VA burden check',
    keywords: ['ct ratio', 'pt ratio', 'vt ratio', 'current transformer', 'burden', 'metering', 'protection'],
    phaseSupport: '3ph',
    standardRefs: [{ code: 'IEC 61869-2' }, { code: 'IEC 61869-3' }],
    fields: [
      { key: 'primaryLoadA', labelEn: 'Full Load Current', type: 'number', unit: 'A', defaultValue: 440, min: 1, step: 'any' },
      {
        key: 'ctSec',
        labelEn: 'CT Secondary',
        type: 'select',
        defaultValue: '5',
        options: [
          { value: '5', labelEn: '5 A' },
          { value: '1', labelEn: '1 A' },
        ],
      },
      { key: 'leadLengthM', labelEn: 'One-Way CT Lead Length', type: 'number', unit: 'm', defaultValue: 15, min: 0.5, step: 'any' },
      { key: 'leadAreaMm2', labelEn: 'CT Lead Area (Cu)', type: 'number', unit: 'mm²', defaultValue: 4, min: 1, step: 'any' },
      { key: 'meterVa', labelEn: 'Relay / Meter Burden', type: 'number', unit: 'VA', defaultValue: 2.5, min: 0, step: 'any' },
      { key: 'hvSystemKv', labelEn: 'PT Primary Voltage (L-L)', type: 'number', unit: 'kV', defaultValue: 11, min: 0.4, step: 'any' },
    ],
    compute: (inputs) => {
      const iLoad = nVal(inputs, 'primaryLoadA', 0);
      const sec = Number(sVal(inputs, 'ctSec', '5'));
      const len = nVal(inputs, 'leadLengthM', 10);
      const area = nVal(inputs, 'leadAreaMm2', 4);
      const meterVa = Math.max(0, nVal(inputs, 'meterVa', 2.5));
      const hvKv = nVal(inputs, 'hvSystemKv', 11);
      if (iLoad <= 0 || len <= 0 || area <= 0 || hvKv <= 0) return errResult('Inputs must be positive.');

      const stdCtPri = [50, 75, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1200, 1500, 1600, 2000, 2500, 3000, 4000, 5000];
      const recPri = nextStandardRating(iLoad * 1.2, stdCtPri);
      const rLead = (0.017241 * 2 * len) / area; // round trip Cu @ 20°C
      const leadVa = sec * sec * rLead;
      const totalVa = leadVa + meterVa;
      const stdBurden = [2.5, 5, 10, 15, 30];
      const recBurden = nextStandardRating(totalVa * 1.25, stdBurden);
      const ptRatio = (hvKv * 1000) / 110;

      return {
        outputs: [
          { labelEn: 'Recommended CT Ratio', value: `${recPri} / ${sec} A`, primary: true },
          { labelEn: 'Total CT Burden', value: fNum(totalVa, 2), unit: 'VA', primary: true },
          { labelEn: 'Recommended CT VA Class', value: `${recBurden} VA` },
          { labelEn: 'Lead Loss Burden', value: fNum(leadVa, 2), unit: 'VA' },
          { labelEn: 'Indicative PT Ratio (110V sec)', value: `${hvKv} kV / 110 V (${fNum(ptRatio, 1)}:1)` },
          { labelEn: 'Secondary @ Full Load', value: fNum((iLoad / recPri) * sec, 2), unit: 'A' },
        ],
        formulaSummary: 'CT_Burden = I_sec² × (2ρL/A) + VA_relay · PT Ratio = V_pri / 110 V',
        steps: [
          {
            title: 'CT Lead Burden',
            formula: 'VA_lead = I_sec² × R_loop',
            substitution: `${sec}² × ${fNum(rLead, 3)} Ω`,
            result: `${fNum(leadVa, 2)} VA`,
          },
        ],
        interpretation: `Use ${recPri}/${sec} A CT rated ≥ ${recBurden} VA. For long runs, 1 A secondary drastically cuts lead burden (by 25×).`,
        assumptions: ['Lead resistance calculated for round-trip 2×L copper conductor at 20 °C.'],
        limitations: ['Protection CTs (5P10/5P20) also require knee-point voltage check.'],
        warnings: totalVa > 15 ? ['High CT burden! Consider upgrading lead mm² or switching to 1 A secondary.'] : [],
        standardRefs: [{ code: 'IEC 61869-2' }],
        requiresProVerification: false,
        status: totalVa > 15 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'capacitor_bank_pfc',
    category: 'transformer',
    titleEn: 'Capacitor Bank Sizing & Detuned Filter',
    titleBn: 'ক্যাপাসিটর ব্যাংক সাইজিং ও হারমোনিক ফিল্টার',
    subtitleEn: 'Required kVAR for PF improvement, step size, capacitance (µF) & detuned reactor tuning',
    keywords: ['capacitor bank', 'pfc', 'power factor correction', 'kvar', 'harmonic filter', 'detuned'],
    phaseSupport: '3ph',
    standardRefs: [{ code: 'IEC 60831' }, { code: 'IEEE 519' }],
    fields: [
      { key: 'loadKw', labelEn: 'Active Load Power (P)', type: 'number', unit: 'kW', defaultValue: 200, min: 1, step: 'any' },
      { key: 'pf1', labelEn: 'Existing Power Factor', type: 'number', defaultValue: 0.78, min: 0.2, max: 0.99, step: 0.01 },
      { key: 'pf2', labelEn: 'Target Power Factor', type: 'number', defaultValue: 0.96, min: 0.5, max: 0.99, step: 0.01 },
      { key: 'voltageV', labelEn: 'System Voltage (L-L)', type: 'number', unit: 'V', defaultValue: 400, min: 100, step: 'any' },
      { key: 'freqHz', labelEn: 'Frequency', type: 'number', unit: 'Hz', defaultValue: 50, min: 50, max: 60, step: 10 },
      { key: 'detunePct', labelEn: 'Detuning Reactor % (0=none, 7=189Hz, 14=134Hz)', type: 'number', unit: '%', defaultValue: 7, min: 0, max: 14, step: 7 },
    ],
    compute: (inputs) => {
      const kw = nVal(inputs, 'loadKw', 0);
      const pf1 = nVal(inputs, 'pf1', 0.78);
      const pf2 = nVal(inputs, 'pf2', 0.96);
      const V = nVal(inputs, 'voltageV', 400);
      const f = nVal(inputs, 'freqHz', 50);
      const pPct = nVal(inputs, 'detunePct', 7);

      if (kw <= 0 || pf1 <= 0 || pf2 <= 0 || pf2 <= pf1 || pf2 > 1 || V <= 0) {
        return errResult('Ensure Target PF > Existing PF (both ≤ 1) and kW, V > 0.');
      }

      const tan1 = Math.tan(Math.acos(pf1));
      const tan2 = Math.tan(Math.acos(pf2));
      const reqKvar = kw * (tan1 - tan2);
      const stdBank = Math.ceil(reqKvar / 25) * 25;
      const capCurrentA = (stdBank * 1000) / (Math.sqrt(3) * V);
      const sBefore = kw / pf1;
      const sAfter = kw / pf2;
      const kvaSaved = sBefore - sAfter;
      const cDeltaUf = (stdBank * 1e9) / (3 * 2 * Math.PI * f * V * V);
      const tuningHz = pPct > 0 ? f / Math.sqrt(pPct / 100) : 0;
      const capRatedV = pPct > 0 ? V / (1 - pPct / 100) : V;

      return {
        outputs: [
          { labelEn: 'Required kVAR (Exact)', value: fNum(reqKvar, 1), unit: 'kVAR', primary: true },
          { labelEn: 'Suggested PFI Bank', value: `${stdBank}`, unit: 'kVAR', primary: true },
          { labelEn: 'Apparent Power Saved', value: fNum(kvaSaved, 1), unit: 'kVA' },
          { labelEn: 'Bank Current', value: fNum(capCurrentA, 1), unit: 'A' },
          { labelEn: 'Capacitance / Phase (Δ)', value: fNum(cDeltaUf, 1), unit: 'µF' },
          { labelEn: 'Detuned Tuning Freq', value: pPct > 0 ? `${fNum(tuningHz, 0)} Hz` : 'No Reactor' },
          { labelEn: 'Min Capacitor Rated V', value: fNum(capRatedV, 0), unit: 'V' },
        ],
        formulaSummary: 'Qc = P × (tan(arccos φ1) − tan(arccos φ2)) · f_tune = f / √p',
        steps: [
          {
            title: 'Reactive Compensation Needed',
            formula: 'Qc = P × (tan φ1 − tan φ2)',
            substitution: `${kw} × (${fNum(tan1, 3)} − ${fNum(tan2, 3)})`,
            result: `${fNum(reqKvar, 1)} kVAR → std ${stdBank} kVAR`,
          },
        ],
        interpretation: `Installing ${stdBank} kVAR improves PF from ${pf1} to ~${pf2}, freeing ${fNum(kvaSaved, 1)} kVA of transformer capacity.`,
        assumptions: ['Steady balanced load; standard 25 kVAR step bank sizing.'],
        limitations: ['If VFD/UPS harmonic THD > 5% (IEEE 519), detuned reactors (7% / 14%) are strongly recommended.'],
        warnings: pPct === 0 ? ['No detuning reactor selected — risk of harmonic resonance with non-linear loads.'] : [],
        standardRefs: [{ code: 'IEC 60831' }, { code: 'IEEE 519' }],
        requiresProVerification: true,
        status: 'ok',
      };
    },
  },
];
