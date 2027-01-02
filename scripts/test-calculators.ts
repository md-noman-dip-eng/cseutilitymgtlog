import assert from 'node:assert/strict';
import {
  ALL_CALCULATORS,
  CALC_CATEGORIES,
  STANDARD_PROFILES,
  getCalculatorById,
  getDefaultInputs,
} from '../src/lib/calculators/index.ts';

const profile = STANDARD_PROFILES.BNBC_2020;

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function hasBadNumber(text: string): boolean {
  return /\bNaN\b|\bInfinity\b|-Infinity/.test(text);
}

// 1. Structural integrity of all 12 categories and unique IDs
test('All 12 categories A-L exist and have at least one calculator', () => {
  assert.equal(CALC_CATEGORIES.length, 12);
  for (const cat of CALC_CATEGORIES) {
    const count = ALL_CALCULATORS.filter((c) => c.category === cat.id).length;
    assert.ok(count >= 1, `Category ${cat.code} (${cat.id}) has no calculators`);
  }
});

test('All calculator IDs are unique', () => {
  const seen = new Set<string>();
  for (const calc of ALL_CALCULATORS) {
    assert.ok(!seen.has(calc.id), `Duplicate calculator ID: ${calc.id}`);
    seen.add(calc.id);
  }
});

// 2. Smoke-test every calculator on defaults & all standard profiles
test('Every calculator computes cleanly with defaults and zero NaN/Infinity', () => {
  for (const calc of ALL_CALCULATORS) {
    const defaults = getDefaultInputs(calc);
    for (const p of Object.values(STANDARD_PROFILES)) {
      const res = calc.compute(defaults, p);
      assert.ok(res && typeof res.status === 'string', `${calc.id} missing status`);
      assert.ok(!res.error, `${calc.id} returned unexpected error on defaults: ${res.error}`);
      assert.ok(res.outputs.length >= 1, `${calc.id} returned empty outputs`);
      assert.ok(res.formulaSummary.length > 0, `${calc.id} missing formulaSummary`);
      assert.ok(res.interpretation.length > 0, `${calc.id} missing interpretation`);
      for (const out of res.outputs) {
        assert.ok(!hasBadNumber(String(out.value)), `${calc.id} output "${out.labelEn}" contains NaN/Infinity: ${out.value}`);
      }
      for (const step of res.steps) {
        assert.ok(!hasBadNumber(step.result), `${calc.id} step "${step.title}" contains NaN/Infinity: ${step.result}`);
      }
    }
  }
});

// 3. Invalid input handling (zero / negative / PF > 1)
test('Core calculators handle invalid inputs gracefully (danger + error, no throw)', () => {
  const cases: { id: string; overrides: Record<string, number | string | boolean> }[] = [
    { id: 'cable_sizing', overrides: { voltage: 0, loadKw: -5 } },
    { id: 'cable_sizing', overrides: { pf: 1.5 } },
    { id: 'power_1ph_3ph', overrides: { voltageV: 0 } },
    { id: 'power_1ph_3ph', overrides: { pf: 1.2 } },
    { id: 'transformer_sizing_efficiency', overrides: { loadKw: -100 } },
    { id: 'capacitor_bank_pfc', overrides: { pf1: 0.95, pf2: 0.9 } },
    { id: 'motor_flc_starter_vfd', overrides: { effPct: 0 } },
    { id: 'battery_bank_sizing', overrides: { loadW: 0 } },
    { id: 'solar_pv_system_sizing', overrides: { psh: 0 } },
    { id: 'lighting_lux_lumen', overrides: { uf: 1.4 } },
    { id: 'equipment_watt_cost', overrides: { hoursPerDay: 30 } },
  ];
  for (const tc of cases) {
    const calc = getCalculatorById(tc.id);
    assert.ok(calc, `Missing calculator ${tc.id}`);
    const res = calc.compute({ ...getDefaultInputs(calc), ...tc.overrides }, profile);
    assert.equal(res.status, 'danger', `${tc.id} should return status=danger for invalid inputs`);
    assert.ok(res.error && res.error.length > 0, `${tc.id} should return descriptive error`);
  }
});

