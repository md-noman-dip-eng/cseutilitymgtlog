import {
  ADIABATIC_K,
  METRIC_CABLE_TABLE,
  conductorResistanceOhmPerKm,
  errResult,
  fNum,
  getAmbientFactor,
  getGroupingFactor,
  getInstallationFactor,
  nVal,
  pickCableBaseAmpacity,
  sVal,
} from './standards';
import type { CalcDefinition } from './types';

const CABLE_STD_REFS = [
  { code: 'BNBC 2020', clause: 'Part 8, Ch. 1–2', note: 'Verify exact table selection for Bangladesh installations' },
  { code: 'IEC 60364-5-52', edition: 'Ed. 3.0', clause: 'Tables B.52.3–B.52.17', note: 'Current-carrying capacity & derating' },
  { code: 'IEC 60502-1', edition: 'Ed. 3.0', note: 'Power cables 0.6/1 kV (PVC/XLPE)' },
  { code: 'IEC 60287', note: 'Thermal rating reference' },
];

export const CABLE_CALCULATORS: CalcDefinition[] = [
  {
    id: 'cable_sizing',
    category: 'cable',
    titleEn: 'Cable Size Selector (1Φ / 3Φ)',
    titleBn: 'কেবল সাইজ সিলেক্টর (১Φ / ৩Φ)',
    subtitleEn: 'Cu/Al, XLPE/PVC, Armoured/Unarmoured, Underground/Overhead, Derating, VD & Short-Circuit',
    keywords: [
      'cable size', 'single phase', 'three phase', 'copper', 'aluminium', 'xlpe', 'pvc',
      'armoured', 'unarmoured', 'underground', 'overhead', 'parallel', 'neutral', 'earth', 'pe',
    ],
    phaseSupport: 'both',
    standardRefs: CABLE_STD_REFS,
    requiresProVerification: true,
    fields: [
      {
        key: 'phase',
        labelEn: 'System Phase',
        labelBn: 'ফেজ',
        type: 'select',
        defaultValue: '3ph',
        options: [
          { value: '3ph', labelEn: '3-Phase AC (3Φ)' },
          { value: '1ph', labelEn: '1-Phase AC (1Φ)' },
          { value: 'dc', labelEn: 'DC (2-wire)' },
        ],
      },
      {
        key: 'inputMode',
        labelEn: 'Load Input Mode',
        type: 'select',
        defaultValue: 'power',
        options: [
          { value: 'power', labelEn: 'Enter Power (kW)' },
          { value: 'current', labelEn: 'Enter Current (A)' },
        ],
      },
      { key: 'loadKw', labelEn: 'Load Power', type: 'number', unit: 'kW', defaultValue: 55, min: 0.01, step: 'any' },
      { key: 'loadA', labelEn: 'Load Current (if current mode)', type: 'number', unit: 'A', defaultValue: 100, min: 0.01, step: 'any' },
      { key: 'voltage', labelEn: 'Line / Supply Voltage', type: 'number', unit: 'V', defaultValue: 400, min: 1, step: 'any' },
      { key: 'pf', labelEn: 'Power Factor (cos φ)', type: 'number', defaultValue: 0.85, min: 0.1, max: 1, step: 0.01 },
      {
        key: 'lengthM',
        labelEn: 'One-Way Cable Length',
        type: 'number',
        unit: 'm',
        imperialUnit: 'ft',
        toImperial: (m) => m * 3.28084,
        fromImperial: (ft) => ft / 3.28084,
        defaultValue: 65,
        min: 0.1,
        step: 'any',
      },
      {
        key: 'material',
        labelEn: 'Conductor Material',
        type: 'select',
        defaultValue: 'copper',
        options: [
          { value: 'copper', labelEn: 'Copper (Cu)' },
          { value: 'aluminium', labelEn: 'Aluminium (Al)' },
        ],
      },
      {
        key: 'insulation',
        labelEn: 'Insulation Type',
        type: 'select',
        defaultValue: 'xlpe',
        options: [
          { value: 'xlpe', labelEn: 'XLPE (90 °C)' },
          { value: 'pvc', labelEn: 'PVC (70 °C)' },
        ],
      },
      {
        key: 'armour',
        labelEn: 'Construction',
        type: 'select',
        defaultValue: 'armoured',
        options: [
          { value: 'armoured', labelEn: 'Armoured (SWA/STA)' },
          { value: 'unarmoured', labelEn: 'Unarmoured (NYY/NYM)' },
        ],
      },
      {
        key: 'installation',
        labelEn: 'Installation Method',
        type: 'select',
        defaultValue: 'tray',
        options: [
          { value: 'tray', labelEn: 'Perforated Cable Tray (E/F)' },
          { value: 'clipped', labelEn: 'Clipped Direct on Wall (C)' },
          { value: 'conduit', labelEn: 'Enclosed in Conduit/Trunking (B)' },
          { value: 'underground', labelEn: 'Buried Underground (D)' },
          { value: 'overhead', labelEn: 'Free Air / Overhead' },
        ],
      },
      {
        key: 'ambientC',
        labelEn: 'Ambient Temperature',
        type: 'number',
        unit: '°C',
        imperialUnit: '°F',
        toImperial: (c) => (c * 9) / 5 + 32,
        fromImperial: (f) => ((f - 32) * 5) / 9,
        defaultValue: 40,
        min: -10,
        max: 85,
        step: 1,
      },
      { key: 'groupedCircuits', labelEn: 'Loaded Circuits Grouped', type: 'number', defaultValue: 1, min: 1, max: 20, step: 1 },
      { key: 'parallelRuns', labelEn: 'Parallel Cables per Phase', type: 'number', defaultValue: 1, min: 1, max: 10, step: 1 },
      { key: 'vdLimitPct', labelEn: 'Max Voltage Drop Limit', type: 'number', unit: '%', defaultValue: 5, min: 0.5, max: 15, step: 0.5 },
      { key: 'faultCurrentKa', labelEn: 'Prospective Fault Current', type: 'number', unit: 'kA', defaultValue: 10, min: 0, step: 0.5 },
      { key: 'faultTimeS', labelEn: 'Fault Clearing Time', type: 'number', unit: 's', defaultValue: 0.1, min: 0.01, max: 5, step: 0.01 },
    ],
    compute: (inputs, profile) => {
      const phase = sVal(inputs, 'phase', '3ph') as '1ph' | '3ph' | 'dc';
      const inputMode = sVal(inputs, 'inputMode', 'power');
      const loadKw = nVal(inputs, 'loadKw', 0);
      const loadA = nVal(inputs, 'loadA', 0);
      const V = nVal(inputs, 'voltage', profile.defaultLv3Ph);
      const pf = phase === 'dc' ? 1 : nVal(inputs, 'pf', 0.85);
      const lengthM = nVal(inputs, 'lengthM', 0);
      const material = sVal(inputs, 'material', 'copper') as 'copper' | 'aluminium';
      const insulation = sVal(inputs, 'insulation', 'xlpe') as 'pvc' | 'xlpe';
      const armour = sVal(inputs, 'armour', 'armoured');
      const installation = sVal(inputs, 'installation', 'tray');
      const ambientC = nVal(inputs, 'ambientC', profile.defaultAmbientC);
      const groupedCircuits = Math.max(1, Math.round(nVal(inputs, 'groupedCircuits', 1)));
      const parallelRuns = Math.max(1, Math.round(nVal(inputs, 'parallelRuns', 1)));
      const vdLimitPct = nVal(inputs, 'vdLimitPct', profile.vdLimitPowerPct);
      const faultKa = Math.max(0, nVal(inputs, 'faultCurrentKa', 0));
      const faultTimeS = Math.max(0.01, nVal(inputs, 'faultTimeS', 0.1));

      if (V <= 0 || lengthM <= 0 || vdLimitPct <= 0) {
        return errResult('Voltage, length, and voltage drop limit must be greater than zero.', 'Ib, Iz, ΔV', CABLE_STD_REFS);
      }
      if (pf <= 0 || pf > 1) {
        return errResult('Power factor must be between 0.01 and 1.00.', 'cos φ ∈ (0, 1]', CABLE_STD_REFS);
      }

      const Ib =
        inputMode === 'current'
          ? loadA
          : phase === '3ph'
            ? (loadKw * 1000) / (Math.sqrt(3) * V * pf)
            : (loadKw * 1000) / (V * pf);

      if (Ib <= 0) return errResult('Load current / power must be greater than zero.', 'Ib > 0', CABLE_STD_REFS);

      const perRunCurrent = Ib / parallelRuns;
      const kAmb = getAmbientFactor(ambientC, insulation, installation === 'underground');
      const kGrp = getGroupingFactor(groupedCircuits, installation);
      const kInst = getInstallationFactor(installation);
      const kArm = armour === 'armoured' && installation === 'overhead' ? 0.96 : 1.0;
      const kTotal = kAmb * kGrp * kInst * kArm;

      if (kTotal <= 0) {
        return errResult(
          `Ambient temperature (${ambientC} °C) meets or exceeds insulation rating (${insulation === 'xlpe' ? 90 : 70} °C).`,
          'Ca = 0',
          CABLE_STD_REFS
        );
      }

      const requiredBaseAmpPerRun = perRunCurrent / kTotal;
      const kKey = `${material}_${insulation}` as keyof typeof ADIABATIC_K;
      const kAdiabatic = ADIABATIC_K[kKey];
      const faultCurrentA = faultKa * 1000;
      const minAreaShortCircuitTotal = faultCurrentA > 0 ? (faultCurrentA * Math.sqrt(faultTimeS)) / kAdiabatic : 0;
      const minAreaShortCircuitPerRun = minAreaShortCircuitTotal / parallelRuns;

      const opTemp = insulation === 'xlpe' ? 90 : 70;
      const sinPhi = Math.sqrt(Math.max(0, 1 - pf * pf));
      const vdFactor = phase === '3ph' ? Math.sqrt(3) : 2;
      const freqScale = profile.defaultFreqHz / 50;

      let chosen = METRIC_CABLE_TABLE[METRIC_CABLE_TABLE.length - 1];
      let chosenIzTotal = 0;
      let chosenVdV = 0;
      let chosenVdPct = 0;
      let chosenLossW = 0;
      let reasonTag = 'Fallback max size';
      let found = false;

      for (const row of METRIC_CABLE_TABLE) {
        const baseIz = pickCableBaseAmpacity(row, material, insulation, phase);
        const deratedPerRun = baseIz * kTotal;
        const rOhmKm = conductorResistanceOhmPerKm(row.area, material, opTemp);
        const xOhmKm = phase === 'dc' ? 0 : row.reactanceOhmKm * freqScale;
        const vdPerRun =
          (vdFactor * perRunCurrent * lengthM * (rOhmKm * pf + xOhmKm * sinPhi)) / 1000;
        const vdPct = (vdPerRun / V) * 100;

        if (deratedPerRun >= perRunCurrent && vdPct <= vdLimitPct && row.area >= minAreaShortCircuitPerRun) {
          chosen = row;
          chosenIzTotal = deratedPerRun * parallelRuns;
          chosenVdV = vdPerRun;
          chosenVdPct = vdPct;
          chosenLossW =
            (phase === '3ph' ? 3 : 2) *
            Math.pow(perRunCurrent, 2) *
            ((rOhmKm * lengthM) / 1000) *
            parallelRuns;
          reasonTag =
            minAreaShortCircuitPerRun >= row.area * 0.9
              ? 'Governed by short-circuit withstand'
              : vdPct >= vdLimitPct * 0.75
                ? 'Governed by voltage drop'
                : 'Governed by ampacity / derating';
          found = true;
          break;
        }
      }

      if (!found) {
        const baseIz = pickCableBaseAmpacity(chosen, material, insulation, phase);
        const rOhmKm = conductorResistanceOhmPerKm(chosen.area, material, opTemp);
        const xOhmKm = phase === 'dc' ? 0 : chosen.reactanceOhmKm * freqScale;
        chosenIzTotal = baseIz * kTotal * parallelRuns;
        chosenVdV = (vdFactor * perRunCurrent * lengthM * (rOhmKm * pf + xOhmKm * sinPhi)) / 1000;
        chosenVdPct = (chosenVdV / V) * 100;
        chosenLossW =
          (phase === '3ph' ? 3 : 2) *
          Math.pow(perRunCurrent, 2) *
          ((rOhmKm * lengthM) / 1000) *
          parallelRuns;
      }

      // IEC 60364-5-54 Table 54.2 PE/Earth conductor sizing (same material)
      const peSize =
        chosen.area <= 16 ? chosen.area : chosen.area <= 35 ? 16 : chosen.area / 2;
      const neutralSize = phase === 'dc' ? chosen.area : chosen.area <= 16 ? chosen.area : Math.max(16, chosen.area / 2);
      const scWithstandKa = ((kAdiabatic * chosen.area * parallelRuns) / Math.sqrt(faultTimeS)) / 1000;

      const warnings: string[] = [];
      if (!found) warnings.push('Maximum single cable size (630 mm²) exceeded. Increase parallel runs per phase.');
      if (chosenVdPct > vdLimitPct) warnings.push(`Voltage drop (${fNum(chosenVdPct)}%) exceeds limit (${vdLimitPct}%).`);
      if (chosenIzTotal < Ib) warnings.push(`Total derated ampacity (${fNum(chosenIzTotal)} A) is below load current (${fNum(Ib)} A).`);
      if (faultKa > 0 && scWithstandKa < faultKa) warnings.push(`Short-circuit withstand (${fNum(scWithstandKa)} kA) is below fault current (${faultKa} kA).`);
      if (parallelRuns > 1) warnings.push('Ensure equal length, identical routing & symmetric phasing for parallel cables.');

      const status = warnings.some((w) => w.includes('exceeds') || w.includes('below'))
        ? 'danger'
        : warnings.length > 0
          ? 'warning'
          : 'ok';

      return {
        outputs: [
          {
            labelEn: 'Recommended Cable Size',
            labelBn: 'সুপারিশকৃত কেবল সাইজ',
            value: parallelRuns > 1 ? `${parallelRuns}× ${chosen.area}` : `${chosen.area}`,
            unit: 'mm²',
            primary: true,
            status,
          },
          { labelEn: 'Design Load Current (Ib)', value: fNum(Ib, 2), unit: 'A', primary: true },
          { labelEn: 'Total Derated Ampacity (Iz)', value: fNum(chosenIzTotal, 1), unit: 'A', status: chosenIzTotal >= Ib ? 'ok' : 'danger' },
          { labelEn: 'Voltage Drop', value: `${fNum(chosenVdV, 2)} V (${fNum(chosenVdPct, 2)}%)`, status: chosenVdPct <= vdLimitPct ? 'ok' : 'danger' },
          { labelEn: 'Cable Power Loss (ΔP)', value: fNum(chosenLossW, 1), unit: 'W' },
          { labelEn: 'Combined Derating Factor', value: fNum(kTotal, 3) },
          { labelEn: 'SC Withstand (for t)', value: fNum(scWithstandKa, 2), unit: 'kA', status: faultKa === 0 || scWithstandKa >= faultKa ? 'ok' : 'danger' },
          { labelEn: 'Recommended Earth / PE Size', value: parallelRuns > 1 ? `${parallelRuns}× ${fNum(peSize, 1)}` : fNum(peSize, 1), unit: 'mm²' },
          { labelEn: 'Indicative Neutral Size', value: parallelRuns > 1 ? `${parallelRuns}× ${fNum(neutralSize, 1)}` : fNum(neutralSize, 1), unit: 'mm²' },
          { labelEn: 'Sizing Driver', value: reasonTag },
        ],
        formulaSummary: 'Ib = P/(√3·V·cosφ) · Iz,base ≥ (Ib/n)/(Ca·Cg·Ci) · ΔV = k·(I/n)·L·(Rcosφ + Xsinφ)/1000 · S ≥ Isc·√t/k',
        steps: [
          {
            title: 'Design Current (Ib)',
            formula: phase === '3ph' ? 'Ib = P / (√3 × V × cos φ)' : 'Ib = P / (V × cos φ)',
            substitution: inputMode === 'current' ? `Direct input = ${fNum(loadA)} A` : `${loadKw}×1000 / (${phase === '3ph' ? '1.732 × ' : ''}${V} × ${pf})`,
            result: `${fNum(Ib, 2)} A (${fNum(perRunCurrent, 2)} A per run)`,
          },
          {
            title: 'Derating Factors',
            formula: 'k_total = Ca × Cg × Ci × Carm',
            substitution: `${kAmb} × ${kGrp} × ${kInst} × ${kArm}`,
            result: `${fNum(kTotal, 3)} → required base Iz/run ≥ ${fNum(requiredBaseAmpPerRun, 1)} A`,
          },
          {
            title: 'Short-Circuit Minimum Area (Adiabatic)',
            formula: 'S_min = (Isc × √t) / k',
            substitution: faultKa > 0 ? `(${faultCurrentA} × √${faultTimeS}) / ${kAdiabatic} ÷ ${parallelRuns} run(s)` : 'Not specified (0 kA)',
            result: `${fNum(minAreaShortCircuitPerRun, 2)} mm² per run`,
          },
          {
            title: 'Voltage Drop Check',
            formula: `ΔV = ${phase === '3ph' ? '√3' : '2'} × (I/n) × L × (R·cosφ + X·sinφ) / 1000`,
            substitution: `Selected ${chosen.area} mm² (${fNum(conductorResistanceOhmPerKm(chosen.area, material, opTemp), 3)} Ω/km @ ${opTemp}°C)`,
            result: `${fNum(chosenVdV, 2)} V (${fNum(chosenVdPct, 2)}% vs limit ${vdLimitPct}%)`,
          },
        ],
        interpretation: `Use ${parallelRuns > 1 ? `${parallelRuns} parallel runs of ` : ''}${chosen.area} mm² ${material} ${insulation.toUpperCase()} ${armour} cable (${installation}). Total derated current capacity is ${fNum(chosenIzTotal, 1)} A vs ${fNum(Ib, 2)} A load.`,
        assumptions: [
          `Reference ampacity uses indicative IEC 60364-5-52 ranges (${profile.label}).`,
          `Conductor resistance calculated at max operating temperature (${opTemp} °C).`,
          'Neutral reduction assumes balanced load with low triplen harmonics (THD < 15%).',
        ],
        limitations: [
          'Exact ampacity varies by manufacturer, burial depth, soil thermal resistivity & exact tray spacing.',
          'Harmonic-rich loads (VFDs/UPS/LED drivers) may require full-size or oversized neutral.',
        ],
        warnings,
        standardRefs: CABLE_STD_REFS,
        requiresProVerification: true,
        status,
      };
    },
  },
  {
    id: 'cable_voltage_drop',
    category: 'cable',
    titleEn: 'Voltage Drop & Power Loss',
    titleBn: 'ভোল্টেজ ড্রপ ও পাওয়ার লস',
    subtitleEn: 'Calculate exact voltage drop (V & %), impedance, load-end voltage & I²R loss',
    keywords: ['voltage drop', 'vd', 'power loss', 'resistance', 'reactance', 'cable length', 'impedance'],
    phaseSupport: 'both',
    standardRefs: [
      { code: 'IEC 60364-5-52', clause: 'Section 525 / Annex G' },
      { code: 'BNBC 2020', clause: 'Part 8, Ch. 1' },
      { code: 'BS 7671', clause: 'Appendix 4, Sec. 6.4' },
    ],
    fields: [
      {
        key: 'phase',
        labelEn: 'System Phase',
        type: 'select',
        defaultValue: '3ph',
        options: [
          { value: '3ph', labelEn: '3-Phase AC' },
          { value: '1ph', labelEn: '1-Phase AC' },
          { value: 'dc', labelEn: 'DC (2-wire)' },
        ],
      },
      { key: 'currentA', labelEn: 'Load Current', type: 'number', unit: 'A', defaultValue: 80, min: 0.01, step: 'any' },
      { key: 'voltageV', labelEn: 'Supply Voltage', type: 'number', unit: 'V', defaultValue: 400, min: 1, step: 'any' },
      { key: 'pf', labelEn: 'Power Factor', type: 'number', defaultValue: 0.85, min: 0.1, max: 1, step: 0.01 },
      {
        key: 'lengthM',
        labelEn: 'One-Way Length',
        type: 'number',
        unit: 'm',
        imperialUnit: 'ft',
        toImperial: (m) => m * 3.28084,
        fromImperial: (ft) => ft / 3.28084,
        defaultValue: 100,
        min: 0.1,
        step: 'any',
      },
      { key: 'areaMm2', labelEn: 'Cable Area per Run', type: 'number', unit: 'mm²', defaultValue: 35, min: 0.5, step: 'any' },
      { key: 'parallelRuns', labelEn: 'Parallel Runs', type: 'number', defaultValue: 1, min: 1, max: 10, step: 1 },
      {
        key: 'material',
        labelEn: 'Conductor',
        type: 'select',
        defaultValue: 'copper',
        options: [
          { value: 'copper', labelEn: 'Copper' },
          { value: 'aluminium', labelEn: 'Aluminium' },
        ],
      },
      { key: 'opTempC', labelEn: 'Operating Temperature', type: 'number', unit: '°C', defaultValue: 70, min: 0, max: 120, step: 1 },
      { key: 'limitPct', labelEn: 'VD Limit', type: 'number', unit: '%', defaultValue: 5, min: 0.5, max: 15, step: 0.5 },
    ],
    compute: (inputs, profile) => {
      const phase = sVal(inputs, 'phase', '3ph') as '1ph' | '3ph' | 'dc';
      const I = nVal(inputs, 'currentA', 0);
      const V = nVal(inputs, 'voltageV', 400);
      const pf = phase === 'dc' ? 1 : nVal(inputs, 'pf', 0.85);
      const L = nVal(inputs, 'lengthM', 0);
      const area = nVal(inputs, 'areaMm2', 0);
      const runs = Math.max(1, Math.round(nVal(inputs, 'parallelRuns', 1)));
      const mat = sVal(inputs, 'material', 'copper') as 'copper' | 'aluminium';
      const temp = nVal(inputs, 'opTempC', 70);
      const limitPct = nVal(inputs, 'limitPct', 5);

      if (I <= 0 || V <= 0 || L <= 0 || area <= 0 || pf <= 0 || pf > 1) {
        return errResult('Enter valid positive values (and power factor 0.1–1.0).', 'ΔV = k·I·L·(Rcosφ+Xsinφ)/1000');
      }

      const rOhmKm = conductorResistanceOhmPerKm(area, mat, temp);
      const nearestRow = METRIC_CABLE_TABLE.reduce((a, b) =>
        Math.abs(b.area - area) < Math.abs(a.area - area) ? b : a
      );
      const xOhmKm = phase === 'dc' ? 0 : nearestRow.reactanceOhmKm * (profile.defaultFreqHz / 50);
      const sinPhi = Math.sqrt(Math.max(0, 1 - pf * pf));
      const factor = phase === '3ph' ? Math.sqrt(3) : 2;
      const iPerRun = I / runs;

      const vdV = (factor * iPerRun * L * (rOhmKm * pf + xOhmKm * sinPhi)) / 1000;
      const vdPct = (vdV / V) * 100;
      const endV = Math.max(0, V - vdV);
      const zOhmKm = Math.hypot(rOhmKm, xOhmKm);
      const lossW = (phase === '3ph' ? 3 : 2) * iPerRun * iPerRun * ((rOhmKm * L) / 1000) * runs;
      const annualKwhLoss = (lossW / 1000) * 8760 * 0.5;
      const maxLenM = ((limitPct / 100) * V * 1000) / (factor * iPerRun * (rOhmKm * pf + xOhmKm * sinPhi));

      const status = vdPct <= limitPct ? 'ok' : vdPct <= limitPct * 1.25 ? 'warning' : 'danger';

      return {
        outputs: [
          { labelEn: 'Voltage Drop (V)', value: fNum(vdV, 2), unit: 'V', primary: true, status },
          { labelEn: 'Voltage Drop (%)', value: fNum(vdPct, 2), unit: '%', primary: true, status },
          { labelEn: 'Receiving-End Voltage', value: fNum(endV, 2), unit: 'V' },
          { labelEn: 'Total Power Loss', value: fNum(lossW, 2), unit: 'W' },
          { labelEn: 'Resistance (R)', value: fNum(rOhmKm, 4), unit: 'Ω/km' },
          { labelEn: 'Reactance (X)', value: fNum(xOhmKm, 4), unit: 'Ω/km' },
          { labelEn: 'Impedance (Z)', value: fNum(zOhmKm, 4), unit: 'Ω/km' },
          { labelEn: 'Max Length @ Limit', value: fNum(maxLenM, 1), unit: 'm' },
          { labelEn: 'Est. Loss @ 50% Duty', value: fNum(annualKwhLoss, 0), unit: 'kWh/yr' },
        ],
        formulaSummary: `ΔV = ${phase === '3ph' ? '√3' : '2'} × (I/n) × L × (R·cosφ + X·sinφ) / 1000`,
        steps: [
          {
            title: 'Conductor Resistance at Temp',
            formula: 'R_T = (ρ20 × (1 + α(T − 20)) / A) × 1000',
            substitution: `${mat}, T=${temp}°C, A=${area} mm²`,
            result: `${fNum(rOhmKm, 4)} Ω/km`,
          },
          {
            title: 'Voltage Drop',
            formula: 'ΔV = k × (I/n) × L × (R·cosφ + X·sinφ) / 1000',
            substitution: `${fNum(factor, 3)} × ${fNum(iPerRun, 2)} × ${L} × (${fNum(rOhmKm, 3)}×${pf} + ${fNum(xOhmKm, 3)}×${fNum(sinPhi, 3)}) / 1000`,
            result: `${fNum(vdV, 2)} V (${fNum(vdPct, 2)}%)`,
          },
        ],
        interpretation:
          vdPct <= limitPct
            ? `Acceptable voltage drop (${fNum(vdPct, 2)}% ≤ ${limitPct}%). Receiving voltage is ${fNum(endV, 2)} V.`
            : `Excessive voltage drop (${fNum(vdPct, 2)}% > ${limitPct}%). Upgrade cable size or reduce run length below ${fNum(maxLenM, 1)} m.`,
        assumptions: [
          'Steady-state sinusoidal current; inductive reactance approximated from IEC cable spacing.',
          'Annual loss estimate assumes 50% average load factor.',
        ],
        limitations: ['Does not include motor starting transient voltage dip.'],
        warnings: vdPct > limitPct ? [`Exceeds ${limitPct}% voltage drop limit.`] : [],
        standardRefs: [{ code: 'IEC 60364-5-52', clause: 'Section 525' }, { code: 'BS 7671', clause: 'Appendix 4' }],
        requiresProVerification: false,
        status,
      };
    },
  },
  {
    id: 'cable_derating_ampacity',
    category: 'cable',
    titleEn: 'Cable Ampacity & Derating Factors',
    titleBn: 'কেবল অ্যাম্পাসিটি ও ডিরেটিং ফ্যাক্টর',
    subtitleEn: 'Ambient temperature correction, grouping factor & net safe current rating',
    keywords: ['ampacity', 'derating', 'grouping', 'ambient temperature', 'correction factor', 'soil'],
    phaseSupport: 'both',
    standardRefs: [{ code: 'IEC 60364-5-52', clause: 'Tables B.52.14–B.52.17' }, { code: 'BNBC 2020' }],
    fields: [
      { key: 'baseAmp', labelEn: 'Base Cable Ampacity (Iz,0)', type: 'number', unit: 'A', defaultValue: 168, min: 1, step: 'any' },
      {
        key: 'insulation',
        labelEn: 'Insulation Rating',
        type: 'select',
        defaultValue: 'xlpe',
        options: [
          { value: 'xlpe', labelEn: 'XLPE (90 °C)' },
          { value: 'pvc', labelEn: 'PVC (70 °C)' },
        ],
      },
      {
        key: 'installation',
        labelEn: 'Installation Method',
        type: 'select',
        defaultValue: 'tray',
        options: [
          { value: 'tray', labelEn: 'Cable Tray' },
          { value: 'clipped', labelEn: 'Clipped Direct' },
          { value: 'conduit', labelEn: 'Conduit / Trunking' },
          { value: 'underground', labelEn: 'Buried Underground' },
          { value: 'overhead', labelEn: 'Free Air / Overhead' },
        ],
      },
      { key: 'ambientC', labelEn: 'Ambient / Soil Temp', type: 'number', unit: '°C', defaultValue: 40, min: -10, max: 85, step: 1 },
      { key: 'circuits', labelEn: 'Grouped Circuits', type: 'number', defaultValue: 3, min: 1, max: 20, step: 1 },
      { key: 'soilFactor', labelEn: 'Soil Thermal Factor (Cs)', type: 'number', defaultValue: 1.0, min: 0.5, max: 1.3, step: 0.05 },
      { key: 'thermalInsFactor', labelEn: 'Thermal Insulation Factor (Ci)', type: 'number', defaultValue: 1.0, min: 0.5, max: 1.0, step: 0.05 },
    ],
    compute: (inputs) => {
      const base = nVal(inputs, 'baseAmp', 0);
      const ins = sVal(inputs, 'insulation', 'xlpe') as 'pvc' | 'xlpe';
      const inst = sVal(inputs, 'installation', 'tray');
      const amb = nVal(inputs, 'ambientC', 40);
      const grp = Math.max(1, Math.round(nVal(inputs, 'circuits', 1)));
      const cs = nVal(inputs, 'soilFactor', 1);
      const ci = nVal(inputs, 'thermalInsFactor', 1);

      if (base <= 0) return errResult('Base ampacity must be positive.');
      const ca = getAmbientFactor(amb, ins, inst === 'underground');
      const cg = getGroupingFactor(grp, inst);
      const kInst = getInstallationFactor(inst);
      const soilEff = inst === 'underground' ? cs : 1;
      const kTotal = ca * cg * kInst * soilEff * ci;
      const izNet = base * kTotal;

      return {
        outputs: [
          { labelEn: 'Net Derated Ampacity (Iz)', value: fNum(izNet, 1), unit: 'A', primary: true, status: kTotal < 0.55 ? 'warning' : 'ok' },
          { labelEn: 'Combined Factor (k)', value: fNum(kTotal, 3), primary: true },
          { labelEn: 'Temp Correction (Ca)', value: fNum(ca, 3) },
          { labelEn: 'Grouping Factor (Cg)', value: fNum(cg, 3) },
          { labelEn: 'Installation Factor', value: fNum(kInst, 3) },
          { labelEn: 'Soil / Thermal Factor', value: fNum(soilEff * ci, 3) },
        ],
        formulaSummary: 'Iz = Iz,0 × Ca × Cg × Kinst × Cs × Ci',
        steps: [
          {
            title: 'Ambient Correction',
            formula: 'Ca = √((Tmax − Tamb) / (Tmax − Tref))',
            substitution: `Tmax=${ins === 'xlpe' ? 90 : 70}°C, Tamb=${amb}°C, Tref=${inst === 'underground' ? 20 : 30}°C`,
            result: fNum(ca, 3),
          },
          {
            title: 'Net Derated Capacity',
            formula: 'Iz = Iz,0 × k_total',
            substitution: `${base} × ${fNum(kTotal, 3)}`,
            result: `${fNum(izNet, 1)} A`,
          },
        ],
        interpretation: `Cable retains ${fNum(kTotal * 100, 1)}% of its reference rating (${fNum(izNet, 1)} A safe continuous load).`,
        assumptions: ['Touching single-layer grouping factors applied.'],
        limitations: ['If cables are enclosed in thermal insulation > 0.5 m, manufacturer derating applies.'],
        warnings: kTotal < 0.55 ? ['Heavy derating (<55%). Consider spacing cables or separating trays.'] : [],
        standardRefs: [{ code: 'IEC 60364-5-52', clause: 'Annex B' }],
        requiresProVerification: true,
        status: kTotal === 0 ? 'danger' : kTotal < 0.55 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'cable_short_circuit',
    category: 'cable',
    titleEn: 'Cable Short-Circuit Withstand (I²t)',
    titleBn: 'কেবল শর্ট-সার্কিট সহনশীলতা',
    subtitleEn: 'Adiabatic minimum cross-section & max fault current rating for given clearing time',
    keywords: ['short circuit', 'withstand', 'adiabatic', 'i2t', 'fault', 'k factor'],
    phaseSupport: 'both',
    standardRefs: [{ code: 'IEC 60364-4-43', clause: '434.5.2' }, { code: 'IEC 60949' }],
    requiresProVerification: true,
    fields: [
      { key: 'areaMm2', labelEn: 'Cable Cross-Section (S)', type: 'number', unit: 'mm²', defaultValue: 95, min: 0.5, step: 'any' },
      { key: 'faultKa', labelEn: 'Prospective Fault Current (Isc)', type: 'number', unit: 'kA', defaultValue: 25, min: 0.1, step: 'any' },
      { key: 'timeS', labelEn: 'Clearing Time (t)', type: 'number', unit: 's', defaultValue: 0.1, min: 0.005, max: 5, step: 0.01 },
      {
        key: 'material',
        labelEn: 'Conductor Material',
        type: 'select',
        defaultValue: 'copper',
        options: [
          { value: 'copper', labelEn: 'Copper (Cu)' },
          { value: 'aluminium', labelEn: 'Aluminium (Al)' },
        ],
      },
      {
        key: 'insulation',
        labelEn: 'Insulation',
        type: 'select',
        defaultValue: 'xlpe',
        options: [
          { value: 'xlpe', labelEn: 'XLPE (k=143 Cu / 94 Al)' },
          { value: 'pvc', labelEn: 'PVC (k=115 Cu / 76 Al)' },
        ],
      },
    ],
    compute: (inputs) => {
      const S = nVal(inputs, 'areaMm2', 0);
      const iscKa = nVal(inputs, 'faultKa', 0);
      const t = nVal(inputs, 'timeS', 0);
      const mat = sVal(inputs, 'material', 'copper');
      const ins = sVal(inputs, 'insulation', 'xlpe');
      if (S <= 0 || iscKa <= 0 || t <= 0) return errResult('Area, fault current, and time must be > 0.');
      const k = ADIABATIC_K[`${mat}_${ins}` as keyof typeof ADIABATIC_K];
      const minS = (iscKa * 1000 * Math.sqrt(t)) / k;
      const maxIscKa = (k * S) / Math.sqrt(t) / 1000;
      const i2tCable = (k * S) ** 2;
      const i2tFault = (iscKa * 1000) ** 2 * t;
      const pass = S >= minS;

      return {
        outputs: [
          { labelEn: 'Check Status', value: pass ? 'PASS' : 'FAIL — UNDERSIZED', primary: true, status: pass ? 'ok' : 'danger' },
          { labelEn: 'Min Required Area', value: fNum(minS, 2), unit: 'mm²', primary: true },
          { labelEn: 'Max Allowable Fault (t)', value: fNum(maxIscKa, 2), unit: 'kA' },
          { labelEn: 'Cable Thermal Limit (k²S²)', value: fNum(i2tCable / 1e6, 2), unit: 'MA²s' },
          { labelEn: 'Fault Energy (I²t)', value: fNum(i2tFault / 1e6, 2), unit: 'MA²s' },
          { labelEn: 'Adiabatic Factor (k)', value: String(k) },
        ],
        formulaSummary: 'k²S² ≥ I²t  →  S_min = (I × √t) / k',
        steps: [
          {
            title: 'Minimum Area Check',
            formula: 'S_min = (Isc × √t) / k',
            substitution: `(${iscKa * 1000} × √${t}) / ${k}`,
            result: `${fNum(minS, 2)} mm² vs actual ${S} mm²`,
          },
        ],
        interpretation: pass
          ? `${S} mm² withstands ${iscKa} kA for ${t} s with margin (${fNum((maxIscKa / iscKa) * 100, 0)}% capacity).`
          : `${S} mm² is undersized for ${iscKa} kA @ ${t} s. Increase to ≥ ${fNum(minS, 1)} mm² or clear fault faster.`,
        assumptions: ['Adiabatic heating valid for fault clearing times t ≤ 5 s.'],
        limitations: ['Non-adiabatic heat dissipation ignored for t > 5 s.'],
        warnings: pass ? [] : ['Cable insulation may overheat and fail during a bolted fault!'],
        standardRefs: [{ code: 'IEC 60364-4-43', clause: '434.5.2' }],
        requiresProVerification: true,
        status: pass ? 'ok' : 'danger',
      };
    },
  },
  {
    id: 'cable_tray_conduit_fill',
    category: 'cable',
    titleEn: 'Conduit Fill & Cable Tray Capacity',
    titleBn: 'কনডুইট ফিল ও কেবল ট্রে ক্যাপাসিটি',
    subtitleEn: 'Check conduit % fill (NEC Ch. 9 / IEC) and minimum perforated tray width',
    keywords: ['conduit fill', 'tray capacity', 'cable tray', 'gland', 'od', 'diameter'],
    phaseSupport: 'general',
    standardRefs: [{ code: 'NEC / NFPA 70', clause: 'Chapter 9, Table 1' }, { code: 'IEC 61537' }],
    fields: [
      { key: 'cableOdMm', labelEn: 'Cable Outer Diameter (OD)', type: 'number', unit: 'mm', defaultValue: 24, min: 2, step: 'any' },
      { key: 'cableCount', labelEn: 'Number of Cables', type: 'number', defaultValue: 6, min: 1, max: 100, step: 1 },
      { key: 'conduitIdMm', labelEn: 'Conduit Inner Diameter', type: 'number', unit: 'mm', defaultValue: 100, min: 10, step: 'any' },
      { key: 'spacingMm', labelEn: 'Tray Spacing Multiplier (1 = touching, 2 = 1×OD)', type: 'number', defaultValue: 1.0, min: 1, max: 3, step: 0.25 },
      { key: 'sparePct', labelEn: 'Tray Spare Capacity', type: 'number', unit: '%', defaultValue: 25, min: 0, max: 60, step: 5 },
    ],
    compute: (inputs) => {
      const od = nVal(inputs, 'cableOdMm', 0);
      const count = Math.max(1, Math.round(nVal(inputs, 'cableCount', 1)));
      const cid = nVal(inputs, 'conduitIdMm', 0);
      const sp = Math.max(1, nVal(inputs, 'spacingMm', 1));
      const spare = Math.max(0, Math.min(60, nVal(inputs, 'sparePct', 25)));
      if (od <= 0 || cid <= 0) return errResult('Cable OD and conduit ID must be > 0.');

      const cableArea = Math.PI * (od / 2) ** 2;
      const totalCableArea = cableArea * count;
      const conduitArea = Math.PI * (cid / 2) ** 2;
      const fillPct = (totalCableArea / conduitArea) * 100;
      const maxFillLimit = count === 1 ? 53 : count === 2 ? 31 : 40;
      const minConduitId = Math.sqrt((totalCableArea / (maxFillLimit / 100)) * 4 / Math.PI);
      const rawTrayW = count * od * sp;
      const reqTrayW = rawTrayW * (1 + spare / 100);
      const stdTrays = [50, 75, 100, 150, 200, 250, 300, 400, 450, 500, 600, 750, 900];
      const recTray = stdTrays.find((w) => w >= reqTrayW) ?? Math.ceil(reqTrayW / 50) * 50;
      // Indicative gland size
      const glandStd = [
        { max: 14, label: 'M20 (PG13.5)' },
        { max: 18, label: 'M25 (PG16)' },
        { max: 25, label: 'M32 (PG21)' },
        { max: 32, label: 'M40 (PG29)' },
        { max: 38, label: 'M50 (PG36)' },
        { max: 44, label: 'M63 (PG42)' },
        { max: 58, label: 'M75' },
      ];
      const gland = glandStd.find((g) => od <= g.max)?.label ?? 'M90+ / Custom';
      const ok = fillPct <= maxFillLimit;

      return {
        outputs: [
          { labelEn: 'Conduit Fill Ratio', value: fNum(fillPct, 1), unit: '%', primary: true, status: ok ? 'ok' : 'danger' },
          { labelEn: 'Recommended Tray Width', value: String(recTray), unit: 'mm', primary: true },
          { labelEn: 'Max Allowed Fill', value: String(maxFillLimit), unit: '%' },
          { labelEn: 'Min Conduit ID', value: fNum(minConduitId, 1), unit: 'mm' },
          { labelEn: 'Indicative Cable Gland', value: gland },
          { labelEn: 'Total Cable Area', value: fNum(totalCableArea, 0), unit: 'mm²' },
        ],
        formulaSummary: 'Fill% = (n × πd²/4) / (πD²/4) × 100 · Tray W = n × OD × spacing × (1 + spare%)',
        steps: [
          {
            title: 'Conduit Fill',
            formula: 'Fill% = (n × d² / D²) × 100',
            substitution: `(${count} × ${od}² / ${cid}²) × 100`,
            result: `${fNum(fillPct, 1)}% (limit ${maxFillLimit}%)`,
          },
          {
            title: 'Tray Width (Single Layer)',
            formula: 'W = n × OD × spacing × (1 + spare/100)',
            substitution: `${count} × ${od} × ${sp} × ${1 + spare / 100}`,
            result: `${fNum(reqTrayW, 0)} mm → next std ${recTray} mm`,
          },
        ],
        interpretation: ok
          ? `Conduit fill passes (${fNum(fillPct, 1)}% ≤ ${maxFillLimit}%). Single-layer tray width: ${recTray} mm.`
          : `Conduit is overfilled (${fNum(fillPct, 1)}% > ${maxFillLimit}%). Use conduit ID ≥ ${fNum(minConduitId, 1)} mm.`,
        assumptions: ['NEC Ch. 9 Table 1 fill limits: 53% (1 cable), 31% (2 cables), 40% (≥3 cables).'],
        limitations: ['Cable gland metric thread size depends on exact armour clamping range (verify datasheet).'],
        warnings: ok ? [] : ['Overfilled conduit causes heat buildup and pulling damage.'],
        standardRefs: [{ code: 'NEC / NFPA 70', clause: 'Ch. 9 Table 1' }],
        requiresProVerification: false,
        status: ok ? 'ok' : 'danger',
      };
    },
  },
  {
    id: 'cable_ir_temp_correction',
    category: 'cable',
    titleEn: 'Insulation Resistance (IR) Temp Correction',
    titleBn: 'ইনসুলেশন রেজিস্ট্যান্স তাপমাত্রা সংশোধন',
    subtitleEn: 'Correct measured Megger IR (MΩ) to standard 20 °C / 40 °C reference (IEEE 43)',
    keywords: ['insulation resistance', 'ir', 'megger', 'ieee 43', 'polarization'],
    phaseSupport: 'general',
    standardRefs: [{ code: 'IEEE 43', edition: '2013', note: 'Testing Insulation Resistance' }],
    fields: [
      { key: 'measuredIrMohm', labelEn: 'Measured IR (at T)', type: 'number', unit: 'MΩ', defaultValue: 180, min: 0.01, step: 'any' },
      { key: 'measuredTempC', labelEn: 'Measured Temperature (T)', type: 'number', unit: '°C', defaultValue: 35, min: -10, max: 90, step: 1 },
      { key: 'refTempC', labelEn: 'Reference Temperature', type: 'number', unit: '°C', defaultValue: 20, min: 0, max: 60, step: 1 },
      { key: 'voltageKv', labelEn: 'System Rated Voltage', type: 'number', unit: 'kV', defaultValue: 0.4, min: 0.1, step: 'any' },
    ],
    compute: (inputs) => {
      const rT = nVal(inputs, 'measuredIrMohm', 0);
      const t = nVal(inputs, 'measuredTempC', 20);
      const tRef = nVal(inputs, 'refTempC', 20);
      const kv = nVal(inputs, 'voltageKv', 0.4);
      if (rT <= 0) return errResult('Measured IR must be greater than zero.');
      // IEEE 43 halving-per-10°C rule: Kt = 0.5^((Tref - T)/10) => R_ref = R_T * 2^((T - Tref)/10)
      const factor = Math.pow(2, (t - tRef) / 10);
      const rRef = rT * factor;
      const minRule = Math.max(1, kv + 1); // Simple indicative 1 MΩ/kV + 1 MΩ
      const status = rRef >= minRule * 10 ? 'ok' : rRef >= minRule ? 'warning' : 'danger';

      return {
        outputs: [
          { labelEn: `Corrected IR @ ${tRef} °C`, value: fNum(rRef, 2), unit: 'MΩ', primary: true, status },
          { labelEn: 'Temperature Multiplier', value: fNum(factor, 3) },
          { labelEn: 'Minimum Rule-of-Thumb', value: fNum(minRule, 2), unit: 'MΩ' },
          { labelEn: 'Condition', value: status === 'ok' ? 'Good' : status === 'warning' ? 'Marginal — Monitor' : 'Low — Inspect/Dry' },
        ],
        formulaSummary: 'IR_ref = IR_meas × 2^((T_meas − T_ref) / 10)',
        steps: [
          {
            title: 'Temperature Correction Factor',
            formula: 'kT = 2^((T − Tref) / 10)',
            substitution: `2^((${t} − ${tRef}) / 10)`,
            result: fNum(factor, 3),
          },
          {
            title: 'Corrected Resistance',
            formula: 'IR_ref = IR_meas × kT',
            substitution: `${rT} × ${fNum(factor, 3)}`,
            result: `${fNum(rRef, 2)} MΩ`,
          },
        ],
        interpretation: `At ${tRef} °C reference, insulation resistance is ${fNum(rRef, 2)} MΩ.`,
        assumptions: ['Uses approximate 2× change per 10 °C rule (valid for many organic insulations).'],
        limitations: ['Compare against historical trend & manufacturer factory test IR values.'],
        warnings: status === 'danger' ? ['Critically low IR. Check for moisture, damaged sheath, or termination tracking.'] : [],
        standardRefs: [{ code: 'IEEE 43', edition: '2013' }],
        requiresProVerification: true,
        status,
      };
    },
  },
];
