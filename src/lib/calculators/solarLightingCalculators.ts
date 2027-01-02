import type { CalcDefinition } from './types';
import {
  CONDUCTOR_PROPS,
  STANDARD_BREAKER_RATINGS_A,
  errResult,
  fNum,
  nVal,
  nextStandardRating,
  sVal,
} from './standards';

const STANDARD_PV_INVERTER_KW = [1, 1.5, 2, 3, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200];
const STANDARD_MPPT_A = [20, 30, 40, 60, 80, 100, 120, 150, 200, 250];
const STANDARD_BATTERY_V = [12, 24, 48, 96, 120, 240, 384];
const STANDARD_SOLAR_CABLE_MM2 = [2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120];

export const SOLAR_LIGHTING_CALCULATORS: CalcDefinition[] = [
  {
    id: 'battery_bank_sizing',
    category: 'solar_battery',
    titleEn: 'Battery Bank Sizing & Backup Time',
    titleBn: 'ব্যাটারি ব্যাংক সাইজিং ও ব্যাকআপ সময়',
    subtitleEn: 'Ah/kWh bank capacity, backup duration, series/parallel string count & charge time',
    subtitleBn: 'ব্যাটারি Ah/kWh, ব্যাকআপ সময়, সিরিজ/প্যারালাল স্ট্রিং ও চার্জিং সময়',
    keywords: ['battery', 'backup', 'ah', 'wh', 'dod', 'lifepo4', 'lead acid', 'ups', 'inverter', 'solar', 'charge'],
    phaseSupport: 'dc',
    standardRefs: [
      { code: 'IEEE 485', edition: '2020', note: 'Sizing lead-acid batteries for stationary applications' },
      { code: 'IEC 62619', edition: '2022', note: 'Safety of industrial secondary lithium cells/batteries' },
      { code: 'IEC 61427', edition: '2013', note: 'Batteries for renewable energy storage' },
    ],
    requiresProVerification: true,
    fields: [
      { key: 'mode', labelEn: 'Calculation Mode', labelBn: 'হিসাবের মোড', type: 'select', defaultValue: 'size', options: [
        { value: 'size', labelEn: 'Size Battery Bank for Backup Hours', labelBn: 'ব্যাকআপ সময়ের জন্য ব্যাটারি সাইজ' },
        { value: 'backup', labelEn: 'Find Backup Time of Existing Bank', labelBn: 'বিদ্যমান ব্যাটারির ব্যাকআপ সময়' },
      ] },
      { key: 'loadW', labelEn: 'Connected AC/DC Load', labelBn: 'সংযুক্ত লোড', type: 'number', unit: 'W', defaultValue: 1200, min: 1 },
      { key: 'sysV', labelEn: 'DC Bus / System Voltage', labelBn: 'ডিসি সিস্টেম ভোল্টেজ', type: 'select', defaultValue: '48', options: STANDARD_BATTERY_V.map((v) => ({ value: String(v), labelEn: `${v} V DC` })) },
      { key: 'backupHours', labelEn: 'Desired Backup Time (Size mode)', labelBn: 'কাঙ্ক্ষিত ব্যাকআপ সময়', type: 'number', unit: 'h', defaultValue: 4, min: 0.1 },
      { key: 'chemistry', labelEn: 'Battery Chemistry', labelBn: 'ব্যাটারির ধরন', type: 'select', defaultValue: 'lifepo4', options: [
        { value: 'lifepo4', labelEn: 'LiFePO4 (Lithium Iron Phosphate, ~80% DoD)' },
        { value: 'agm_gel', labelEn: 'Lead-Acid AGM / Gel (~50% DoD)' },
        { value: 'flooded', labelEn: 'Flooded Tubular Lead-Acid (~50% DoD)' },
      ] },
      { key: 'unitV', labelEn: 'Single Battery Voltage', labelBn: 'একটি ব্যাটারির ভোল্টেজ', type: 'number', unit: 'V', defaultValue: 12, min: 2 },
      { key: 'unitAh', labelEn: 'Single Battery Capacity (Ah)', labelBn: 'একটি ব্যাটারির ক্যাপাসিটি', type: 'number', unit: 'Ah', defaultValue: 100, min: 1 },
      { key: 'existingAh', labelEn: 'Existing Bank Ah (Backup mode)', labelBn: 'বিদ্যমান ব্যাংকের মোট Ah', type: 'number', unit: 'Ah', defaultValue: 200, min: 1 },
      { key: 'invEffPct', labelEn: 'Inverter Efficiency', labelBn: 'ইনভার্টার দক্ষতা', type: 'number', unit: '%', defaultValue: 92, min: 50, max: 100 },
      { key: 'dodPct', labelEn: 'Max Depth of Discharge (DoD)', labelBn: 'সর্বোচ্চ DoD', type: 'number', unit: '%', defaultValue: 80, min: 10, max: 95 },
      { key: 'ambientC', labelEn: 'Battery Ambient Temp', labelBn: 'ব্যাটারি ঘরের তাপমাত্রা', type: 'number', unit: '°C', defaultValue: 25, min: -10, max: 55 },
      { key: 'chargeCurrentA', labelEn: 'Charger Current', labelBn: 'চার্জার কারেন্ট', type: 'number', unit: 'A', defaultValue: 30, min: 1 },
    ],
    compute: (inputs) => {
      const mode = sVal(inputs, 'mode', 'size');
      const loadW = nVal(inputs, 'loadW');
      const sysV = nVal(inputs, 'sysV', 48);
      const backupH = nVal(inputs, 'backupHours', 4);
      const chem = sVal(inputs, 'chemistry', 'lifepo4');
      const unitV = nVal(inputs, 'unitV', 12);
      const unitAh = nVal(inputs, 'unitAh', 100);
      const existingAh = nVal(inputs, 'existingAh', 200);
      const invEff = nVal(inputs, 'invEffPct', 92) / 100;
      const dod = nVal(inputs, 'dodPct', chem === 'lifepo4' ? 80 : 50) / 100;
      const ambientC = nVal(inputs, 'ambientC', 25);
      const chargeA = nVal(inputs, 'chargeCurrentA', 30);

      if (loadW <= 0 || sysV <= 0 || unitV <= 0 || unitAh <= 0) {
        return errResult('Load, system voltage, single battery voltage, and capacity must all be positive.');
      }
      if (invEff <= 0 || invEff > 1 || dod <= 0 || dod > 1) {
        return errResult('Inverter efficiency and DoD must be between 1% and 100%.');
      }
      if (chargeA <= 0) return errResult('Charger current must be greater than 0 A.');

      // Low temperature derating factor (approx relative to 25°C)
      const tempFactor = ambientC >= 25 ? 1.0 : Math.max(0.65, 1 - (25 - ambientC) * (chem === 'lifepo4' ? 0.006 : 0.01));
      const dcPowerW = loadW / invEff;
      const dcCurrentA = dcPowerW / sysV;
      const agingFactor = 1.1; // 10% aging margin (indicative)
      const seriesCount = Math.max(1, Math.ceil(sysV / unitV));
      const exactSeries = Math.abs(sysV / unitV - Math.round(sysV / unitV)) < 0.01;
      const warnings: string[] = [];

      if (!exactSeries) {
        warnings.push(`System voltage (${sysV} V) is not an exact multiple of single battery voltage (${unitV} V). Select compatible battery blocks.`);
      }
      if (chem !== 'lifepo4' && dod > 0.6) {
        warnings.push(`DoD ${fNum(dod * 100, 0)}% is high for lead-acid batteries and will shorten cycle life; typically keep ≤ 50%.`);
      }
      if (ambientC > 35) {
        warnings.push(`Ambient ${ambientC} °C accelerates battery aging; provide ventilation/cooling.`);
      }

      if (mode === 'backup') {
        if (existingAh <= 0) return errResult('Existing bank Ah must be greater than 0.');
        const usableWh = existingAh * sysV * dod * tempFactor;
        const backupHours = usableWh / dcPowerW;
        const rechargeEff = chem === 'lifepo4' ? 0.96 : 0.82;
        const chargeTimeH = (existingAh * dod) / (chargeA * rechargeEff);
        const cRate = dcCurrentA / existingAh;

        if (chem !== 'lifepo4' && cRate > 0.25) {
          warnings.push(`High discharge rate (${fNum(cRate, 2)}C). Peukert effect reduces real lead-acid backup time below this estimate.`);
        }

        return {
          outputs: [
            { labelEn: 'Estimated Backup Time', labelBn: 'সম্ভাব্য ব্যাকআপ সময়', value: `${fNum(backupHours, 2)} h (${Math.floor(backupHours)}h ${Math.round((backupHours % 1) * 60)}m)`, primary: true, status: backupHours >= 1 ? 'ok' : 'warning' },
            { labelEn: 'Usable Energy', labelBn: 'ব্যবহারযোগ্য এনার্জি', value: fNum(usableWh / 1000, 2), unit: 'kWh' },
            { labelEn: 'DC Discharge Current', labelBn: 'ডিসি ডিসচার্জ কারেন্ট', value: fNum(dcCurrentA, 2), unit: 'A' },
            { labelEn: 'Discharge C-Rate', labelBn: 'ডিসচার্জ C-Rate', value: fNum(cRate, 3), unit: 'C' },
            { labelEn: 'Est. Recharge Time (to full)', labelBn: 'চার্জিং সময় (আনুমানিক)', value: fNum(chargeTimeH, 2), unit: 'h' },
            { labelEn: 'Temperature Factor', labelBn: 'তাপমাত্রা ফ্যাক্টর', value: fNum(tempFactor, 3) },
          ],
          formulaSummary: 't = (Ah × Vdc × DoD × kT × ηinv) / Pload',
          steps: [
            { title: 'DC side load power', formula: 'Pdc = Pload / ηinv', substitution: `${loadW} / ${fNum(invEff, 2)}`, result: `${fNum(dcPowerW, 1)} W (${fNum(dcCurrentA, 2)} A)` },
            { title: 'Usable stored energy', formula: 'Euse = Ah × Vdc × DoD × kT', substitution: `${existingAh} × ${sysV} × ${fNum(dod, 2)} × ${fNum(tempFactor, 3)}`, result: `${fNum(usableWh, 1)} Wh` },
            { title: 'Backup duration', formula: 't = Euse / Pdc', substitution: `${fNum(usableWh, 1)} / ${fNum(dcPowerW, 1)}`, result: `${fNum(backupHours, 2)} hours` },
          ],
          interpretation: `At ${loadW} W AC load, a ${sysV} V / ${existingAh} Ah (${chem}) bank provides roughly ${fNum(backupHours, 2)} hours at ${fNum(dod * 100, 0)}% DoD.`,
          assumptions: ['Constant load power', `Inverter efficiency ${fNum(invEff * 100, 1)}%`, `Recharge efficiency ${Math.round(rechargeEff * 100)}%`],
          limitations: ['Does not model detailed Peukert curve for lead-acid or inverter surge/idle loss.', 'Battery end-of-life degradation varies with temperature and cycling.'],
          warnings,
          standardRefs: [{ code: 'IEEE 485', edition: '2020' }, { code: 'IEC 62619', edition: '2022' }],
          requiresProVerification: true,
          status: warnings.length > 0 ? 'warning' : 'ok',
        };
      }

      if (backupH <= 0) return errResult('Desired backup time must be greater than 0 hours.');
      const reqEnergyWh = dcPowerW * backupH;
      const requiredBankAh = (reqEnergyWh * agingFactor) / (sysV * dod * tempFactor);
      const parallelStrings = Math.max(1, Math.ceil(requiredBankAh / unitAh));
      const actualBankAh = parallelStrings * unitAh;
      const totalBatteries = seriesCount * parallelStrings;
      const actualKwh = (actualBankAh * sysV) / 1000;
      const rechargeEff = chem === 'lifepo4' ? 0.96 : 0.82;
      const chargeTimeH = (actualBankAh * dod) / (chargeA * rechargeEff);
      const recommendedBreakerA = nextStandardRating(dcCurrentA * 1.25, STANDARD_BREAKER_RATINGS_A);

      if (parallelStrings > 4) {
        warnings.push(`${parallelStrings} parallel strings may cause uneven current sharing. Consider larger Ah cells or higher DC bus voltage.`);
      }

      return {
        outputs: [
          { labelEn: 'Required Bank Capacity', labelBn: 'প্রয়োজনীয় ব্যাংক ক্যাপাসিটি', value: fNum(requiredBankAh, 1), unit: 'Ah', primary: true, status: 'ok' },
          { labelEn: 'Installed Configuration', labelBn: 'প্রস্তাবিত কনফিগারেশন', value: `${seriesCount}S × ${parallelStrings}P (${totalBatteries} units)`, primary: true },
          { labelEn: 'Actual Bank Ah / Energy', labelBn: 'মোট Ah / এনার্জি', value: `${fNum(actualBankAh, 0)} Ah / ${fNum(actualKwh, 2)} kWh` },
          { labelEn: 'DC Discharge Current', labelBn: 'ডিসি কারেন্ট', value: fNum(dcCurrentA, 2), unit: 'A' },
          { labelEn: 'Est. Recharge Time', labelBn: 'চার্জিং সময়', value: fNum(chargeTimeH, 2), unit: 'h' },
          { labelEn: 'Suggested DC Fuse / Breaker (1.25×)', labelBn: 'প্রস্তাবিত ডিসি ব্রেকার', value: String(recommendedBreakerA), unit: 'A DC' },
        ],
        formulaSummary: 'Ah = (Pload × t × kage) / (ηinv × Vdc × DoD × kT)',
        steps: [
          { title: 'Required DC energy', formula: 'Edc = (Pload / ηinv) × t', substitution: `(${loadW} / ${fNum(invEff, 2)}) × ${backupH}`, result: `${fNum(reqEnergyWh, 0)} Wh` },
          { title: 'Bank Ah with DoD, temp & 1.1× aging', formula: 'Ah = (Edc × 1.1) / (Vdc × DoD × kT)', substitution: `(${fNum(reqEnergyWh, 0)} × 1.1) / (${sysV} × ${fNum(dod, 2)} × ${fNum(tempFactor, 3)})`, result: `${fNum(requiredBankAh, 1)} Ah` },
          { title: 'Series / Parallel count', formula: 'S = ⌈Vdc/Vunit⌉, P = ⌈Ah/Ahunit⌉', substitution: `⌈${sysV}/${unitV}⌉S × ⌈${fNum(requiredBankAh, 1)}/${unitAh}⌉P`, result: `${seriesCount}S × ${parallelStrings}P = ${totalBatteries} batteries` },
        ],
        interpretation: `For ${loadW} W over ${backupH} h at ${sysV} V DC, install ${seriesCount}S × ${parallelStrings}P (${totalBatteries}× ${unitV} V ${unitAh} Ah) giving ${fNum(actualKwh, 2)} kWh nominal.`,
        assumptions: ['10% aging margin applied', `Temp derating kT = ${fNum(tempFactor, 3)}`, `DC breaker uses 1.25× continuous rule`],
        limitations: ['Verify DC short-circuit interrupting rating (kA DC) of battery breaker/fuse.', 'Add BMS and cell balancing for lithium banks; hydrogen ventilation for flooded lead-acid.'],
        warnings,
        standardRefs: [{ code: 'IEEE 485', edition: '2020' }, { code: 'IEC 62619', edition: '2022' }],
        requiresProVerification: true,
        status: warnings.length > 0 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'solar_pv_system_sizing',
    category: 'solar_battery',
    titleEn: 'Solar PV System Sizing (On/Off-Grid / Hybrid)',
    titleBn: 'সোলার পিভি সিস্টেম সাইজিং',
    subtitleEn: 'PV array kWp, panel count, energy yield, inverter, MPPT & cold-temp Voc check',
    subtitleBn: 'PV অ্যারে kWp, প্যানেল সংখ্যা, উৎপাদন, ইনভার্টার ও MPPT সাইজিং',
    keywords: ['solar', 'pv', 'panel', 'inverter', 'mppt', 'on-grid', 'off-grid', 'hybrid', 'psh', 'kwp', 'voc'],
    phaseSupport: 'dc',
    standardRefs: [
      { code: 'IEC 62548', edition: '2016', note: 'Photovoltaic (PV) arrays — Design requirements' },
      { code: 'IEC 60364-7-712', edition: '2017', note: 'Solar photovoltaic power supply systems' },
      { code: 'BNBC 2020', edition: '2020', note: 'Verify rooftop structural & electrical requirements' },
    ],
    requiresProVerification: true,
    fields: [
      { key: 'systemType', labelEn: 'System Architecture', labelBn: 'সিস্টেমের ধরন', type: 'select', defaultValue: 'on_grid', options: [
        { value: 'on_grid', labelEn: 'On-Grid / Grid-Tie' },
        { value: 'hybrid', labelEn: 'Hybrid (Grid + Battery)' },
        { value: 'off_grid', labelEn: 'Off-Grid Standalone' },
      ] },
      { key: 'dailyKwh', labelEn: 'Daily Energy Demand', labelBn: 'দৈনিক বিদ্যুৎ চাহিদা', type: 'number', unit: 'kWh/day', defaultValue: 20, min: 0.1 },
      { key: 'psh', labelEn: 'Peak Sun Hours (PSH)', labelBn: 'পিক সান আওয়ার (বাংলাদেশ ~৪.৫–৫.০)', type: 'number', unit: 'h/day', defaultValue: 4.5, min: 1, max: 10 },
      { key: 'prPct', labelEn: 'Performance Ratio (PR)', labelBn: 'পারফরম্যান্স রেশিও (PR)', type: 'number', unit: '%', defaultValue: 78, min: 45, max: 95 },
      { key: 'panelWp', labelEn: 'Panel Rating (STC)', labelBn: 'প্যানেলের ক্ষমতা', type: 'number', unit: 'Wp', defaultValue: 550, min: 50, max: 1000 },
      { key: 'panelVoc', labelEn: 'Panel Voc (STC)', labelBn: 'প্যানেল Voc', type: 'number', unit: 'V', defaultValue: 49.5, min: 10, max: 150 },
      { key: 'panelIsc', labelEn: 'Panel Isc (STC)', labelBn: 'প্যানেল Isc', type: 'number', unit: 'A', defaultValue: 13.9, min: 1, max: 30 },
      { key: 'minAmbientC', labelEn: 'Lowest Site Temp (Voc check)', labelBn: 'সর্বনিম্ন তাপমাত্রা', type: 'number', unit: '°C', defaultValue: 10, min: -30, max: 40 },
      { key: 'dcRatio', labelEn: 'DC/AC Oversize Ratio', labelBn: 'DC/AC রেশিও', type: 'number', defaultValue: 1.15, min: 0.8, max: 1.5 },
      { key: 'batterySysV', labelEn: 'Battery Bus Voltage (Hybrid/Off-grid)', labelBn: 'ব্যাটারি ভোল্টেজ', type: 'select', defaultValue: '48', options: [
        { value: '12', labelEn: '12 V DC' },
        { value: '24', labelEn: '24 V DC' },
        { value: '48', labelEn: '48 V DC' },
        { value: '96', labelEn: '96 V DC' },
      ] },
      { key: 'autonomyDays', labelEn: 'Autonomy Days (Off-grid/Hybrid)', labelBn: 'অটোনমি দিন', type: 'number', unit: 'days', defaultValue: 1, min: 0.5, max: 7 },
    ],
    compute: (inputs) => {
      const sysType = sVal(inputs, 'systemType', 'on_grid');
      const dailyKwh = nVal(inputs, 'dailyKwh');
      const psh = nVal(inputs, 'psh');
      const pr = nVal(inputs, 'prPct', 78) / 100;
      const panelWp = nVal(inputs, 'panelWp', 550);
      const panelVoc = nVal(inputs, 'panelVoc', 49.5);
      const panelIsc = nVal(inputs, 'panelIsc', 13.9);
      const minT = nVal(inputs, 'minAmbientC', 10);
      const dcRatio = nVal(inputs, 'dcRatio', 1.15);
      const batV = nVal(inputs, 'batterySysV', 48);
      const autonomyDays = nVal(inputs, 'autonomyDays', 1);

      if (dailyKwh <= 0 || psh <= 0 || panelWp <= 0 || pr <= 0 || pr > 1 || panelVoc <= 0 || panelIsc <= 0) {
        return errResult('Enter positive values for demand, PSH, panel ratings, and PR between 1–100%.');
      }

      const requiredKwp = dailyKwh / (psh * pr);
      const panelCount = Math.ceil((requiredKwp * 1000) / panelWp);
      const actualKwp = (panelCount * panelWp) / 1000;
      const estDailyKwh = actualKwp * psh * pr;
      const estMonthlyKwh = estDailyKwh * 30;
      const estYearlyKwh = estDailyKwh * 365;
      const estAreaM2 = actualKwp * 5.2; // approx ~5.2 m²/kWp for modern mono-PERC

      const rawInvKw = actualKwp / dcRatio;
      const invKw = nextStandardRating(rawInvKw, STANDARD_PV_INVERTER_KW);

      // Cold-temperature Voc correction (typical -0.28%/°C relative to 25°C)
      const vocCoeff = -0.0028;
      const vocCold = panelVoc * (1 + vocCoeff * (minT - 25));
      const maxPanelsIn1000V = Math.floor(1000 / vocCold);

      // MPPT charge controller current sizing for battery systems (1.25 safety factor)
      const mpptRawA = ((actualKwp * 1000) / batV) * 1.25;
      const mpptRecA = nextStandardRating(mpptRawA, STANDARD_MPPT_A);

      // Optional battery storage estimate (50-80% DoD -> assume 80% LiFePO4 baseline)
      const batKwhUsable = sysType === 'on_grid' ? 0 : dailyKwh * autonomyDays;
      const batAhLi = sysType === 'on_grid' ? 0 : (batKwhUsable * 1000) / (batV * 0.8 * 0.92);

      const warnings: string[] = [];
      if (sysType !== 'on_grid' && mpptRecA > 200) {
        warnings.push(`Calculated MPPT current (${fNum(mpptRawA, 0)} A) is high at ${batV} V; use multiple MPPT controllers or a higher DC bus voltage.`);
      }
      if (actualKwp > 10 && sysType === 'on_grid') {
        warnings.push('Roof systems > 10 kWp typically require 3-phase inverter & utility net-metering approval (SREDA/BPDB/DESCO/DPDC guidelines in Bangladesh).');
      }

      const outputs = [
        { labelEn: 'Required PV Array Size', labelBn: 'প্রয়োজনীয় সোলার সাইজ', value: fNum(requiredKwp, 2), unit: 'kWp', primary: true, status: 'ok' as const },
        { labelEn: 'Panel Count & Actual Array', labelBn: 'প্যানেল সংখ্যা ও মোট kWp', value: `${panelCount} × ${panelWp} W = ${fNum(actualKwp, 2)} kWp`, primary: true },
        { labelEn: 'Est. Daily / Monthly Yield', labelBn: 'দৈনিক / মাসিক উৎপাদন', value: `${fNum(estDailyKwh, 1)} / ${fNum(estMonthlyKwh, 0)} kWh` },
        { labelEn: 'Est. Annual Yield', labelBn: 'বার্ষিক উৎপাদন', value: fNum(estYearlyKwh, 0), unit: 'kWh/yr' },
        { labelEn: 'Suggested Inverter Size', labelBn: 'প্রস্তাবিত ইনভার্টার', value: String(invKw), unit: 'kW' },
        { labelEn: 'Cold-Temp Panel Voc / Max per 1000V String', labelBn: 'Voc (শীতে) / সর্বোচ্চ সিরিজ', value: `${fNum(vocCold, 1)} V / ${maxPanelsIn1000V} panels` },
        { labelEn: 'Approx. Shadow-Free Roof Area', labelBn: 'আনুমানিক ছাদের জায়গা', value: fNum(estAreaM2, 1), unit: 'm²' },
      ];
      if (sysType !== 'on_grid') {
        outputs.push(
          { labelEn: `MPPT Controller (${batV} V, 1.25×)`, labelBn: 'MPPT কন্ট্রোলার', value: String(mpptRecA), unit: 'A' },
          { labelEn: 'Indicative LiFePO4 Battery Bank', labelBn: 'প্রস্তাবিত লিথিয়াম ব্যাটারি', value: `${fNum(batAhLi, 0)} Ah @ ${batV} V` }
        );
      }

      return {
        outputs,
        formulaSummary: 'kWp = Eday / (PSH × PR);  Voc(cold) = Voc × [1 + β(Tmin − 25)]',
        steps: [
          { title: 'PV array kWp', formula: 'Ppv = Eday / (PSH × PR)', substitution: `${dailyKwh} / (${psh} × ${fNum(pr, 2)})`, result: `${fNum(requiredKwp, 2)} kWp` },
          { title: 'Panel count', formula: 'N = ⌈Ppv × 1000 / Wp⌉', substitution: `⌈${fNum(requiredKwp * 1000, 0)} / ${panelWp}⌉`, result: `${panelCount} panels (${fNum(actualKwp, 2)} kWp)` },
          { title: 'Cold-temp Voc limit', formula: 'Voc(Tmin) = Voc × (1 − 0.0028 × (Tmin − 25))', substitution: `${panelVoc} × (1 − 0.0028 × (${minT} − 25))`, result: `${fNum(vocCold, 1)} V → max ${maxPanelsIn1000V} panels/string (1000 V)` },
        ],
        interpretation: `${panelCount}× ${panelWp} W panels (${fNum(actualKwp, 2)} kWp) paired with a ${invKw} kW inverter generate ~${fNum(estDailyKwh, 1)} kWh/day (~${fNum(estYearlyKwh, 0)} kWh/year).`,
        assumptions: [`PR = ${fNum(pr * 100, 0)}% includes shading, soiling, wiring & inverter losses`, 'Temp coefficient β = −0.28%/°C for Voc check', 'Approx. 5.2 m²/kWp roof footprint'],
        limitations: ['Site irradiance varies seasonally; use PVsyst/PVGIS for bankable yield reports.', 'Verify wind uplift, roof dead load, DC combiner fuses, and Type 2 DC/AC SPDs.'],
        warnings,
        standardRefs: [{ code: 'IEC 62548', edition: '2016' }, { code: 'IEC 60364-7-712', edition: '2017' }, { code: 'BNBC 2020' }],
        requiresProVerification: true,
        status: warnings.length > 0 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'solar_dc_cable_vd',
    category: 'solar_battery',
    titleEn: 'Solar / Battery DC Cable Voltage Drop',
    titleBn: 'সোলার / ব্যাটারি ডিসি কেবল ভোল্টেজ ড্রপ',
    subtitleEn: 'DC string & battery cable cross-section, voltage drop (V & %) and power loss',
    subtitleBn: 'ডিসি স্ট্রিং ও ব্যাটারি কেবল সাইজ, ভোল্টেজ ড্রপ ও পাওয়ার লস',
    keywords: ['dc cable', 'solar cable', 'voltage drop', 'battery cable', 'pv string', 'loss'],
    phaseSupport: 'dc',
    standardRefs: [
      { code: 'IEC 62930', edition: '2017', note: 'Electric cables for photovoltaic systems' },
      { code: 'IEC 60364-7-712', edition: '2017', note: 'Keep PV DC voltage drop low (typically ≤ 1–2%)' },
    ],
    requiresProVerification: true,
    fields: [
      { key: 'voltageV', labelEn: 'DC Operating Voltage', labelBn: 'ডিসি ভোল্টেজ', type: 'number', unit: 'V', defaultValue: 48, min: 1 },
      { key: 'currentA', labelEn: 'DC Current', labelBn: 'ডিসি কারেন্ট', type: 'number', unit: 'A', defaultValue: 40, min: 0.1 },
      { key: 'oneWayLenM', labelEn: 'One-Way Cable Length', labelBn: 'একমুখী দৈর্ঘ্য', type: 'number', unit: 'm', imperialUnit: 'ft', toImperial: (m) => m * 3.28084, fromImperial: (ft) => ft / 3.28084, defaultValue: 10, min: 0.2 },
      { key: 'material', labelEn: 'Conductor Material', labelBn: 'পরিবাহী', type: 'select', defaultValue: 'copper', options: [
        { value: 'copper', labelEn: 'Tinned / Annealed Copper' },
        { value: 'aluminium', labelEn: 'Aluminium' },
      ] },
      { key: 'maxVdPct', labelEn: 'Max Allowed Voltage Drop', labelBn: 'সর্বোচ্চ ভোল্টেজ ড্রপ', type: 'number', unit: '%', defaultValue: 2, min: 0.2, max: 10 },
      { key: 'tempC', labelEn: 'Cable Operating Temp', labelBn: 'কেবলের তাপমাত্রা', type: 'number', unit: '°C', defaultValue: 60, min: 10, max: 90 },
    ],
    compute: (inputs) => {
      const V = nVal(inputs, 'voltageV');
      const I = nVal(inputs, 'currentA');
      const L = nVal(inputs, 'oneWayLenM');
      const mat = sVal(inputs, 'material', 'copper') === 'aluminium' ? 'aluminium' : 'copper';
      const maxVdPct = nVal(inputs, 'maxVdPct', 2);
      const T = nVal(inputs, 'tempC', 60);

      if (V <= 0 || I <= 0 || L <= 0 || maxVdPct <= 0) {
        return errResult('Voltage, current, length, and max voltage drop must be greater than 0.');
      }
      const props = CONDUCTOR_PROPS[mat];
      const rhoT = props.rho20 * (1 + props.alpha * (T - 20));
      const maxVdV = (V * maxVdPct) / 100;
      const minAreaMm2 = (2 * L * I * rhoT) / maxVdV;
      const stdArea = nextStandardRating(minAreaMm2, STANDARD_SOLAR_CABLE_MM2);
      const actualVdV = (2 * L * I * rhoT) / stdArea;
      const actualVdPct = (actualVdV / V) * 100;
      const lossW = I * actualVdV;
      const exceedsMaxTable = minAreaMm2 > STANDARD_SOLAR_CABLE_MM2[STANDARD_SOLAR_CABLE_MM2.length - 1];

      return {
        outputs: [
          { labelEn: 'Minimum Calculated Area', labelBn: 'সর্বনিম্ন কেবল সাইজ', value: fNum(minAreaMm2, 2), unit: 'mm²', primary: true },
          { labelEn: 'Recommended Standard Size', labelBn: 'প্রস্তাবিত স্ট্যান্ডার্ড সাইজ', value: exceedsMaxTable ? `>${stdArea} (use parallel)` : `${stdArea}`, unit: 'mm²', primary: true, status: actualVdPct <= maxVdPct ? 'ok' : 'danger' },
          { labelEn: 'Actual Voltage Drop (round-trip)', labelBn: 'প্রকৃত ভোল্টেজ ড্রপ', value: `${fNum(actualVdV, 2)} V (${fNum(actualVdPct, 2)}%)`, status: actualVdPct <= maxVdPct ? 'ok' : 'warning' },
          { labelEn: 'Cable Power Loss (both leads)', labelBn: 'কেবল পাওয়ার লস', value: fNum(lossW, 1), unit: 'W' },
          { labelEn: 'Max Allowed Drop', labelBn: 'অনুমোদিত ড্রপ', value: `${fNum(maxVdV, 2)} V (${maxVdPct}%)` },
        ],
        formulaSummary: 'ΔV = (2 × L × I × ρT) / A;  Amin = (2 × L × I × ρT) / ΔVmax',
        steps: [
          { title: 'Resistivity at operating temperature', formula: 'ρT = ρ20 × [1 + α(T − 20)]', substitution: `${props.rho20} × [1 + ${props.alpha} × (${T} − 20)]`, result: `${fNum(rhoT, 5)} Ω·mm²/m` },
          { title: 'Minimum conductor area (2×L round-trip)', formula: 'Amin = (2 × L × I × ρT) / ΔVmax', substitution: `(2 × ${L} × ${I} × ${fNum(rhoT, 5)}) / ${fNum(maxVdV, 2)}`, result: `${fNum(minAreaMm2, 2)} mm² → ${stdArea} mm²` },
          { title: 'Actual drop & loss', formula: 'ΔV = (2 × L × I × ρT) / A;  Ploss = I × ΔV', substitution: `A = ${stdArea} mm²`, result: `${fNum(actualVdV, 2)} V (${fNum(actualVdPct, 2)}%), ${fNum(lossW, 1)} W` },
        ],
        interpretation: `Use ${stdArea} mm² ${mat} DC cable to keep round-trip voltage drop at ${fNum(actualVdPct, 2)}% (within ${maxVdPct}% limit) and loss at ${fNum(lossW, 1)} W.`,
        assumptions: ['Factor 2 covers positive + negative conductors', 'Verify ampacity separately for UV/rooftop/ambient derating'],
        limitations: ['For outdoor PV arrays, specify UV-resistant, double-insulated EN 50618 / IEC 62930 H1Z2Z2-K solar cable.'],
        warnings: exceedsMaxTable ? ['Required area exceeds 120 mm²; run parallel conductors or raise DC bus voltage.'] : [],
        standardRefs: [{ code: 'IEC 62930', edition: '2017' }, { code: 'IEC 60364-7-712', edition: '2017' }],
        requiresProVerification: true,
        status: exceedsMaxTable || actualVdPct > maxVdPct ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'lighting_lux_lumen',
    category: 'lighting_equipment',
    titleEn: 'Lighting Lux / Lumen & LED Fixture Sizing',
    titleBn: 'লাইটিং লাক্স, লুমেন ও LED ফিক্সচার সাইজিং',
    subtitleEn: 'Lumen method fixture count, illuminance (lux), LPD (W/m²) & circuit breaker sizing',
    subtitleBn: 'রুমের লাক্স/লুমেন হিসাব, LED লাইটের সংখ্যা ও সার্কিট ব্রেকার',
    keywords: ['lighting', 'lux', 'lumen', 'led', 'fixture', 'lpd', 'uf', 'mf', 'room', 'office'],
    phaseSupport: '1ph',
    standardRefs: [
      { code: 'IEC / EN 12464-1', edition: '2021', note: 'Lighting of indoor work places (target lux)' },
      { code: 'BNBC 2020', edition: '2020', note: 'Verify Part 8 Ch. 1 lighting requirements' },
      { code: 'IES HB-10', note: 'Lumen method (zonal cavity) baseline' },
    ],
    requiresProVerification: false,
    fields: [
      { key: 'lengthM', labelEn: 'Room Length', labelBn: 'রুমের দৈর্ঘ্য', type: 'number', unit: 'm', imperialUnit: 'ft', toImperial: (m) => m * 3.28084, fromImperial: (ft) => ft / 3.28084, defaultValue: 10, min: 0.5 },
      { key: 'widthM', labelEn: 'Room Width', labelBn: 'রুমের প্রস্থ', type: 'number', unit: 'm', imperialUnit: 'ft', toImperial: (m) => m * 3.28084, fromImperial: (ft) => ft / 3.28084, defaultValue: 6, min: 0.5 },
      { key: 'targetLux', labelEn: 'Target Illuminance (Lux)', labelBn: 'কাঙ্ক্ষিত লাক্স (অফিস 300–500)', type: 'number', unit: 'lx', defaultValue: 400, min: 10, max: 3000 },
      { key: 'fixtureLm', labelEn: 'Lumen per Fixture', labelBn: 'প্রতি ফিক্সচারে লুমেন', type: 'number', unit: 'lm', defaultValue: 3600, min: 100 },
      { key: 'fixtureW', labelEn: 'Wattage per Fixture', labelBn: 'প্রতি ফিক্সচারে ওয়াট', type: 'number', unit: 'W', defaultValue: 36, min: 1 },
      { key: 'uf', labelEn: 'Utilization Factor (UF)', labelBn: 'ইউটিলাইজেশন ফ্যাক্টর (0.5–0.8)', type: 'number', defaultValue: 0.65, min: 0.2, max: 1 },
      { key: 'mf', labelEn: 'Maintenance Factor (MF)', labelBn: 'মেইনটেন্যান্স ফ্যাক্টর (0.7–0.9)', type: 'number', defaultValue: 0.8, min: 0.4, max: 1 },
      { key: 'voltageV', labelEn: 'Circuit Voltage (1Φ)', labelBn: 'সার্কিট ভোল্টেজ', type: 'number', unit: 'V', defaultValue: 230, min: 100, max: 277 },
      { key: 'pf', labelEn: 'LED Driver Power Factor', labelBn: 'পাওয়ার ফ্যাক্টর', type: 'number', defaultValue: 0.9, min: 0.5, max: 1 },
    ],
    compute: (inputs, profile) => {
      const L = nVal(inputs, 'lengthM');
      const W = nVal(inputs, 'widthM');
      const lux = nVal(inputs, 'targetLux');
      const lm = nVal(inputs, 'fixtureLm');
      const watt = nVal(inputs, 'fixtureW');
      const uf = nVal(inputs, 'uf', 0.65);
      const mf = nVal(inputs, 'mf', 0.8);
      const V = nVal(inputs, 'voltageV', profile.defaultLv1Ph);
      const pf = nVal(inputs, 'pf', 0.9);

      if (L <= 0 || W <= 0 || lux <= 0 || lm <= 0 || watt <= 0 || uf <= 0 || uf > 1 || mf <= 0 || mf > 1 || V <= 0 || pf <= 0 || pf > 1) {
        return errResult('Check room dimensions, lux, lumen, wattage, and ensure UF/MF/PF are between 0 and 1.');
      }

      const areaM2 = L * W;
      const totalLumensReq = (lux * areaM2) / (uf * mf);
      const exactN = totalLumensReq / lm;
      const count = Math.ceil(exactN);
      const achievedLux = (count * lm * uf * mf) / areaM2;
      const totalW = count * watt;
      const lpd = totalW / areaM2;
      const currentA = totalW / (V * pf);
      const breakerA = nextStandardRating(Math.max(6, currentA * 1.25), STANDARD_BREAKER_RATINGS_A);
      const efficacy = lm / watt;

      // Grid suggestion
      const cols = Math.max(1, Math.round(Math.sqrt((count * L) / W)));
      const rows = Math.ceil(count / cols);

      const warnings: string[] = [];
      if (lpd > 12) warnings.push(`Lighting Power Density (${fNum(lpd, 1)} W/m²) is relatively high; consider higher-efficacy LED fixtures (>120 lm/W).`);

      return {
        outputs: [
          { labelEn: 'Required LED Fixtures', labelBn: 'প্রয়োজনীয় লাইটের সংখ্যা', value: `${count} fixtures`, primary: true, status: 'ok' },
          { labelEn: 'Achieved Illuminance', labelBn: 'প্রাপ্ত লাক্স', value: fNum(achievedLux, 0), unit: 'lux', primary: true },
          { labelEn: 'Suggested Ceiling Grid', labelBn: 'প্রস্তাবিত গ্রিড', value: `${rows} × ${cols} (${rows * cols} slots)` },
          { labelEn: 'Total Lighting Load', labelBn: 'মোট লাইটিং লোড', value: fNum(totalW, 0), unit: 'W' },
          { labelEn: 'Lighting Power Density (LPD)', labelBn: 'পাওয়ার ডেনসিটি', value: fNum(lpd, 2), unit: 'W/m²' },
          { labelEn: 'Circuit Current & Suggested MCB', labelBn: 'কারেন্ট ও ব্রেকার', value: `${fNum(currentA, 2)} A → ${breakerA} A (1Φ)` },
          { labelEn: 'Fixture Efficacy', labelBn: 'ফিক্সচার এফিকেসি', value: fNum(efficacy, 1), unit: 'lm/W' },
        ],
        formulaSummary: 'N = (E × A) / (Φ × UF × MF)',
        steps: [
          { title: 'Floor area', formula: 'A = L × W', substitution: `${L} × ${W}`, result: `${fNum(areaM2, 2)} m²` },
          { title: 'Total required lumens', formula: 'Φtotal = (E × A) / (UF × MF)', substitution: `(${lux} × ${fNum(areaM2, 2)}) / (${uf} × ${mf})`, result: `${fNum(totalLumensReq, 0)} lm` },
          { title: 'Fixture count', formula: 'N = ⌈Φtotal / Φfixture⌉', substitution: `⌈${fNum(totalLumensReq, 0)} / ${lm}⌉`, result: `${count} fixtures (${fNum(achievedLux, 0)} lux achieved)` },
          { title: 'Circuit current', formula: 'I = Ptotal / (V × PF)', substitution: `${totalW} / (${V} × ${pf})`, result: `${fNum(currentA, 2)} A` },
        ],
        interpretation: `Install ${count} LED fixtures (layout ~${rows}×${cols}) across ${fNum(areaM2, 1)} m² for ~${fNum(achievedLux, 0)} lux. Total load is ${totalW} W (${fNum(lpd, 2)} W/m²).`,
        assumptions: ['Uniform horizontal work-plane illuminance', `UF = ${uf}, MF = ${mf}`, 'Typical target lux: corridor 100, office 300–500, lab/drawing 500–750'],
        limitations: ['Lumen method omits furniture shadows, wall reflectance specifics, and glare (UGR); use DIALux for precision layouts.'],
        warnings,
        standardRefs: [{ code: 'EN 12464-1', edition: '2021' }, { code: 'BNBC 2020' }],
        requiresProVerification: false,
        status: warnings.length > 0 ? 'warning' : 'ok',
      };
    },
  },
  {
    id: 'equipment_watt_cost',
    category: 'lighting_equipment',
    titleEn: 'Appliance / Equipment Wattage & Cost Estimator',
    titleBn: 'যন্ত্রপাতির ওয়াট, ইউনিট ও বিদ্যুৎ বিল হিসাব',
    subtitleEn: 'Fan, heater, pump & equipment current, kWh usage, cost & CO₂ estimate',
    subtitleBn: 'ফ্যান, হিটার, পাম্প ও যন্ত্রপাতির কারেন্ট, ইউনিট ও মাসিক বিল',
    keywords: ['appliance', 'fan', 'heater', 'pump', 'watt', 'kwh', 'bill', 'cost', 'equipment', 'co2'],
    phaseSupport: 'both',
    standardRefs: [
      { code: 'IEC 60038', note: 'Standard voltage definitions' },
      { code: 'IEA', note: 'Indicative grid emission factor ~0.62 kg CO₂/kWh for Bangladesh' },
    ],
    requiresProVerification: false,
    fields: [
      { key: 'preset', labelEn: 'Equipment Preset (optional reference)', labelBn: 'যন্ত্রপাতির উদাহরণ', type: 'select', defaultValue: 'custom', options: [
        { value: 'custom', labelEn: 'Custom Equipment' },
        { value: 'fan', labelEn: 'Ceiling Fan (~75 W)' },
        { value: 'heater', labelEn: 'Water / Room Heater (~2000 W)' },
        { value: 'pump', labelEn: 'Domestic Water Pump (~750 W)' },
        { value: 'ac', labelEn: '1.5 Ton Split AC (~1500 W)' },
        { value: 'pc', labelEn: 'Workstation PC (~250 W)' },
      ] },
      { key: 'powerW', labelEn: 'Power per Unit', labelBn: 'প্রতিটির ক্ষমতা', type: 'number', unit: 'W', defaultValue: 750, min: 1 },
      { key: 'qty', labelEn: 'Quantity', labelBn: 'সংখ্যা', type: 'number', defaultValue: 2, min: 1 },
      { key: 'hoursPerDay', labelEn: 'Running Hours / Day', labelBn: 'দৈনিক চালু থাকার সময়', type: 'number', unit: 'h', defaultValue: 6, min: 0.1, max: 24 },
      { key: 'daysPerMonth', labelEn: 'Operating Days / Month', labelBn: 'মাসে চালু দিন', type: 'number', unit: 'days', defaultValue: 26, min: 1, max: 31 },
      { key: 'phase', labelEn: 'Supply Phase', labelBn: 'ফেজ', type: 'select', defaultValue: '1ph', options: [
        { value: '1ph', labelEn: 'Single Phase (1Φ)' },
        { value: '3ph', labelEn: 'Three Phase (3Φ)' },
      ] },
      { key: 'voltageV', labelEn: 'Line Voltage', labelBn: 'ভোল্টেজ', type: 'number', unit: 'V', defaultValue: 230, min: 12 },
      { key: 'pf', labelEn: 'Power Factor', labelBn: 'পাওয়ার ফ্যাক্টর', type: 'number', defaultValue: 0.85, min: 0.3, max: 1 },
      { key: 'tariff', labelEn: 'Tariff Rate (per kWh)', labelBn: 'প্রতি ইউনিট দর (৳)', type: 'number', unit: '৳/kWh', defaultValue: 10.5, min: 0 },
    ],
    compute: (inputs) => {
      const powerW = nVal(inputs, 'powerW');
      const qty = Math.round(nVal(inputs, 'qty', 1));
      const hDay = nVal(inputs, 'hoursPerDay');
      const dMo = nVal(inputs, 'daysPerMonth', 30);
      const phase = sVal(inputs, 'phase', '1ph');
      const V = nVal(inputs, 'voltageV', 230);
      const pf = nVal(inputs, 'pf', 0.85);
      const rate = nVal(inputs, 'tariff', 0);

      if (powerW <= 0 || qty <= 0 || hDay <= 0 || hDay > 24 || dMo <= 0 || dMo > 31 || V <= 0 || pf <= 0 || pf > 1 || rate < 0) {
        return errResult('Verify positive power/quantity/voltage, hours (≤24), days (≤31), PF (≤1), and non-negative tariff.');
      }

      const totalW = powerW * qty;
      const totalKw = totalW / 1000;
      const totalKva = totalKw / pf;
      const currentA = phase === '3ph' ? totalW / (Math.sqrt(3) * V * pf) : totalW / (V * pf);
      const dailyKwh = totalKw * hDay;
      const monthlyKwh = dailyKwh * dMo;
      const yearlyKwh = monthlyKwh * 12;
      const monthlyCost = monthlyKwh * rate;
      const yearlyCost = yearlyKwh * rate;
      const co2KgMo = monthlyKwh * 0.62;

      return {
        outputs: [
          { labelEn: 'Monthly Energy Usage', labelBn: 'মাসিক বিদ্যুৎ ব্যবহার', value: fNum(monthlyKwh, 2), unit: 'kWh', primary: true, status: 'ok' },
          { labelEn: 'Estimated Monthly Cost', labelBn: 'সম্ভাব্য মাসিক বিল', value: `৳ ${fNum(monthlyCost, 2)}`, primary: true },
          { labelEn: 'Total Load (kW / kVA)', labelBn: 'মোট লোড', value: `${fNum(totalKw, 2)} kW / ${fNum(totalKva, 2)} kVA` },
          { labelEn: 'Total Operating Current', labelBn: 'মোট কারেন্ট', value: fNum(currentA, 2), unit: 'A' },
          { labelEn: 'Daily / Yearly Energy', labelBn: 'দৈনিক / বার্ষিক এনার্জি', value: `${fNum(dailyKwh, 2)} / ${fNum(yearlyKwh, 0)} kWh` },
          { labelEn: 'Estimated Yearly Cost', labelBn: 'বার্ষিক বিল', value: `৳ ${fNum(yearlyCost, 0)}` },
          { labelEn: 'Indicative CO₂ Footprint', labelBn: 'আনুমানিক CO₂ নির্গমন', value: fNum(co2KgMo, 1), unit: 'kg/mo' },
        ],
        formulaSummary: 'E = (P × Qty / 1000) × h × days;  Cost = E × Tariff',
        steps: [
          { title: 'Total active & apparent power', formula: 'Ptot = P × Qty;  S = Ptot / PF', substitution: `${powerW} × ${qty} = ${totalW} W;  ${fNum(totalKw, 2)} / ${pf}`, result: `${fNum(totalKw, 2)} kW (${fNum(totalKva, 2)} kVA)` },
          { title: 'Line current', formula: phase === '3ph' ? 'I = P / (√3 × V × PF)' : 'I = P / (V × PF)', substitution: `${totalW} / (${phase === '3ph' ? '1.732 × ' : ''}${V} × ${pf})`, result: `${fNum(currentA, 2)} A` },
          { title: 'Monthly kWh & cost', formula: 'Emo = kW × h × d;  Cost = Emo × Rate', substitution: `${fNum(totalKw, 2)} × ${hDay} × ${dMo}`, result: `${fNum(monthlyKwh, 2)} kWh → ৳ ${fNum(monthlyCost, 2)}` },
        ],
        interpretation: `${qty} unit(s) × ${powerW} W running ${hDay} h/day × ${dMo} days/month consumes ${fNum(monthlyKwh, 2)} kWh/month (~৳ ${fNum(monthlyCost, 2)}/month at ৳ ${rate}/kWh).`,
        assumptions: ['Flat tariff rate (excludes demand charge, VAT & slab tiers)', 'Constant rated load during running hours', 'CO₂ factor 0.62 kg/kWh indicative'],
        limitations: ['Inductive motor/pump equipment draws higher starting current (5–7×) than running current shown here.'],
        warnings: [],
        standardRefs: [{ code: 'IEC 60038' }],
        requiresProVerification: false,
        status: 'ok',
      };
    },
  },
];