// 4. Formula accuracy spot-checks
test('1-Phase / 3-Phase power accuracy', () => {
  const calc = getCalculatorById('power_1ph_3ph')!;
  const res3 = calc.compute(
    { ...getDefaultInputs(calc), phase: '3ph', solveFrom: 'kw_v_pf', voltageV: 400, kw: 100, pf: 0.8, efficiencyPct: 100 },
    profile
  );
  // I = 100000 / (sqrt(3) * 400 * 0.8) = 180.422 A
  const curOut = res3.outputs.find((o) => o.labelEn.toLowerCase().includes('current'));
  assert.ok(curOut, 'Current output missing');
  const numeric = Number(String(curOut.value).replace(/,/g, ''));
  assert.ok(Math.abs(numeric - 180.42) < 0.25, `Expected ~180.42 A, got ${numeric}`);

  const res1 = calc.compute(
    { ...getDefaultInputs(calc), phase: '1ph', solveFrom: 'kw_v_pf', voltageV: 230, kw: 2.3, pf: 1.0, efficiencyPct: 100 },
    profile
  );
  const cur1 = res1.outputs.find((o) => o.labelEn.toLowerCase().includes('current'));
  const num1 = Number(String(cur1!.value).replace(/,/g, ''));
  assert.ok(Math.abs(num1 - 10) < 0.05, `Expected 10 A, got ${num1}`);
});

test('Capacitor bank PFC sizing accuracy', () => {
  const calc = getCalculatorById('capacitor_bank_pfc')!;
  const res = calc.compute(
    { ...getDefaultInputs(calc), loadKw: 100, pf1: 0.75, pf2: 0.95 },
    profile
  );
  // Qc = 100 * (tan(acos(0.75)) - tan(acos(0.95))) = 100 * (0.8819 - 0.3287) = 55.32 kVAR
  const qcOut = res.outputs[0];
  const val = Number(String(qcOut.value).replace(/,/g, ''));
  assert.ok(Math.abs(val - 55.32) < 0.5, `Expected ~55.32 kVAR, got ${val}`);
});

test('Battery backup time accuracy', () => {
  const calc = getCalculatorById('battery_bank_sizing')!;
  const res = calc.compute(
    {
      ...getDefaultInputs(calc),
      mode: 'backup',
      loadW: 1000,
      sysV: 48,
      existingAh: 100,
      invEffPct: 100,
      dodPct: 80,
      ambientC: 25,
      chargeCurrentA: 20,
    },
    profile
  );
  // t = (100 * 48 * 0.8 * 1) / 1000 = 3.84 h
  assert.ok(res.outputs[0].value.includes('3.84'), `Expected 3.84 h, got ${res.outputs[0].value}`);
});

test('Solar PV sizing accuracy', () => {
  const calc = getCalculatorById('solar_pv_system_sizing')!;
  const res = calc.compute(
    {
      ...getDefaultInputs(calc),
      systemType: 'on_grid',
      dailyKwh: 20,
      psh: 5,
      prPct: 80,
      panelWp: 500,
    },
    profile
  );
  // kWp = 20 / (5 * 0.8) = 5.0 kWp -> 10 panels
  assert.equal(res.outputs[0].value, '5');
  assert.ok(res.outputs[1].value.includes('10 × 500 W'), `Expected 10 x 500 W, got ${res.outputs[1].value}`);
});

test('Lighting lumen method accuracy', () => {
  const calc = getCalculatorById('lighting_lux_lumen')!;
  const res = calc.compute(
    {
      ...getDefaultInputs(calc),
      lengthM: 10,
      widthM: 6,
      targetLux: 400,
      fixtureLm: 4000,
      fixtureW: 40,
      uf: 0.6,
      mf: 0.8,
      voltageV: 230,
      pf: 1,
    },
    profile
  );
  // N = ceil((400 * 60) / (4000 * 0.6 * 0.8)) = ceil(24000 / 1920) = ceil(12.5) = 13
  assert.equal(res.outputs[0].value, '13 fixtures');
});

test('Resistor color code returns visual SVG band data', () => {
  const calc = getCalculatorById('resistor_color_code')!;
  const res = calc.compute(getDefaultInputs(calc), profile);
  assert.ok(res.visual && res.visual.type === 'resistor_bands', 'Missing resistor_bands visual');
  assert.ok(res.visual.bands.length >= 4, 'Expected at least 4 color bands');
});

test('Equipment wattage & cost accuracy', () => {
  const calc = getCalculatorById('equipment_watt_cost')!;
  const res = calc.compute(
    {
      ...getDefaultInputs(calc),
      powerW: 1000,
      qty: 2,
      hoursPerDay: 5,
      daysPerMonth: 30,
      tariff: 10,
    },
    profile
  );
  // 2 kW * 5 h * 30 d = 300 kWh -> 3000 cost
  assert.ok(res.outputs[0].value.replace(/,/g, '') === '300', `Expected 300 kWh, got ${res.outputs[0].value}`);
  assert.ok(res.outputs[1].value.replace(/,/g, '').includes('3000'), `Expected 3000 cost, got ${res.outputs[1].value}`);
});

console.log(`\nALL ${passed} TEST SUITES PASSED (${ALL_CALCULATORS.length} calculators verified across ${Object.keys(STANDARD_PROFILES).length} standards).`);
