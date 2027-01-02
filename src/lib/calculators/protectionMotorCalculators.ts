import {
  STANDARD_BREAKER_RATINGS_A,
  STANDARD_FUSE_RATINGS_A,
  errResult,
  fNum,
  nVal,
  nextStandardRating,
  sVal,
} from './standards';
import type { CalcDefinition } from './types';

export const PROTECTION_MOTOR_CALCULATORS: CalcDefinition[] = [
  // ─── Category E: Breaker & Protection ───
  {
    id: 'breaker_selector',
    category: 'protection',
    titleEn: 'Circuit Breaker & Fuse Selector (MCB/MCCB/ACB/VCB)',
    titleBn: 'ব্রেকার ও ফিউজ সিলেক্টর (MCB/MCCB/ACB)',
    subtitleEn: 'Check Ib ≤ In ≤ Iz, breaking/making capacity, trip curve & overload relay setting',
    keywords: ['mcb', 'mccb', 'acb', 'vcb', 'fuse', 'breaking capacity', 'making capacity', 'overload', 'selectivity'],
    phaseSupport: 'both',
    standardRefs: [{ code: 'IEC 60898-1' }, { code: 'IEC 60947-2' }, { code: 'BNBC 2020' }],
    requiresProVerification: true,
    fields: [
      { key: 'loadA', labelEn: 'Design Load Current (Ib)', type: 'number', unit: 'A', defaultValue: 92, min: 0.5, step: 'any' },
      { key: 'cableIzA', labelEn: 'Cable Derated Capacity (Iz)', type: 'number', unit: 'A', defaultValue: 135, min: 0, step: 'any' },
      { key: 'faultKa', labelEn: 'Prospective Fault Current', type: 'number', unit: 'kA', defaultValue: 18, min: 0, step: 0.5 },
      { key: 'voltageV', labelEn: 'System Voltage', type: 'number', unit: 'V', defaultValue: 400, min: 100, step: 'any' },
      {
        key: 'loadType',
        labelEn: 'Load Character',
        type: 'select',
        defaultValue: 'general',
        options: [
          { value: 'resistive', labelEn: 'Resistive / Lighting (Curve B)' },
          { value: 'general', labelEn: 'General / Inductive (Curve C)' },
          { value: 'motor', labelEn: 'Motor / High Inrush (Curve D / MA)' },
        ],
      },
      { key: 'safetyFactor', labelEn: 'Continuous Duty Factor', type: 'number', defaultValue: 1.25, min: 1.0, max: 1.5, step: 0.05 },
    ],
    compute: (inputs) => {
      const ib = nVal(inputs, 'loadA', 0);
      const iz = nVal(inputs, 'cableIzA', 0);
      const faultKa = Math.max(0, nVal(inputs, 'faultKa', 0));
      const V = nVal(inputs, 'voltageV', 400);
      const loadType = sVal(inputs, 'loadType', 'general');
      const sf = Math.max(1, nVal(inputs, 'safetyFactor', 1.25));
      if (ib <= 0 || V <= 0) return errResult('Load current and voltage must be positive.');

      const minIn = ib * sf;
      const recIn = nextStandardRating(minIn, STANDARD_BREAKER_RATINGS_A);
      const recFuse = nextStandardRating(minIn, STANDARD_FUSE_RATINGS_A);
      const deviceType =
        V > 1000
          ? 'VCB / SF6 CB (MV)'
          : recIn <= 63 && faultKa <= 10
            ? 'MCB (IEC 60898)'
            : recIn <= 800
              ? 'MCCB (IEC 60947-2)'
              : 'ACB (IEC 60947-2)';
      const curve = loadType === 'resistive' ? 'Curve B (3–5×In)' : loadType === 'motor' ? 'Curve D (10–20×In) / Motor Mag.' : 'Curve C (5–10×In)';
      const stdIcu = [6, 10, 16, 25, 36, 50, 65, 70, 85, 100];
      const recIcuKa = nextStandardRating(Math.max(faultKa * 1.1, 6), stdIcu);
      const makingIcmKa = recIcuKa * (recIcuKa >= 50 ? 2.2 : recIcuKa >= 20 ? 2.1 : 1.7);
      const cableOk = iz <= 0 || (ib <= recIn && recIn <= iz);

      return {
        outputs: [
          { labelEn: 'Recommended Rating (In)', value: `${recIn}`, unit: 'A', primary: true, status: cableOk ? 'ok' : 'danger' },
          { labelEn: 'Suggested Device Type', value: deviceType, primary: true },
          { labelEn: 'Min Breaking Cap (Icu)', value: `${recIcuKa}`, unit: 'kA' },
          { labelEn: 'Required Making Cap (Icm)', value: fNum(makingIcmKa, 1), unit: 'kA' },
          { labelEn: 'Trip Curve', value: curve },
          { labelEn: 'Alt. Fuse Rating (gG)', value: `${recFuse}`, unit: 'A' },
          { labelEn: 'Ib ≤ In ≤ Iz Check', value: iz > 0 ? (cableOk ? 'PASS' : 'FAIL — Upsize Cable') : 'Cable Iz Not Set', status: cableOk ? 'ok' : 'danger' },
        ],
        formulaSummary: 'Ib ≤ In ≤ Iz · Icu ≥ Isc · Icm = n × Icu (IEC 60947-2 Table 2)',
        steps: [
          {
            title: 'Thermal Sizing',
            formula: 'In ≥ Ib × Factor',
            substitution: `${ib} × ${sf} = ${fNum(minIn, 1)} A`,
            result: `Next standard rating: ${recIn} A`,
          },
          {
            title: 'Short-Circuit Rating',
            formula: 'Icu ≥ Isc × 1.1',
            substitution: `${faultKa} × 1.1 = ${fNum(faultKa * 1.1, 1)} kA`,
            result: `Select ≥ ${recIcuKa} kA (Icm ≈ ${fNum(makingIcmKa, 1)} kA)`,
          },
        ],
        interpretation: `Select ${recIn} A ${deviceType}, ${recIcuKa} kA Icu, ${curve}.`,
        assumptions: ['Ambient temp ~40 °C MCCB / 30 °C MCB reference calibration.'],
        limitations: ['Full discrimination/selectivity requires overlapping time-current curves from manufacturer.'],
        warnings: cableOk ? [] : [`Breaker In (${recIn} A) exceeds cable Iz (${iz} A)! Upsize cable or adjust trip setting.`],
        standardRefs: [{ code: 'IEC 60898-1' }, { code: 'IEC 60947-2' }],
        requiresProVerification: true,
        status: cableOk ? 'ok' : 'danger',
      };
    },
  },
  {
    id: 'idmt_relay_curve',
    category: 'protection',
    titleEn: 'Overcurrent Relay IDMT Trip Time (IEC 60255)',
    titleBn: 'ওভারকারেন্ট রিলে IDMT ট্রিপ টাইম',
    subtitleEn: 'Calculate relay operating time for SI, VI, EI & LTI curves plus earth-fault check',
    keywords: ['relay setting', 'idmt', 'iec 60255', 'overcurrent', 'earth fault', 'tms', 'pickup'],
    phaseSupport: '3ph',
    standardRefs: [{ code: 'IEC 60255-151', edition: 'Ed. 1.0' }],
    requiresProVerification: true,
    fields: [
      {
        key: 'curve',
        labelEn: 'IEC Curve Type',
        type: 'select',
        defaultValue: 'SI',
        options: [
          { value: 'SI', labelEn: 'Standard Inverse (SI)' },
          { value: 'VI', labelEn: 'Very Inverse (VI)' },
          { value: 'EI', labelEn: 'Extremely Inverse (EI)' },
          { value: 'LTI', labelEn: 'Long Time Inverse (LTI)' },
        ],
      },
      { key: 'faultA', labelEn: 'Fault Current (If)', type: 'number', unit: 'A', defaultValue: 2500, min: 1, step: 'any' },
      { key: 'ctPriA', labelEn: 'CT Primary Rating', type: 'number', unit: 'A', defaultValue: 400, min: 5, step: 'any' },
      { key: 'plugSettingPct', labelEn: 'Pickup / Plug Setting (Is)', type: 'number', unit: '% of CT', defaultValue: 100, min: 10, max: 250, step: 5 },
      { key: 'tms', labelEn: 'Time Multiplier Setting (TMS)', type: 'number', defaultValue: 0.25, min: 0.025, max: 2, step: 0.025 },
    ],
    compute: (inputs) => {
      const curve = sVal(inputs, 'curve', 'SI');
      const If = nVal(inputs, 'faultA', 0);
      const ct = nVal(inputs, 'ctPriA', 400);
      const ps = nVal(inputs, 'plugSettingPct', 100) / 100;
      const tms = nVal(inputs, 'tms', 0.25);

      if (If <= 0 || ct <= 0 || ps <= 0 || tms <= 0) return errResult('All inputs must be greater than zero.');
      const isA = ct * ps;
      const psm = If / isA;
      if (psm <= 1.0001) {
        return errResult(`Fault current (${If} A) is at or below pickup (${fNum(isA, 1)} A). Relay will NOT trip (PSM = ${fNum(psm, 2)}).`, 't = TMS × k / (M^α − 1)');
      }

      const params: Record<string, { k: number; alpha: number }> = {
        SI: { k: 0.14, alpha: 0.02 },
        VI: { k: 13.5, alpha: 1 },
        EI: { k: 80, alpha: 2 },
        LTI: { k: 120, alpha: 1 },
      };
      const { k, alpha } = params[curve] ?? params.SI;
      const tripTimeS = (tms * k) / (Math.pow(psm, alpha) - 1);

      return {
        outputs: [
          { labelEn: 'Operating Trip Time (t)', value: fNum(tripTimeS, 3), unit: 's', primary: true, status: tripTimeS > 3 ? 'warning' : 'ok' },
          { labelEn: 'Plug Setting Multiplier (M)', value: fNum(psm, 2), unit: '×Is', primary: true },
          { labelEn: 'Pickup Current (Is)', value: fNum(isA, 1), unit: 'A' },
          { labelEn: 'Curve Constants', value: `k=${k}, α=${alpha}` },
        ],
        formulaSummary: 't = TMS × k / ((If / Is)^α − 1)',
        steps: [
          {
            title: 'Pickup & PSM',
            formula: 'M = If / (CT_pri × PS)',
            substitution: `${If} / (${ct} × ${ps})`,
            result: `M = ${fNum(psm, 2)}`,
          },
          {
            title: `Trip Time (${curve})`,
            formula: `t = ${tms} × ${k} / (M^${alpha} − 1)`,
            substitution: `${tms} × ${k} / (${fNum(psm, 2)}^${alpha} − 1)`,
            result: `${fNum(tripTimeS, 3)} s`,
          },
        ],
        interpretation: `For a ${If} A fault (${fNum(psm, 2)}× pickup), the ${curve} relay trips in ${fNum(tripTimeS, 3)} s.`,
        assumptions: ['Ideal IEC 60255 curve excluding CB mechanical opening time (~40–80 ms).'],
        limitations: ['Maintain ≥ 0.25–0.35 s grading margin between upstream & downstream relays.'],
        warnings: tripTimeS > 3 ? ['Slow clearing time (>3 s) — verify cable/busbar thermal withstand & arc flash energy.'] : [],
        standardRefs: [{ code: 'IEC 60255-151' }],
        requiresProVerification: true,
        status: tripTimeS > 3 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'rccb_rcbo_spd_selector',
    category: 'protection',
    titleEn: 'RCCB / RCD / RCBO & SPD Selection Guide',
    titleBn: 'RCCB/RCD/RCBO ও SPD নির্বাচন',
    subtitleEn: 'Earth leakage sensitivity, type (AC/A/F/B) & surge protection class (IEC 61643)',
    keywords: ['rccb', 'rcd', 'rcbo', 'earth leakage', 'spd', 'surge protection', 'iec 61643'],
    phaseSupport: 'both',
    standardRefs: [{ code: 'IEC 61008' }, { code: 'IEC 61009' }, { code: 'IEC 61643-11' }],
    fields: [
      { key: 'loadA', labelEn: 'Circuit Load Current', type: 'number', unit: 'A', defaultValue: 32, min: 1, step: 'any' },
      {
        key: 'application',
        labelEn: 'Application Type',
        type: 'select',
        defaultValue: 'socket',
        options: [
          { value: 'socket', labelEn: 'Sockets / Human Contact Protection' },
          { value: 'wet', labelEn: 'Wet / Pool / Outdoor' },
          { value: 'fire', labelEn: 'Sub-main Fire Protection' },
          { value: 'vfd', labelEn: 'VFD / Inverter / EV Charger' },
        ],
      },
      {
        key: 'earthing',
        labelEn: 'Building LPS / Incoming Risk',
        type: 'select',
        defaultValue: 'urban_lps',
        options: [
          { value: 'urban_lps', labelEn: 'Main DB w/ External LPS (Type 1+2)' },
          { value: 'urban_no_lps', labelEn: 'Main DB without LPS (Type 2)' },
          { value: 'sub_db', labelEn: 'Sub-DB / Sensitive IT (Type 2+3)' },
        ],
      },
    ],
    compute: (inputs) => {
      const ib = nVal(inputs, 'loadA', 32);
      const app = sVal(inputs, 'application', 'socket');
      const spdCase = sVal(inputs, 'earthing', 'urban_lps');
      if (ib <= 0) return errResult('Load current must be positive.');

      const rcdRating = nextStandardRating(ib, [16, 25, 40, 63, 80, 100, 125]);
      const sensitivity = app === 'wet' ? '10–30 mA' : app === 'fire' ? '100–300 mA (S-type)' : '30 mA';
      const rcdType = app === 'vfd' ? 'Type B (or Type F w/ manufacturer OK)' : app === 'socket' ? 'Type A' : 'Type A / AC';
      const spdClass = spdCase === 'urban_lps' ? 'Type 1+2 Combined (Iimp ≥ 12.5 kA, In 20–40 kA)' : spdCase === 'urban_no_lps' ? 'Type 2 (In 20 kA, Imax 40 kA)' : 'Type 2+3 (Up ≤ 1.2 kV)';

      return {
        outputs: [
          { labelEn: 'Min RCCB/RCBO Current', value: `${rcdRating}`, unit: 'A', primary: true },
          { labelEn: 'Residual Sensitivity (IΔn)', value: sensitivity, primary: true },
          { labelEn: 'Recommended RCD Type', value: rcdType },
          { labelEn: 'Recommended SPD Class', value: spdClass },
          { labelEn: 'Max Standing Leakage', value: app === 'fire' ? '≤ 90 mA' : '≤ 9 mA (30% of IΔn)' },
        ],
        formulaSummary: 'I_standing_leakage ≤ 0.3 × IΔn · Up ≤ Uw × 0.8 (equipment impulse withstand)',
        steps: [
          {
            title: 'Current & Sensitivity Selection',
            formula: 'In_RCD ≥ Ib',
            substitution: `Ib = ${ib} A, App = ${app}`,
            result: `${rcdRating} A, ${sensitivity}, ${rcdType}`,
          },
        ],
        interpretation: `Use ${rcdRating} A, ${sensitivity} ${rcdType} RCCB/RCBO with ${spdClass} SPD.`,
        assumptions: ['Assumes TN-S / TT LV distribution with proper PE continuity.'],
        limitations: ['Install SPD backup MCB/fuse per SPD manufacturer coordination chart.'],
        warnings: app === 'vfd' ? ['Standard Type AC RCCB can be blinded by smooth DC leakage from VFDs/inverters!'] : [],
        standardRefs: [{ code: 'IEC 61008' }, { code: 'IEC 61643-11' }],
        requiresProVerification: true,
        status: 'ok',
      };
    },
  },

  // ─── Category F: Motor & Industrial Electrical ───
  {
    id: 'motor_flc_starter_vfd',
    category: 'motor',
    titleEn: 'Motor FLC, Starter, VFD, Slip & Torque (1Φ/3Φ)',
    titleBn: 'মোটর FLC, স্টার্টার, VFD, স্লিপ ও টর্ক',
    subtitleEn: 'Full-load & starting current, DOL / Star-Delta / Soft-Starter / VFD, RPM, slip, torque & cable',
    keywords: [
      'motor', 'flc', 'starting current', 'dol', 'star delta', 'soft starter', 'vfd',
      'slip', 'torque', 'rpm', 'efficiency', 'pump', 'fan', 'compressor',
    ],
    phaseSupport: 'both',
    standardRefs: [{ code: 'IEC 60034-1' }, { code: 'IEC 60947-4-1' }],
    requiresProVerification: true,
    fields: [
      {
        key: 'phase',
        labelEn: 'Motor Type',
        type: 'select',
        defaultValue: '3ph',
        options: [
          { value: '3ph', labelEn: '3-Phase Induction Motor' },
          { value: '1ph', labelEn: '1-Phase Induction Motor' },
        ],
      },
      { key: 'powerKw', labelEn: 'Shaft Rated Power', type: 'number', unit: 'kW', imperialUnit: 'HP', toImperial: (kw) => kw / 0.7457, fromImperial: (hp) => hp * 0.7457, defaultValue: 22, min: 0.1, step: 'any' },
      { key: 'voltageV', labelEn: 'Rated Voltage', type: 'number', unit: 'V', defaultValue: 400, min: 100, step: 'any' },
      { key: 'freqHz', labelEn: 'Frequency', type: 'number', unit: 'Hz', defaultValue: 50, min: 50, max: 60, step: 10 },
      { key: 'poles', labelEn: 'Number of Poles', type: 'select', defaultValue: '4', options: [
        { value: '2', labelEn: '2-Pole (~3000/3600 RPM)' },
        { value: '4', labelEn: '4-Pole (~1500/1800 RPM)' },
        { value: '6', labelEn: '6-Pole (~1000/1200 RPM)' },
        { value: '8', labelEn: '8-Pole (~750/900 RPM)' },
      ] },
      { key: 'actualRpm', labelEn: 'Nameplate Full-Load RPM', type: 'number', unit: 'RPM', defaultValue: 1465, min: 100, step: 5 },
      { key: 'effPct', labelEn: 'Efficiency (η)', type: 'number', unit: '%', defaultValue: 91.5, min: 30, max: 98, step: 0.5 },
      { key: 'pf', labelEn: 'Power Factor (cos φ)', type: 'number', defaultValue: 0.85, min: 0.3, max: 0.99, step: 0.01 },
      { key: 'startMult', labelEn: 'Locked-Rotor Multiplier (IL/In)', type: 'number', defaultValue: 6.5, min: 2, max: 10, step: 0.5 },
    ],
    compute: (inputs) => {
      const phase = sVal(inputs, 'phase', '3ph');
      const kw = nVal(inputs, 'powerKw', 0);
      const V = nVal(inputs, 'voltageV', 400);
      const f = nVal(inputs, 'freqHz', 50);
      const poles = Number(sVal(inputs, 'poles', '4'));
      const rpm = nVal(inputs, 'actualRpm', 1465);
      const effRaw = nVal(inputs, 'effPct', 91.5);
      const pfRaw = nVal(inputs, 'pf', 0.85);
      const mult = Math.max(2, nVal(inputs, 'startMult', 6.5));

      if (kw <= 0 || V <= 0 || rpm <= 0) return errResult('Power, voltage, and RPM must be positive.');
      if (effRaw <= 0 || effRaw > 100 || pfRaw <= 0 || pfRaw > 1) {
        return errResult('Efficiency must be between 1% and 100%, and power factor between 0.01 and 1.0.');
      }
      const eff = effRaw / 100;
      const pf = pfRaw;
      const inputKw = kw / eff;
      const flc =
        phase === '3ph'
          ? (inputKw * 1000) / (Math.sqrt(3) * V * pf)
          : (inputKw * 1000) / (V * pf);
      const iStartDol = flc * mult;
      const iStartStarDelta = iStartDol / 3;
      const syncRpm = (120 * f) / poles;
      const slipPct = syncRpm > rpm ? ((syncRpm - rpm) / syncRpm) * 100 : 0;
      const torqueNm = (9550 * kw) / rpm;
      const starterRec =
        phase === '1ph' || kw <= 7.5
          ? 'DOL Starter'
          : kw <= 37
            ? 'Star-Delta / Soft Starter'
            : 'Soft Starter / VFD';
      const vfdMinA = flc * 1.1; // heavy duty / variable torque safety
      const overloadSet = flc; // 1.0 × FLC on DOL (0.58 × FLC if inside delta loop)
      const capRunUf = phase === '1ph' ? (inputKw * 1000 * eff * 1000) / (2 * Math.PI * f * V * V) : 0;

      return {
        outputs: [
          { labelEn: 'Full-Load Current (FLC)', value: fNum(flc, 2), unit: 'A', primary: true },
          { labelEn: 'Rated Shaft Torque', value: fNum(torqueNm, 1), unit: 'N·m', primary: true },
          { labelEn: 'Recommended Starter', value: starterRec, primary: true },
          { labelEn: 'DOL Starting Current', value: fNum(iStartDol, 1), unit: 'A' },
          { labelEn: 'Star-Delta Start Current', value: fNum(iStartStarDelta, 1), unit: 'A' },
          { labelEn: 'Input Electrical Power', value: fNum(inputKw, 2), unit: 'kW' },
          { labelEn: 'Synchronous Speed', value: fNum(syncRpm, 0), unit: 'RPM' },
          { labelEn: 'Motor Slip (s)', value: fNum(slipPct, 2), unit: '%' },
          { labelEn: 'Overload Setting (DOL / Δ-loop)', value: `${fNum(overloadSet, 1)} A / ${fNum(overloadSet * 0.58, 1)} A` },
          { labelEn: 'Min VFD Output Rating', value: fNum(vfdMinA, 1), unit: 'A' },
          ...(phase === '1ph' ? [{ labelEn: 'Indicative Run Cap (1Φ)', value: fNum(capRunUf, 1), unit: 'µF' }] : []),
        ],
        formulaSummary: 'FLC = P/(√3·V·η·cosφ) · T = 9550·kW/RPM · Ns = 120f/P · s = (Ns−N)/Ns',
        steps: [
          {
            title: 'Full-Load Current',
            formula: phase === '3ph' ? 'I = (kW×1000) / (√3 × V × η × cosφ)' : 'I = (kW×1000) / (V × η × cosφ)',
            substitution: `${kw * 1000} / (${phase === '3ph' ? '1.732×' : ''}${V}×${eff}×${pf})`,
            result: `${fNum(flc, 2)} A`,
          },
          {
            title: 'Torque & Slip',
            formula: 'T = 9550 × kW / RPM · s = (Ns − N) / Ns',
            substitution: `T = 9550×${kw}/${rpm}, Ns = ${syncRpm}`,
            result: `${fNum(torqueNm, 1)} N·m, s = ${fNum(slipPct, 2)}%`,
          },
        ],
        interpretation: `${kw} kW (${fNum(kw / 0.7457, 1)} HP) motor draws ${fNum(flc, 2)} A FLC. Suggested starting method: ${starterRec}.`,
        assumptions: ['Star-Delta reduces starting current & torque to 1/3 of DOL.'],
        limitations: ['High-inertia loads (crushers/fans) may require heavy-duty VFD rating (150% overload).'],
        warnings: ['Always set motor overload relay from actual nameplate FLC.'],
        standardRefs: [{ code: 'IEC 60034-1' }, { code: 'IEC 60947-4-1' }],
        requiresProVerification: true,
        status: 'ok',
      };
    },
  },
  {
    id: 'pump_fan_compressor_power',
    category: 'motor',
    titleEn: 'Pump, Fan & Compressor Motor Power',
    titleBn: 'পাম্প, ফ্যান ও কম্প্রেসর পাওয়ার',
    subtitleEn: 'Calculate hydraulic/air shaft power & required electrical motor rating (kW & HP)',
    keywords: ['pump power', 'fan power', 'compressor', 'head', 'flow', 'hydraulic', 'cfm'],
    phaseSupport: '3ph',
    standardRefs: [{ code: 'ISO 9906' }, { code: 'AMCA 210' }],
    fields: [
      {
        key: 'equipment',
        labelEn: 'Equipment Type',
        type: 'select',
        defaultValue: 'pump',
        options: [
          { value: 'pump', labelEn: 'Water / Liquid Pump' },
          { value: 'fan', labelEn: 'HVAC / Exhaust Fan' },
        ],
      },
      { key: 'flow', labelEn: 'Flow Rate (Pump: m³/h · Fan: m³/h)', type: 'number', defaultValue: 60, min: 0.1, step: 'any' },
      { key: 'headOrPa', labelEn: 'Head / Pressure (Pump: m · Fan: Pa)', type: 'number', defaultValue: 45, min: 0.1, step: 'any' },
      { key: 'density', labelEn: 'Fluid Density (Water=1000, Air=1.2 kg/m³)', type: 'number', unit: 'kg/m³', defaultValue: 1000, min: 0.1, step: 'any' },
      { key: 'equipEffPct', labelEn: 'Pump / Fan Efficiency', type: 'number', unit: '%', defaultValue: 72, min: 10, max: 98, step: 1 },
      { key: 'motorEffPct', labelEn: 'Motor Efficiency', type: 'number', unit: '%', defaultValue: 90, min: 50, max: 98, step: 1 },
      { key: 'serviceFactor', labelEn: 'Drive / Margin Factor', type: 'number', defaultValue: 1.15, min: 1.0, max: 1.5, step: 0.05 },
    ],
    compute: (inputs) => {
      const type = sVal(inputs, 'equipment', 'pump');
      const flowM3h = nVal(inputs, 'flow', 0);
      const hp = nVal(inputs, 'headOrPa', 0);
      const rho = nVal(inputs, 'density', type === 'pump' ? 1000 : 1.2);
      const etaE = Math.max(0.1, Math.min(0.99, nVal(inputs, 'equipEffPct', 72) / 100));
      const etaM = Math.max(0.5, Math.min(0.99, nVal(inputs, 'motorEffPct', 90) / 100));
      const sf = Math.max(1, nVal(inputs, 'serviceFactor', 1.15));

      if (flowM3h <= 0 || hp <= 0 || rho <= 0) return errResult('Flow, head/pressure, and density must be > 0.');
      const qM3s = flowM3h / 3600;
      const usefulKw = type === 'pump' ? (rho * 9.81 * qM3s * hp) / 1000 : (qM3s * hp) / 1000;
      const shaftKw = usefulKw / etaE;
      const motorInputKw = shaftKw / etaM;
      const recMotorKw = nextStandardRating(shaftKw * sf, [0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250]);

      return {
        outputs: [
          { labelEn: 'Suggested Motor Rating', value: `${recMotorKw}`, unit: 'kW', primary: true },
          { labelEn: 'Motor Rating (HP)', value: fNum(recMotorKw / 0.7457, 1), unit: 'HP', primary: true },
          { labelEn: 'Shaft Power Required', value: fNum(shaftKw, 2), unit: 'kW' },
          { labelEn: 'Hydraulic / Air Power', value: fNum(usefulKw, 2), unit: 'kW' },
          { labelEn: 'Est. Electrical Input', value: fNum(motorInputKw, 2), unit: 'kW' },
        ],
        formulaSummary: type === 'pump' ? 'P_shaft = (ρ·g·Q·H)/(1000·ηp)' : 'P_shaft = (Q·ΔP)/(1000·ηf)',
        steps: [
          {
            title: 'Useful Power & Shaft Power',
            formula: type === 'pump' ? 'P_h = ρ × 9.81 × (Q/3600) × H / 1000' : 'P_a = (Q/3600) × ΔP / 1000',
            substitution: `Q = ${flowM3h} m³/h, H/ΔP = ${hp}`,
            result: `Useful ${fNum(usefulKw, 2)} kW → Shaft ${fNum(shaftKw, 2)} kW`,
          },
        ],
        interpretation: `Select a ${recMotorKw} kW (${fNum(recMotorKw / 0.7457, 1)} HP) motor with ${sf}× safety margin.`,
        assumptions: ['Constant density incompressible flow assumption.'],
        limitations: ['Check manufacturer pump/fan curve for run-out power at minimum head.'],
        warnings: [],
        standardRefs: [{ code: type === 'pump' ? 'ISO 9906' : 'AMCA 210' }],
        requiresProVerification: false,
        status: 'ok',
      };
    },
  },
];
