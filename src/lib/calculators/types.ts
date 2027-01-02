export type CalcCategoryId =
  | 'cable'
  | 'load_power'
  | 'busbar'
  | 'transformer'
  | 'protection'
  | 'motor'
  | 'earthing'
  | 'hvac'
  | 'electronics'
  | 'semiconductor'
  | 'solar_battery'
  | 'lighting_equipment';

export type StandardProfileId = 'BNBC_2020' | 'IEC' | 'NEC_NFPA70' | 'BS_7671' | 'IEEE';

export type UnitSystem = 'SI' | 'IMPERIAL';

export interface CalcCategoryMeta {
  id: CalcCategoryId;
  code: string;
  labelEn: string;
  labelBn: string;
  descEn: string;
  descBn: string;
  iconName: string;
}

export interface StandardProfileMeta {
  id: StandardProfileId;
  label: string;
  region: string;
  defaultFreqHz: number;
  defaultLv1Ph: number;
  defaultLv3Ph: number;
  vdLimitLightingPct: number;
  vdLimitPowerPct: number;
  defaultAmbientC: number;
  note: string;
}

export interface FieldOption {
  value: string;
  labelEn: string;
  labelBn?: string;
}

export interface CalcFieldDef {
  key: string;
  labelEn: string;
  labelBn?: string;
  type: 'number' | 'select' | 'checkbox' | 'text';
  unit?: string;
  imperialUnit?: string;
  /** Converts SI input value -> Imperial display value */
  toImperial?: (si: number) => number;
  /** Converts Imperial input value -> SI calculation value */
  fromImperial?: (imp: number) => number;
  defaultValue: number | string | boolean;
  min?: number;
  max?: number;
  step?: number | 'any';
  required?: boolean;
  options?: FieldOption[];
  helpEn?: string;
  helpBn?: string;
}

export type CalcStatus = 'ok' | 'warning' | 'danger';

export interface CalcOutputItem {
  labelEn: string;
  labelBn?: string;
  value: string;
  unit?: string;
  primary?: boolean;
  status?: CalcStatus;
}

export interface CalcStep {
  title: string;
  formula: string;
  substitution: string;
  result: string;
}

export interface StandardRef {
  code: string;
  edition?: string;
  clause?: string;
  note?: string;
}

export interface CalcVisualData {
  type: 'resistor_bands';
  bands: { color: string; label: string; meaning: string }[];
  formattedValue: string;
  toleranceText: string;
}

export interface CalcResult {
  outputs: CalcOutputItem[];
  formulaSummary: string;
  steps: CalcStep[];
  interpretation: string;
  assumptions: string[];
  limitations: string[];
  warnings: string[];
  standardRefs: StandardRef[];
  requiresProVerification: boolean;
  status: CalcStatus;
  error?: string;
  visual?: CalcVisualData;
}

export type CalcInputs = Record<string, number | string | boolean>;

export interface CalcDefinition {
  id: string;
  category: CalcCategoryId;
  titleEn: string;
  titleBn?: string;
  subtitleEn: string;
  subtitleBn?: string;
  keywords: string[];
  phaseSupport?: '1ph' | '3ph' | 'both' | 'dc' | 'general';
  standardRefs: StandardRef[];
  requiresProVerification?: boolean;
  fields: CalcFieldDef[];
  compute: (inputs: CalcInputs, profile: StandardProfileMeta) => CalcResult;
}

export interface SavedCalculation {
  id: string;
  calcId: string;
  calcTitle: string;
  category: CalcCategoryId;
  standardProfile: StandardProfileId;
  inputs: CalcInputs;
  outputs: CalcOutputItem[];
  formulaSummary: string;
  status: CalcStatus;
  createdAt: string;
  note?: string;
}

export const ENGINEERING_DISCLAIMER_EN =
  'These calculators are engineering assistance tools. Final electrical design, equipment selection, protection coordination, and installation must be verified by a qualified electrical engineer according to applicable local regulations and manufacturer documentation.';

export const ENGINEERING_DISCLAIMER_BN =
  'এই ক্যালকুলেটরগুলো ইঞ্জিনিয়ারিং সহায়তার জন্য তৈরি। চূড়ান্ত ডিজাইন, যন্ত্রপাতি নির্বাচন, প্রোটেকশন কো-অর্ডিনেশন ও ইনস্টলেশন অবশ্যই একজন যোগ্য ইলেকট্রিক্যাল ইঞ্জিনিয়ার দ্বারা স্থানীয় বিধিমালা ও ম্যানুফ্যাকচারার ডেটাশিট অনুযায়ী যাচাই করতে হবে।';
