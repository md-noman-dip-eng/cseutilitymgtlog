import type { CalcCategoryId, CalcDefinition } from './types';
import { CABLE_CALCULATORS } from './cableCalculators';
import { POWER_LOAD_CALCULATORS } from './powerLoadCalculators';
import { BUSBAR_TRANSFORMER_CALCULATORS } from './busbarTransformerCalculators';
import { PROTECTION_MOTOR_CALCULATORS } from './protectionMotorCalculators';
import { EARTHING_HVAC_CALCULATORS } from './earthingHvacCalculators';
import { ELECTRONICS_SEMI_CALCULATORS } from './electronicsSemiCalculators';
import { SOLAR_LIGHTING_CALCULATORS } from './solarLightingCalculators';

export { CALC_CATEGORIES, STANDARD_PROFILES } from './standards';
export * from './types';

export const ALL_CALCULATORS: CalcDefinition[] = [
  ...CABLE_CALCULATORS,
  ...POWER_LOAD_CALCULATORS,
  ...BUSBAR_TRANSFORMER_CALCULATORS,
  ...PROTECTION_MOTOR_CALCULATORS,
  ...EARTHING_HVAC_CALCULATORS,
  ...ELECTRONICS_SEMI_CALCULATORS,
  ...SOLAR_LIGHTING_CALCULATORS,
];

export function getCalculatorById(id: string): CalcDefinition | undefined {
  return ALL_CALCULATORS.find((c) => c.id === id);
}

export function getCalculatorsByCategory(category: CalcCategoryId): CalcDefinition[] {
  return ALL_CALCULATORS.filter((c) => c.category === category);
}

export function searchCalculators(
  query: string,
  category?: CalcCategoryId | 'all'
): CalcDefinition[] {
  const q = query.trim().toLowerCase();
  return ALL_CALCULATORS.filter((calc) => {
    if (category && category !== 'all' && calc.category !== category) return false;
    if (!q) return true;
    const haystack = [
      calc.titleEn,
      calc.titleBn ?? '',
      calc.subtitleEn,
      calc.subtitleBn ?? '',
      calc.category,
      ...calc.keywords,
      ...calc.standardRefs.map((r) => r.code),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function getDefaultInputs(calc: CalcDefinition): Record<string, number | string | boolean> {
  const out: Record<string, number | string | boolean> = {};
  for (const field of calc.fields) {
    out[field.key] = field.defaultValue;
  }
  return out;
}
