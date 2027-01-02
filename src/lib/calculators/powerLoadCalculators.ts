import { errResult, fNum, nVal, sVal } from './standards';
import type { CalcDefinition } from './types';

export const POWER_LOAD_CALCULATORS: CalcDefinition[] = [
  {
    id: 'power_1ph_3ph',
    category: 'load_power',
    titleEn: 'Power, Current, kVA, kVAR & PF (1Φ / 3Φ)',
    titleBn: 'পাওয়ার, কারেন্ট, kVA, kVAR ও PF',
    subtitleEn: 'Complete AC/DC power triangle: Active (kW), Reactive (kVAR), Apparent (kVA), Current & Efficiency',
    keywords: [
      'single phase power', 'three phase power', 'active power', 'reactive power', 'apparent power',
      'kw', 'kvar', 'kva', 'power factor', 'current', 'voltage', 'efficiency',
    ],
    phaseSupport: 'both',
    standardRefs: [{ code: 'IEC 60050' }, { code: 'IEEE 1459' }],
    fields: [
      {
        key: 'phase',
        labelEn: 'System Type',
        type: 'select',
        defaultValue: '3ph',
        options: [
          { value: '3ph', labelEn: '3-Phase AC (Line-to-Line V)' },
          { value: '1ph', labelEn: '1-Phase AC' },
          { value: 'dc', labelEn: 'DC' },
        ],
      },
      {
        key: 'solveFrom',
        labelEn: 'Calculate From',
        type: 'select',
        defaultValue: 'kw_v_pf',
        options: [
          { value: 'kw_v_pf', labelEn: 'Active Power (kW) + V + PF' },
          { value: 'i_v_pf', labelEn: 'Current (A) + V + PF' },
          { value: 'kva_v_pf', labelEn: 'Apparent Power (kVA) + V + PF' },
          { value: 'kw_kva', labelEn: 'Active (kW) + Apparent (kVA)' },
        ],
      },
      { key: 'kw', labelEn: 'Active Power (P)', type: 'number', unit: 'kW', defaultValue: 75, min: 0.001, step: 'any' },
      { key: 'kva', labelEn: 'Apparent Power (S)', type: 'number', unit: 'kVA', defaultValue: 88.24, min: 0.001, step: 'any' },
      { key: 'currentA', labelEn: 'Current (I)', type: 'number', unit: 'A', defaultValue: 127.4, min: 0.001, step: 'any' },
      { key: 'voltageV', labelEn: 'Voltage (V)', type: 'number', unit: 'V', defaultValue: 400, min: 1, step: 'any' },
      { key: 'pf', labelEn: 'Power Factor (cos φ)', type: 'number', defaultValue: 0.85, min: 0.05, max: 1, step: 0.01 },
      { key: 'efficiencyPct', labelEn: 'Efficiency (η)', type: 'number', unit: '%', defaultValue: 100, min: 1, max: 100, step: 1 },
    ],
    compute: (inputs) => {
      const phase = sVal(inputs, 'phase', '3ph');
      const mode = sVal(inputs, 'solveFrom', 'kw_v_pf');
      const V = nVal(inputs, 'voltageV', 400);
      const eff = Math.max(0.01, Math.min(1, nVal(inputs, 'efficiencyPct', 100) / 100));
      const root = phase === '3ph' ? Math.sqrt(3) : 1;

      if (V <= 0) return errResult('Voltage must be greater than zero.');

      let kwIn = 0;
      let kva = 0;
      let pf = phase === 'dc' ? 1 : nVal(inputs, 'pf', 0.85);
      let I = 0;

      if (mode === 'kw_v_pf') {
        const kwOut = nVal(inputs, 'kw', 0);
        if (kwOut <= 0 || pf <= 0 || pf > 1) return errResult('Enter valid kW > 0 and PF (0.05–1).');
        kwIn = kwOut / eff;
        kva = kwIn / pf;
        I = (kva * 1000) / (root * V);
      } else if (mode === 'i_v_pf') {
        I = nVal(inputs, 'currentA', 0);
        if (I <= 0 || pf <= 0 || pf > 1) return errResult('Enter valid A > 0 and PF (0.05–1).');
        kva = (root * V * I) / 1000;
        kwIn = kva * pf;
      } else if (mode === 'kva_v_pf') {
        kva = nVal(inputs, 'kva', 0);
        if (kva <= 0 || pf <= 0 || pf > 1) return errResult('Enter valid kVA > 0 and PF (0.05–1).');
        kwIn = kva * pf;
        I = (kva * 1000) / (root * V);
      } else {
        kwIn = nVal(inputs, 'kw', 0);
        kva = nVal(inputs, 'kva', 0);
        if (kwIn <= 0 || kva <= 0 || kwIn > kva) return errResult('Active power (kW) must be positive and ≤ Apparent power (kVA).');
        pf = kwIn / kva;
        I = (kva * 1000) / (root * V);
      }

      const kvar = phase === 'dc' ? 0 : Math.sqrt(Math.max(0, kva * kva - kwIn * kwIn));
      const angleDeg = phase === 'dc' ? 0 : (Math.acos(Math.min(1, Math.max(0, pf))) * 180) / Math.PI;
      const kwOut = kwIn * eff;

      return {
        outputs: [
          { labelEn: 'Active Power Input (P)', value: fNum(kwIn, 2), unit: 'kW', primary: true },
          { labelEn: 'Apparent Power (S)', value: fNum(kva, 2), unit: 'kVA', primary: true },
          { labelEn: 'Reactive Power (Q)', value: fNum(kvar, 2), unit: 'kVAR' },
          { labelEn: 'Line Current (I)', value: fNum(I, 2), unit: 'A', primary: true },
          { labelEn: 'Power Factor (cos φ)', value: fNum(pf, 3), status: pf < 0.85 ? 'warning' : 'ok' },
          { labelEn: 'Phase Angle (φ)', value: fNum(angleDeg, 1), unit: '°' },
          { labelEn: 'Output Power (P_out)', value: fNum(kwOut, 2), unit: 'kW' },
          { labelEn: 'Power Loss', value: fNum(kwIn - kwOut, 2), unit: 'kW' },
        ],
        formulaSummary: phase === '3ph' ? 'S = √3·V·I · P = S·cosφ · Q = √(S² − P²)' : 'S = V·I · P = S·cosφ · Q = √(S² − P²)',
        steps: [
          {
            title: 'Apparent Power & Current',
            formula: phase === '3ph' ? 'I = (S × 1000) / (√3 × V)' : 'I = (S × 1000) / V',
            substitution: `S = ${fNum(kva, 2)} kVA, V = ${V} V`,
            result: `I = ${fNum(I, 2)} A`,
          },
          {
            title: 'Reactive Power',
            formula: 'Q = √(S² − P²)',
            substitution: `√(${fNum(kva, 2)}² − ${fNum(kwIn, 2)}²)`,
            result: `${fNum(kvar, 2)} kVAR`,
          },
        ],
        interpretation: `At ${V} V (${phase}), load draws ${fNum(I, 2)} A with PF = ${fNum(pf, 3)}.${pf < 0.9 && phase !== 'dc' ? ' Consider PF correction to reduce utility demand & penalty.' : ''}`,
        assumptions: ['Balanced sinusoidal steady-state AC system (for 3Φ).'],
        limitations: ['Unbalanced 3Φ loads require phase-by-phase vector calculation.'],
        warnings: pf < 0.85 && phase !== 'dc' ? ['Low PF (< 0.85) increases losses and may trigger utility PF penalty.'] : [],
        standardRefs: [{ code: 'IEEE 1459' }],
        requiresProVerification: false,
        status: pf < 0.85 && phase !== 'dc' ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'demand_diversity_load',
    category: 'load_power',
    titleEn: 'Maximum Demand, Diversity & Load Factor',
    titleBn: 'ম্যাক্সিমাম ডিমান্ড, ডাইভারসিটি ও লোড ফ্যাক্টর',
    subtitleEn: 'Calculate connected load, demand factor, diversity factor, average load & load factor',
    keywords: ['maximum demand', 'demand factor', 'diversity factor', 'load factor', 'connected load', 'building load'],
    phaseSupport: 'both',
    standardRefs: [{ code: 'BNBC 2020', clause: 'Part 8, Ch. 1' }, { code: 'IEC 60364-3' }],
    fields: [
      { key: 'connectedKw', labelEn: 'Total Connected Load', type: 'number', unit: 'kW', defaultValue: 250, min: 0.1, step: 'any' },
      { key: 'sumIndivMaxKw', labelEn: 'Sum of Individual Max Demands', type: 'number', unit: 'kW', defaultValue: 210, min: 0.1, step: 'any' },
      { key: 'coincidentMaxKw', labelEn: 'Coincident Group Max Demand', type: 'number', unit: 'kW', defaultValue: 165, min: 0.1, step: 'any' },
      { key: 'energyKwh', labelEn: 'Energy Consumed in Period', type: 'number', unit: 'kWh', defaultValue: 64000, min: 0, step: 'any' },
      { key: 'hours', labelEn: 'Period Duration', type: 'number', unit: 'hours', defaultValue: 720, min: 1, step: 'any' },
      { key: 'pf', labelEn: 'Average Power Factor', type: 'number', defaultValue: 0.9, min: 0.1, max: 1, step: 0.01 },
    ],
    compute: (inputs) => {
      const conn = nVal(inputs, 'connectedKw', 0);
      const sumMax = nVal(inputs, 'sumIndivMaxKw', 0);
      const md = nVal(inputs, 'coincidentMaxKw', 0);
      const kwh = Math.max(0, nVal(inputs, 'energyKwh', 0));
      const hrs = nVal(inputs, 'hours', 0);
      const pf = nVal(inputs, 'pf', 0.9);
      if (conn <= 0 || sumMax <= 0 || md <= 0 || hrs <= 0 || pf <= 0 || pf > 1) {
        return errResult('Enter valid positive values and power factor (0.1–1).');
      }

      const demandFactor = md / conn;
      const diversityFactor = sumMax / md;
      const avgKw = kwh / hrs;
      const loadFactor = avgKw / md;
      const mdKva = md / pf;

      return {
        outputs: [
          { labelEn: 'Maximum Demand (kVA)', value: fNum(mdKva, 1), unit: 'kVA', primary: true },
          { labelEn: 'Demand Factor (DF)', value: fNum(demandFactor, 3), primary: true, status: demandFactor > 1 ? 'warning' : 'ok' },
          { labelEn: 'Diversity Factor', value: fNum(diversityFactor, 3), status: diversityFactor < 1 ? 'warning' : 'ok' },
          { labelEn: 'Load Factor (LF)', value: fNum(loadFactor, 3), status: loadFactor > 1 ? 'warning' : 'ok' },
          { labelEn: 'Average Load', value: fNum(avgKw, 2), unit: 'kW' },
          { labelEn: 'Coincident Factor (1/Div)', value: fNum(1 / diversityFactor, 3) },
        ],
        formulaSummary: 'DF = MaxDemand / Connected · Diversity = Σ(Indiv Max) / Group Max · LF = AvgLoad / MaxDemand',
        steps: [
          {
            title: 'Demand & Diversity Factors',
            formula: 'DF = MD/CL, Div = ΣMD_i/MD',
            substitution: `DF = ${md}/${conn}, Div = ${sumMax}/${md}`,
            result: `DF = ${fNum(demandFactor, 3)}, Div = ${fNum(diversityFactor, 3)}`,
          },
          {
            title: 'Load Factor',
            formula: 'LF = (kWh / Hours) / MD',
            substitution: `(${kwh} / ${hrs}) / ${md}`,
            result: `${fNum(loadFactor, 3)} (${fNum(loadFactor * 100, 1)}%)`,
          },
        ],
        interpretation: `Peak apparent demand is ${fNum(mdKva, 1)} kVA. Load factor of ${fNum(loadFactor * 100, 1)}% indicates ${loadFactor >= 0.65 ? 'steady utilization' : 'peaky load profile'}.`,
        assumptions: ['Period energy and max demand cover the exact same billing/measurement interval.'],
        limitations: ['If DF > 1 or LF > 1, re-check input values.'],
        warnings: [
          ...(demandFactor > 1 ? ['Demand Factor > 1: Max demand exceeds connected load!'] : []),
          ...(loadFactor > 1 ? ['Load Factor > 1: Average load cannot exceed maximum demand!'] : []),
        ],
        standardRefs: [{ code: 'BNBC 2020' }, { code: 'IEC 60364-3' }],
        requiresProVerification: false,
        status: demandFactor > 1 || loadFactor > 1 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'energy_electricity_bill',
    category: 'load_power',
    titleEn: 'Energy Consumption & Electricity Bill',
    titleBn: 'বিদ্যুৎ ব্যবহার ও বিল ক্যালকুলেটর',
    subtitleEn: 'Peak/off-peak kWh cost, demand charge, PF penalty & VAT estimator',
    keywords: ['energy', 'kwh', 'electricity bill', 'tariff', 'cost', 'vat', 'demand charge'],
    phaseSupport: 'both',
    standardRefs: [{ code: 'BERC / Utility Tariff' }],
    fields: [
      { key: 'peakKwh', labelEn: 'Peak Energy (kWh)', type: 'number', unit: 'kWh', defaultValue: 4500, min: 0, step: 'any' },
      { key: 'offPeakKwh', labelEn: 'Off-Peak Energy (kWh)', type: 'number', unit: 'kWh', defaultValue: 9500, min: 0, step: 'any' },
      { key: 'peakRate', labelEn: 'Peak Rate', type: 'number', unit: '৳/kWh', defaultValue: 13.5, min: 0, step: 'any' },
      { key: 'offPeakRate', labelEn: 'Off-Peak Rate', type: 'number', unit: '৳/kWh', defaultValue: 9.8, min: 0, step: 'any' },
      { key: 'maxDemandKw', labelEn: 'Billing Max Demand', type: 'number', unit: 'kW', defaultValue: 120, min: 0, step: 'any' },
      { key: 'demandRate', labelEn: 'Demand Charge Rate', type: 'number', unit: '৳/kW', defaultValue: 42, min: 0, step: 'any' },
      { key: 'fixedCharge', labelEn: 'Fixed / Meter Rent', type: 'number', unit: '৳', defaultValue: 1200, min: 0, step: 'any' },
      { key: 'avgPf', labelEn: 'Average PF', type: 'number', defaultValue: 0.92, min: 0.1, max: 1, step: 0.01 },
      { key: 'targetPf', labelEn: 'Utility Target PF', type: 'number', defaultValue: 0.95, min: 0.5, max: 1, step: 0.01 },
      { key: 'vatPct', labelEn: 'VAT (%)', type: 'number', unit: '%', defaultValue: 5, min: 0, max: 30, step: 0.5 },
    ],
    compute: (inputs) => {
      const pk = Math.max(0, nVal(inputs, 'peakKwh', 0));
      const opk = Math.max(0, nVal(inputs, 'offPeakKwh', 0));
      const pr = Math.max(0, nVal(inputs, 'peakRate', 0));
      const opr = Math.max(0, nVal(inputs, 'offPeakRate', 0));
      const md = Math.max(0, nVal(inputs, 'maxDemandKw', 0));
      const dr = Math.max(0, nVal(inputs, 'demandRate', 0));
      const fix = Math.max(0, nVal(inputs, 'fixedCharge', 0));
      const pf = Math.max(0.1, Math.min(1, nVal(inputs, 'avgPf', 0.92)));
      const tPf = Math.max(0.5, Math.min(1, nVal(inputs, 'targetPf', 0.95)));
      const vat = Math.max(0, nVal(inputs, 'vatPct', 5));

      const energyCost = pk * pr + opk * opr;
      const demandCost = md * dr;
      // Indicative linear PF surcharge when PF < target
      const pfPenalty = pf < tPf ? energyCost * ((tPf - pf) / tPf) * 0.5 : 0;
      const subTotal = energyCost + demandCost + fix + pfPenalty;
      const vatAmt = subTotal * (vat / 100);
      const total = subTotal + vatAmt;
      const totalKwh = pk + opk;
      const avgUnitCost = totalKwh > 0 ? total / totalKwh : 0;

      return {
        outputs: [
          { labelEn: 'Estimated Total Bill', value: `৳ ${fNum(total, 2)}`, primary: true, status: pf < tPf ? 'warning' : 'ok' },
          { labelEn: 'Total Energy', value: fNum(totalKwh, 1), unit: 'kWh', primary: true },
          { labelEn: 'Effective Cost / kWh', value: `৳ ${fNum(avgUnitCost, 2)}` },
          { labelEn: 'Energy Charge', value: `৳ ${fNum(energyCost, 2)}` },
          { labelEn: 'Demand Charge', value: `৳ ${fNum(demandCost, 2)}` },
          { labelEn: 'Est. PF Surcharge', value: `৳ ${fNum(pfPenalty, 2)}`, status: pfPenalty > 0 ? 'warning' : 'ok' },
          { labelEn: 'VAT', value: `৳ ${fNum(vatAmt, 2)}` },
        ],
        formulaSummary: 'Total = (Peak + Off-Peak + Demand + Fixed + PF Surcharge) × (1 + VAT%)',
        steps: [
          {
            title: 'Energy Cost',
            formula: 'E_cost = Peak×R_p + OffPeak×R_op',
            substitution: `${pk}×${pr} + ${opk}×${opr}`,
            result: `৳ ${fNum(energyCost, 2)}`,
          },
          {
            title: 'Subtotal + VAT',
            formula: 'Total = Subtotal × (1 + VAT/100)',
            substitution: `৳ ${fNum(subTotal, 2)} × ${1 + vat / 100}`,
            result: `৳ ${fNum(total, 2)}`,
          },
        ],
        interpretation: `Estimated monthly electricity bill is ৳ ${fNum(total, 2)} (effective ৳ ${fNum(avgUnitCost, 2)}/kWh).`,
        assumptions: ['PF surcharge uses an indicative utility penalty approximation; enter exact tariff slab rates.'],
        limitations: ['Official utility bill may include fuel adjustment or progressive slab tiers.'],
        warnings: pfPenalty > 0 ? [`PF (${pf}) is below target (${tPf}). Capacitor bank correction can eliminate surcharge.`] : [],
        standardRefs: [{ code: 'Utility Tariff Schedule' }],
        requiresProVerification: false,
        status: pfPenalty > 0 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'generator_ups_sizing',
    category: 'load_power',
    titleEn: 'Generator, UPS & Battery Backup Sizing',
    titleBn: 'জেনারেটর, UPS ও ব্যাটারি ব্যাকআপ সাইজিং',
    subtitleEn: 'Calculate required DG kVA, UPS kVA & battery bank Ah with derating & headroom',
    keywords: ['generator load', 'ups load', 'battery backup', 'dg sizing', 'backup time', 'inverter'],
    phaseSupport: 'both',
    standardRefs: [{ code: 'ISO 8528' }, { code: 'IEC 62040' }],
    requiresProVerification: true,
    fields: [
      { key: 'runningKw', labelEn: 'Running Load (Active)', type: 'number', unit: 'kW', defaultValue: 120, min: 0.1, step: 'any' },
      { key: 'loadPf', labelEn: 'Load Power Factor', type: 'number', defaultValue: 0.8, min: 0.3, max: 1, step: 0.01 },
      { key: 'futureMarginPct', labelEn: 'Future / Safety Margin', type: 'number', unit: '%', defaultValue: 20, min: 0, max: 100, step: 5 },
      { key: 'dgMaxLoadPct', labelEn: 'Target DG Loading Cap', type: 'number', unit: '%', defaultValue: 80, min: 50, max: 100, step: 5 },
      { key: 'upsEfficiencyPct', labelEn: 'UPS Inverter Efficiency', type: 'number', unit: '%', defaultValue: 92, min: 60, max: 99, step: 1 },
      { key: 'backupHours', labelEn: 'UPS Backup Time', type: 'number', unit: 'hours', defaultValue: 1, min: 0.05, max: 48, step: 0.25 },
      { key: 'dcBusV', labelEn: 'Battery Bank DC Bus', type: 'number', unit: 'V DC', defaultValue: 240, min: 12, step: 12 },
      { key: 'dodPct', labelEn: 'Usable DoD (Lead-Acid ~50%, LiFePO4 ~80%)', type: 'number', unit: '%', defaultValue: 70, min: 20, max: 95, step: 5 },
    ],
    compute: (inputs) => {
      const kw = nVal(inputs, 'runningKw', 0);
      const pf = nVal(inputs, 'loadPf', 0.8);
      const margin = Math.max(0, nVal(inputs, 'futureMarginPct', 20)) / 100;
      const dgCap = Math.max(0.5, Math.min(1, nVal(inputs, 'dgMaxLoadPct', 80) / 100));
      const eta = Math.max(0.6, Math.min(1, nVal(inputs, 'upsEfficiencyPct', 92) / 100));
      const hrs = nVal(inputs, 'backupHours', 1);
      const dcV = nVal(inputs, 'dcBusV', 240);
      const dod = Math.max(0.2, Math.min(0.95, nVal(inputs, 'dodPct', 70) / 100));

      if (kw <= 0 || pf <= 0 || pf > 1 || hrs <= 0 || dcV <= 0) return errResult('Check all inputs are positive and PF ∈ (0, 1].');

      const designKw = kw * (1 + margin);
      const designKva = designKw / pf;
      const dgKva = designKva / dgCap;
      const stdDg = [15, 20, 30, 50, 60, 75, 100, 125, 150, 200, 250, 300, 315, 400, 500, 625, 750, 1000, 1250, 1500, 2000];
      const recDg = stdDg.find((r) => r >= dgKva) ?? Math.ceil(dgKva / 100) * 100;

      const upsKva = designKva; // typical modern UPS pf = 0.9–1.0
      const dcPowerW = (kw * 1000) / eta;
      const requiredAh = (dcPowerW * hrs) / (dcV * dod);
      const energyKwh = (dcPowerW * hrs) / (1000 * dod);

      return {
        outputs: [
          { labelEn: 'Suggested Generator Size', value: `${recDg}`, unit: 'kVA', primary: true },
          { labelEn: 'Minimum UPS Rating', value: fNum(upsKva, 1), unit: 'kVA', primary: true },
          { labelEn: 'Required Battery Bank', value: fNum(requiredAh, 0), unit: 'Ah', primary: true },
          { labelEn: 'Battery Bank Energy', value: fNum(energyKwh, 1), unit: 'kWh' },
          { labelEn: 'Design Load (with margin)', value: fNum(designKw, 1), unit: 'kW' },
          { labelEn: 'Required DG (exact)', value: fNum(dgKva, 1), unit: 'kVA' },
          { labelEn: 'DC Discharge Current', value: fNum(dcPowerW / dcV, 1), unit: 'A DC' },
        ],
        formulaSummary: 'DG_kVA = kW·(1+m)/(PF·loadCap) · Bank_Ah = (kW·1000·t)/(η·V_dc·DoD)',
        steps: [
          {
            title: 'Generator Sizing',
            formula: 'DG_kVA = (P × (1 + margin)) / (PF × cap)',
            substitution: `(${kw} × ${1 + margin}) / (${pf} × ${dgCap})`,
            result: `${fNum(dgKva, 1)} kVA → std ${recDg} kVA`,
          },
          {
            title: 'Battery Bank Ah',
            formula: 'Ah = (P_load × 1000 × t) / (η × V_dc × DoD)',
            substitution: `(${kw} × 1000 × ${hrs}) / (${eta} × ${dcV} × ${dod})`,
            result: `${fNum(requiredAh, 0)} Ah @ ${dcV} V DC`,
          },
        ],
        interpretation: `For ${kw} kW running load, target a ${recDg} kVA generator (prime/standby per ISO 8528) and ≥ ${fNum(upsKva, 1)} kVA UPS with ${fNum(requiredAh, 0)} Ah @ ${dcV} V DC bank.`,
        assumptions: ['Steady running load; large DOL motor starts require step-load transient study.'],
        limitations: ['Peukert effect & low ambient temp reduce lead-acid usable Ah at high discharge rates (<1 hr).'],
        warnings: ['Verify motor starting kVA surge with generator alternator manufacturer.'],
        standardRefs: [{ code: 'ISO 8528' }, { code: 'IEC 62040' }],
        requiresProVerification: true,
        status: 'ok',
      };
    },
  },
];
