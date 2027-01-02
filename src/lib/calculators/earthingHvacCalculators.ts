import { errResult, fNum, nVal, sVal } from './standards';
import type { CalcDefinition } from './types';

export const EARTHING_HVAC_CALCULATORS: CalcDefinition[] = [
  // ─── Category G: Earthing & Lightning Protection ───
  {
    id: 'earth_rod_grid_ieee80',
    category: 'earthing',
    titleEn: 'Earth Rod, Grid Resistance & Step/Touch Voltage',
    titleBn: 'আর্থ রড, গ্রিড রেজিস্ট্যান্স ও স্টেপ/টাচ ভোল্টেজ',
    subtitleEn: 'Dwight single/multiple rods, Wenner soil resistivity, Sverak grid & IEEE 80 safety check',
    keywords: [
      'earth electrode', 'earth rod', 'multiple rod', 'soil resistivity', 'wenner',
      'earth grid', 'sverak', 'step voltage', 'touch voltage', 'ieee 80', 'grounding',
    ],
    phaseSupport: 'general',
    standardRefs: [
      { code: 'IEEE 80', edition: '2013', clause: 'Sec. 8 & 14', note: 'Sverak & Step/Touch formulas' },
      { code: 'BNBC 2020', clause: 'Part 8, Ch. 1' },
      { code: 'IEC 60364-5-54' },
    ],
    requiresProVerification: true,
    fields: [
      { key: 'rhoOhmM', labelEn: 'Soil Resistivity (ρ)', type: 'number', unit: 'Ω·m', defaultValue: 60, min: 1, step: 'any' },
      { key: 'rodLenM', labelEn: 'Earth Rod Length (L)', type: 'number', unit: 'm', defaultValue: 3, min: 0.5, step: 'any' },
      { key: 'rodDiaMm', labelEn: 'Rod Diameter (d)', type: 'number', unit: 'mm', defaultValue: 16, min: 5, step: 1 },
      { key: 'numRods', labelEn: 'Number of Parallel Rods (n)', type: 'number', defaultValue: 4, min: 1, max: 50, step: 1 },
      { key: 'gridAreaM2', labelEn: 'Substation Grid Area (A)', type: 'number', unit: 'm²', defaultValue: 64, min: 1, step: 'any' },
      { key: 'gridConductorM', labelEn: 'Total Buried Conductor (LT)', type: 'number', unit: 'm', defaultValue: 80, min: 1, step: 'any' },
      { key: 'gridDepthM', labelEn: 'Burial Depth (h)', type: 'number', unit: 'm', defaultValue: 0.6, min: 0.2, max: 3, step: 0.1 },
      { key: 'faultTimeS', labelEn: 'Fault Clearing Time (ts)', type: 'number', unit: 's', defaultValue: 0.5, min: 0.05, max: 3, step: 0.05 },
      { key: 'surfaceRho', labelEn: 'Crushed Rock Resistivity (ρs)', type: 'number', unit: 'Ω·m', defaultValue: 2500, min: 100, step: 100 },
    ],
    compute: (inputs) => {
      const rho = nVal(inputs, 'rhoOhmM', 60);
      const L = nVal(inputs, 'rodLenM', 3);
      const d = nVal(inputs, 'rodDiaMm', 16) / 1000;
      const n = Math.max(1, Math.round(nVal(inputs, 'numRods', 4)));
      const A = nVal(inputs, 'gridAreaM2', 64);
      const Lt = nVal(inputs, 'gridConductorM', 80);
      const h = nVal(inputs, 'gridDepthM', 0.6);
      const ts = nVal(inputs, 'faultTimeS', 0.5);
      const rhoS = nVal(inputs, 'surfaceRho', 2500);

      if (rho <= 0 || L <= 0 || d <= 0 || A <= 0 || Lt <= 0 || ts <= 0) {
        return errResult('All resistivity, dimension, and time inputs must be > 0.');
      }

      // Dwight's single rod formula
      const rRod = (rho / (2 * Math.PI * L)) * (Math.log((8 * L) / d) - 1);
      // Multiple rod parallel factor (indicative spacing ≥ 2L efficiency)
      const kParallel = n === 1 ? 1 : 0.72;
      const rMultiRod = rRod / (n * kParallel);

      // Sverak's equation (IEEE 80 Eq. 57)
      const rGrid =
        rho * (1 / Lt + (1 / Math.sqrt(20 * A)) * (1 + 1 / (1 + h * Math.sqrt(20 / A))));

      // IEEE 80 allowable step/touch (70 kg body, Cs ≈ 1 - 0.09*(1 - ρ/ρs)/(2*hs + 0.09), hs=0.1m)
      const hs = 0.1;
      const cs = 1 - (0.09 * (1 - rho / rhoS)) / (2 * hs + 0.09);
      const vTouch70 = ((1000 + 1.5 * cs * rhoS) * 0.157) / Math.sqrt(ts);
      const vStep70 = ((1000 + 6 * cs * rhoS) * 0.157) / Math.sqrt(ts);

      const status = rGrid <= 1 ? 'ok' : rGrid <= 5 ? 'warning' : 'danger';

      return {
        outputs: [
          { labelEn: 'Substation Grid R (Sverak)', value: fNum(rGrid, 2), unit: 'Ω', primary: true, status },
          { labelEn: 'Single Rod Resistance', value: fNum(rRod, 2), unit: 'Ω', primary: true },
          { labelEn: `${n} Parallel Rods (est.)`, value: fNum(rMultiRod, 2), unit: 'Ω' },
          { labelEn: 'Allowable Touch V (70 kg)', value: fNum(vTouch70, 0), unit: 'V' },
          { labelEn: 'Allowable Step V (70 kg)', value: fNum(vStep70, 0), unit: 'V' },
          { labelEn: 'Surface Derating (Cs)', value: fNum(cs, 3) },
        ],
        formulaSummary: 'R_rod = (ρ/2πL)·[ln(8L/d)−1] · R_grid = ρ·[1/LT + (1/√20A)·(1 + 1/(1+h√(20/A)))]',
        steps: [
          {
            title: 'Single Earth Rod (Dwight)',
            formula: 'R = (ρ / 2πL) × (ln(8L/d) − 1)',
            substitution: `(${rho} / (2π×${L})) × (ln(${fNum((8 * L) / d, 1)}) − 1)`,
            result: `${fNum(rRod, 2)} Ω`,
          },
          {
            title: 'Grid Resistance (Sverak / IEEE 80)',
            formula: 'Rg = ρ × [1/LT + (1/√20A)×(1 + 1/(1 + h√(20/A)))]',
            substitution: `ρ=${rho}, LT=${Lt} m, A=${A} m², h=${h} m`,
            result: `${fNum(rGrid, 2)} Ω`,
          },
        ],
        interpretation: `Estimated grid resistance is ${fNum(rGrid, 2)} Ω. Permissible 70 kg touch/step limits are ${fNum(vTouch70, 0)} V / ${fNum(vStep70, 0)} V.`,
        assumptions: ['Uniform soil model; 0.1 m crushed-rock surface layer assumed for IEEE 80 touch/step limits.'],
        limitations: ['Final substation earthing requires field Wenner 4-pin soil test & full GPR/mesh voltage software.'],
        warnings: rGrid > 5 ? ['Resistance > 5 Ω! Add deeper rods, enlarge grid area, or apply soil enhancement.'] : [],
        standardRefs: [{ code: 'IEEE 80', edition: '2013' }, { code: 'BNBC 2020' }],
        requiresProVerification: true,
        status,
      };
    },
  },
  {
    id: 'earth_fault_loop_lps',
    category: 'earthing',
    titleEn: 'Soil Resistivity (Wenner) & Earth Fault Loop (Zs)',
    titleBn: 'সয়েল রেজিস্টিভিটি ও আর্থ ফল্ট লুপ (Zs)',
    subtitleEn: 'Wenner 4-pin soil test, earth fault loop impedance (Zs) & LPS conductor check',
    keywords: ['wenner', 'soil resistivity', 'loop impedance', 'zs', 'bonding', 'lightning protection', 'lps'],
    phaseSupport: 'both',
    standardRefs: [{ code: 'IEEE 81' }, { code: 'IEC 60364-4-41' }, { code: 'IEC 62305-3' }],
    fields: [
      { key: 'pinSpacingM', labelEn: 'Wenner Pin Spacing (a)', type: 'number', unit: 'm', defaultValue: 3, min: 0.5, step: 0.5 },
      { key: 'measuredROhm', labelEn: 'Measured Resistance (R)', type: 'number', unit: 'Ω', defaultValue: 3.2, min: 0.01, step: 'any' },
      { key: 'zeOhm', labelEn: 'External Loop Impedance (Ze)', type: 'number', unit: 'Ω', defaultValue: 0.35, min: 0, step: 0.01 },
      { key: 'r1r2Ohm', labelEn: 'Circuit (R1 + R2) Impedance', type: 'number', unit: 'Ω', defaultValue: 0.42, min: 0, step: 0.01 },
      { key: 'uoV', labelEn: 'Nominal Phase-Earth Voltage (Uo)', type: 'number', unit: 'V', defaultValue: 230, min: 100, step: 1 },
    ],
    compute: (inputs) => {
      const a = nVal(inputs, 'pinSpacingM', 3);
      const R = nVal(inputs, 'measuredROhm', 3.2);
      const ze = Math.max(0, nVal(inputs, 'zeOhm', 0.35));
      const r12 = Math.max(0, nVal(inputs, 'r1r2Ohm', 0.42));
      const uo = nVal(inputs, 'uoV', 230);
      if (a <= 0 || R <= 0 || uo <= 0) return errResult('Pin spacing, resistance, and voltage must be > 0.');

      const rho = 2 * Math.PI * a * R;
      const zs = ze + r12;
      const ifault = zs > 0 ? uo / zs : Infinity;
      const maxZs32C = uo / (32 * 10); // Curve C 32A instant mag trip

      return {
        outputs: [
          { labelEn: 'Apparent Soil Resistivity', value: fNum(rho, 1), unit: 'Ω·m', primary: true },
          { labelEn: 'Total Loop Impedance (Zs)', value: fNum(zs, 3), unit: 'Ω', primary: true },
          { labelEn: 'Earth Fault Current (If)', value: fNum(ifault, 1), unit: 'A' },
          { labelEn: 'Ref. Max Zs (32A Curve C)', value: fNum(maxZs32C, 2), unit: 'Ω', status: zs <= maxZs32C ? 'ok' : 'warning' },
          { labelEn: 'Min LPS Down-Conductor (Cu)', value: '50 mm² (IEC 62305-3)' },
        ],
        formulaSummary: 'ρ = 2π·a·R · Zs = Ze + (R1 + R2) · If = Uo / Zs',
        steps: [
          {
            title: 'Wenner Formula',
            formula: 'ρ = 2π × a × R',
            substitution: `2π × ${a} × ${R}`,
            result: `${fNum(rho, 1)} Ω·m`,
          },
          {
            title: 'Earth Fault Loop',
            formula: 'Zs = Ze + (R1 + R2)',
            substitution: `${ze} + ${r12}`,
            result: `${fNum(zs, 3)} Ω → If = ${fNum(ifault, 1)} A`,
          },
        ],
        interpretation: `Measured soil resistivity is ${fNum(rho, 1)} Ω·m. Fault current of ${fNum(ifault, 1)} A verifies ADS disconnection time.`,
        assumptions: ['Wenner depth b ≪ a (b ≤ a/20).'],
        limitations: ['Apply temperature factor (1.2×) to R1+R2 before comparing with maximum tabulated Zs.'],
        warnings: [],
        standardRefs: [{ code: 'IEEE 81' }, { code: 'IEC 60364-4-41' }, { code: 'IEC 62305-3' }],
        requiresProVerification: true,
        status: 'ok',
      };
    },
  },

  // ─── Category H: HVAC & Air Conditioning ───
  {
    id: 'hvac_ac_btu_tonnage',
    category: 'hvac',
    titleEn: 'AC Cooling Load, BTU, Tonnage & Energy Cost',
    titleBn: 'এসি কুলিং লোড, BTU, টনেজ ও বিল',
    subtitleEn: 'Room area (sq ft), volume, BTU/hr, tonnage, split AC recommendation & electricity cost',
    keywords: [
      'ac btu', 'cooling load', 'room area', 'room volume', 'tonnage', 'split ac',
      'central ac', 'hvac power', 'heat load', 'eer', 'seer', 'ac cost',
    ],
    phaseSupport: 'both',
    standardRefs: [{ code: 'ASHRAE Fundamentals', note: 'Preliminary cooling load estimate' }],
    fields: [
      { key: 'lengthFt', labelEn: 'Room Length', type: 'number', unit: 'ft', defaultValue: 20, min: 3, step: 'any' },
      { key: 'widthFt', labelEn: 'Room Width', type: 'number', unit: 'ft', defaultValue: 16, min: 3, step: 'any' },
      { key: 'heightFt', labelEn: 'Ceiling Height', type: 'number', unit: 'ft', defaultValue: 10, min: 7, step: 'any' },
      { key: 'people', labelEn: 'Number of People', type: 'number', defaultValue: 6, min: 0, max: 500, step: 1 },
      { key: 'windowSqFt', labelEn: 'Window / Glass Area', type: 'number', unit: 'sq ft', defaultValue: 40, min: 0, step: 'any' },
      {
        key: 'sunExposure',
        labelEn: 'Sun Exposure / Top Floor',
        type: 'select',
        defaultValue: 'moderate',
        options: [
          { value: 'shaded', labelEn: 'Shaded / Ground Floor (−10%)' },
          { value: 'moderate', labelEn: 'Moderate Sun (Standard)' },
          { value: 'heavy', labelEn: 'West-Facing / Top Floor (+18%)' },
        ],
      },
      { key: 'applianceW', labelEn: 'Computers / Lighting / Appliances', type: 'number', unit: 'W', defaultValue: 800, min: 0, step: 50 },
      {
        key: 'insulation',
        labelEn: 'Insulation Quality',
        type: 'select',
        defaultValue: 'average',
        options: [
          { value: 'good', labelEn: 'Well Insulated (×0.90)' },
          { value: 'average', labelEn: 'Average Concrete/Brick (×1.00)' },
          { value: 'poor', labelEn: 'Poor / Thin Roof (×1.15)' },
        ],
      },
      { key: 'eer', labelEn: 'AC Efficiency (EER BTU/W)', type: 'number', defaultValue: 11.5, min: 6, max: 22, step: 0.5 },
      { key: 'hoursPerDay', labelEn: 'Daily Run Time', type: 'number', unit: 'hrs/day', defaultValue: 8, min: 0.5, max: 24, step: 0.5 },
      { key: 'ratePerKwh', labelEn: 'Electricity Rate', type: 'number', unit: '৳/kWh', defaultValue: 11, min: 0, step: 0.5 },
    ],
    compute: (inputs) => {
      const L = nVal(inputs, 'lengthFt', 20);
      const W = nVal(inputs, 'widthFt', 16);
      const H = nVal(inputs, 'heightFt', 10);
      const people = Math.max(0, Math.round(nVal(inputs, 'people', 0)));
      const winSqFt = Math.max(0, nVal(inputs, 'windowSqFt', 0));
      const sun = sVal(inputs, 'sunExposure', 'moderate');
      const appW = Math.max(0, nVal(inputs, 'applianceW', 0));
      const ins = sVal(inputs, 'insulation', 'average');
      const eer = Math.max(6, nVal(inputs, 'eer', 11.5));
      const hrs = Math.max(0, nVal(inputs, 'hoursPerDay', 8));
      const rate = Math.max(0, nVal(inputs, 'ratePerKwh', 11));

      if (L <= 0 || W <= 0 || H <= 0) return errResult('Room dimensions must be greater than zero.');

      const areaSqFt = L * W;
      const volumeCuFt = areaSqFt * H;
      const heightAdj = H / 10;
      const baseBtu = areaSqFt * 35 * heightAdj; // tropical humid baseline (~35 BTU/sqft @ 10 ft)
      const peopleBtu = people * 600;
      const windowBtu = winSqFt * (sun === 'heavy' ? 140 : sun === 'shaded' ? 60 : 95);
      const appBtu = appW * 3.412;
      const sunMult = sun === 'heavy' ? 1.18 : sun === 'shaded' ? 0.9 : 1.0;
      const insMult = ins === 'poor' ? 1.15 : ins === 'good' ? 0.9 : 1.0;

      const totalBtu = (baseBtu + peopleBtu + windowBtu + appBtu) * sunMult * insMult;
      const tons = totalBtu / 12000;
      const stdTons = [0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10, 12.5, 15, 20];
      const recTon = stdTons.find((t) => t >= tons * 0.95) ?? Math.ceil(tons);
      const elecKw = totalBtu / eer / 1000;
      const monthlyKwh = elecKw * hrs * 30 * 0.75; // ~75% inverter duty cycling
      const monthlyCost = monthlyKwh * rate;

      return {
        outputs: [
          { labelEn: 'Estimated Cooling Load', value: fNum(totalBtu, 0), unit: 'BTU/hr', primary: true },
          { labelEn: 'Required Tonnage', value: fNum(tons, 2), unit: 'TR', primary: true },
          { labelEn: 'Suggested AC Capacity', value: `${recTon}`, unit: 'Ton', primary: true },
          { labelEn: 'Room Area', value: fNum(areaSqFt, 1), unit: 'sq ft' },
          { labelEn: 'Room Volume', value: fNum(volumeCuFt, 0), unit: 'cu ft' },
          { labelEn: 'Est. Peak Power Draw', value: fNum(elecKw, 2), unit: 'kW' },
          { labelEn: 'Est. Monthly Energy', value: fNum(monthlyKwh, 0), unit: 'kWh/mo' },
          { labelEn: 'Est. Monthly Cost', value: `৳ ${fNum(monthlyCost, 0)}` },
        ],
        formulaSummary: 'BTU = (A·35·(H/10) + People·600 + Win·G + W_app·3.412) × F_sun × F_ins · TR = BTU/12000',
        steps: [
          {
            title: 'Component Heat Gains',
            formula: 'Base + People + Window + Appliances',
            substitution: `${fNum(baseBtu, 0)} + ${peopleBtu} + ${fNum(windowBtu, 0)} + ${fNum(appBtu, 0)}`,
            result: `${fNum(baseBtu + peopleBtu + windowBtu + appBtu, 0)} BTU/hr`,
          },
          {
            title: 'Adjusted Load & Tonnage',
            formula: 'TR = (BTU × F_sun × F_ins) / 12,000',
            substitution: `× ${sunMult} × ${insMult} ÷ 12,000`,
            result: `${fNum(totalBtu, 0)} BTU/hr = ${fNum(tons, 2)} TR → suggest ${recTon} Ton`,
          },
        ],
        interpretation: `Preliminary cooling load is ${fNum(totalBtu, 0)} BTU/hr (${fNum(tons, 2)} TR). Recommended unit: ${recTon} Ton inverter split/VRF.`,
        assumptions: ['Preliminary tropical climate estimate (Bangladesh/South Asia ~35 BTU/sq ft base).', 'Monthly bill assumes 75% average compressor duty cycle.'],
        limitations: ['NOT a full ASHRAE RTS/CLTD room-by-room HVAC load study. Verify ventilation/fresh-air latent load for commercial halls.'],
        warnings: [],
        standardRefs: [{ code: 'ASHRAE Fundamentals', note: 'Preliminary estimate only' }],
        requiresProVerification: false,
        status: 'ok',
      };
    },
  },
  {
    id: 'hvac_ach_cfm_duct',
    category: 'hvac',
    titleEn: 'Airflow (ACH / CFM) & Duct Sizing Calculator',
    titleBn: 'ACH, CFM ও ডাক্ট সাইজিং',
    subtitleEn: 'Calculate required ventilation airflow (CFM / L/s) and round/rectangular duct dimensions',
    keywords: ['ach', 'cfm', 'duct size', 'airflow', 'ventilation', 'velocity', 'air changes'],
    phaseSupport: 'general',
    standardRefs: [{ code: 'ASHRAE 62.1' }, { code: 'SMACNA' }],
    fields: [
      { key: 'lengthFt', labelEn: 'Room Length', type: 'number', unit: 'ft', defaultValue: 30, min: 3, step: 'any' },
      { key: 'widthFt', labelEn: 'Room Width', type: 'number', unit: 'ft', defaultValue: 20, min: 3, step: 'any' },
      { key: 'heightFt', labelEn: 'Room Height', type: 'number', unit: 'ft', defaultValue: 10, min: 6, step: 'any' },
      { key: 'ach', labelEn: 'Air Changes per Hour (ACH)', type: 'number', defaultValue: 8, min: 1, max: 60, step: 1 },
      { key: 'velocityFpm', labelEn: 'Target Duct Velocity', type: 'number', unit: 'FPM', defaultValue: 1000, min: 300, max: 3000, step: 50 },
      { key: 'rectRatio', labelEn: 'Rectangular Aspect Ratio (W/H)', type: 'number', defaultValue: 1.5, min: 1, max: 4, step: 0.25 },
    ],
    compute: (inputs) => {
      const L = nVal(inputs, 'lengthFt', 30);
      const W = nVal(inputs, 'widthFt', 20);
      const H = nVal(inputs, 'heightFt', 10);
      const ach = nVal(inputs, 'ach', 8);
      const fpm = nVal(inputs, 'velocityFpm', 1000);
      const ratio = Math.max(1, nVal(inputs, 'rectRatio', 1.5));
      if (L <= 0 || W <= 0 || H <= 0 || ach <= 0 || fpm <= 0) return errResult('All inputs must be positive.');

      const volCuFt = L * W * H;
      const cfm = (volCuFt * ach) / 60;
      const m3h = cfm * 1.699;
      const ls = cfm * 0.4719;
      const ductAreaSqFt = cfm / fpm;
      const ductAreaSqIn = ductAreaSqFt * 144;
      const roundDiaIn = Math.sqrt((4 * ductAreaSqIn) / Math.PI);
      const rectHIn = Math.sqrt(ductAreaSqIn / ratio);
      const rectWIn = rectHIn * ratio;

      return {
        outputs: [
          { labelEn: 'Required Airflow', value: fNum(cfm, 0), unit: 'CFM', primary: true },
          { labelEn: 'Airflow (Metric)', value: `${fNum(m3h, 0)} m³/h (${fNum(ls, 0)} L/s)`, primary: true },
          { labelEn: 'Round Duct Diameter', value: fNum(roundDiaIn, 1), unit: 'in' },
          { labelEn: 'Rectangular Duct (W × H)', value: `${fNum(rectWIn, 0)} × ${fNum(rectHIn, 0)}`, unit: 'in' },
          { labelEn: 'Duct Area', value: fNum(ductAreaSqIn, 1), unit: 'sq in' },
        ],
        formulaSummary: 'CFM = (Volume × ACH) / 60 · A_duct = CFM / Velocity',
        steps: [
          {
            title: 'Airflow Calculation',
            formula: 'CFM = (L×W×H × ACH) / 60',
            substitution: `(${volCuFt} × ${ach}) / 60`,
            result: `${fNum(cfm, 0)} CFM (${fNum(m3h, 0)} m³/h)`,
          },
        ],
        interpretation: `Use ~${fNum(roundDiaIn, 0)}" round or ${fNum(rectWIn, 0)}"×${fNum(rectHIn, 0)}" rectangular duct at ${fpm} FPM.`,
        assumptions: ['Equal-velocity preliminary duct sizing; excludes fittings & friction loss.'],
        limitations: ['Quiet offices typically use 600–900 FPM; main ducts 1000–1500 FPM.'],
        warnings: fpm > 1500 ? ['Velocity >1500 FPM may create audible noise in occupied rooms.'] : [],
        standardRefs: [{ code: 'ASHRAE 62.1' }, { code: 'SMACNA' }],
        requiresProVerification: false,
        status: fpm > 1800 ? 'warning' : 'ok',
      };
    },
  },
];
