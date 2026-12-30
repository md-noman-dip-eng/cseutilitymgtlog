-- CSE Utility Log Management (SUMS) — Smart Energy Meter & 315 kVA Transformer Schema (PostgreSQL / Supabase)
-- Run this script once in Supabase SQL Editor, then run energy-transformer-rls.sql.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Transformer Specifications
CREATE TABLE IF NOT EXISTS public.transformer_details (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  capacity_kva NUMERIC(10,2) NOT NULL CHECK (capacity_kva > 0),
  hv_voltage TEXT NOT NULL DEFAULT '11 kV',
  lv_voltage TEXT NOT NULL DEFAULT '415 V',
  phase_type TEXT NOT NULL DEFAULT 'Three Phase',
  meter_name TEXT NOT NULL DEFAULT 'ST Energy Meter',
  no_load_loss_kw NUMERIC(10,3) CHECK (no_load_loss_kw IS NULL OR no_load_loss_kw >= 0),
  full_load_loss_kw NUMERIC(10,3) CHECK (full_load_loss_kw IS NULL OR full_load_loss_kw >= 0),
  location TEXT,
  installed_date DATE,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed 315 kVA main transformer specification (no tariff rates hardcoded)
INSERT INTO public.transformer_details (code, name, capacity_kva, hv_voltage, lv_voltage, phase_type, meter_name)
VALUES ('TR-315-MAIN', 'Main Substation Transformer 315 kVA', 315, '11 kV', '415 V', 'Three Phase', 'ST Energy Meter')
ON CONFLICT (code) DO NOTHING;

-- 2. Dynamic Date-Effective Electricity Tariffs (Admin managed, zero hardcoded rates)
CREATE TABLE IF NOT EXISTS public.electricity_tariffs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  effective_start DATE NOT NULL,
  effective_end DATE CHECK (effective_end IS NULL OR effective_end >= effective_start),
  peak_rate NUMERIC(10,4) CHECK (peak_rate IS NULL OR peak_rate >= 0),
  off_peak_rate NUMERIC(10,4) CHECK (off_peak_rate IS NULL OR off_peak_rate >= 0),
  flat_rate NUMERIC(10,4) CHECK (flat_rate IS NULL OR flat_rate >= 0),
  demand_charge NUMERIC(12,2) CHECK (demand_charge IS NULL OR demand_charge >= 0),
  demand_unit TEXT NOT NULL DEFAULT 'kw' CHECK (demand_unit IN ('kw','kva')),
  fixed_charge NUMERIC(12,2) CHECK (fixed_charge IS NULL OR fixed_charge >= 0),
  meter_rent NUMERIC(12,2) CHECK (meter_rent IS NULL OR meter_rent >= 0),
  pf_penalty_rate NUMERIC(10,4) CHECK (pf_penalty_rate IS NULL OR pf_penalty_rate >= 0),
  vat_percent NUMERIC(6,2) CHECK (vat_percent IS NULL OR (vat_percent >= 0 AND vat_percent <= 100)),
  other_charges NUMERIC(12,2) CHECK (other_charges IS NULL OR other_charges >= 0),
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_electricity_tariffs_dates ON public.electricity_tariffs (effective_start, effective_end);

-- 3. Daily Cumulative ST Energy Meter Readings
CREATE TABLE IF NOT EXISTS public.energy_meter_readings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transformer_id UUID REFERENCES public.transformer_details(id) ON DELETE RESTRICT,
  reading_date DATE UNIQUE NOT NULL,
  reading_time TIME,
  total_kwh NUMERIC(14,3) NOT NULL CHECK (total_kwh >= 0),
  peak_kwh NUMERIC(14,3) NOT NULL CHECK (peak_kwh >= 0),
  off_peak_kwh NUMERIC(14,3) NOT NULL CHECK (off_peak_kwh >= 0),
  kvah NUMERIC(14,3) CHECK (kvah IS NULL OR kvah >= 0),
  kvarh NUMERIC(14,3) CHECK (kvarh IS NULL OR kvarh >= 0),
  power_factor NUMERIC(4,3) CHECK (power_factor IS NULL OR (power_factor >= 0 AND power_factor <= 1)),
  load_kw NUMERIC(10,2) CHECK (load_kw IS NULL OR load_kw >= 0),
  meter_reset BOOLEAN NOT NULL DEFAULT false,
  reset_note TEXT,
  remarks TEXT,
  operator_name TEXT,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_energy_meter_readings_date ON public.energy_meter_readings (reading_date DESC);

-- 4. Transformer Performance Snapshots
CREATE TABLE IF NOT EXISTS public.transformer_performance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transformer_id UUID REFERENCES public.transformer_details(id) ON DELETE CASCADE,
  reading_id UUID REFERENCES public.energy_meter_readings(id) ON DELETE CASCADE,
  reading_date DATE NOT NULL,
  apparent_kva NUMERIC(10,2),
  loading_pct NUMERIC(6,2),
  load_status TEXT CHECK (load_status IN ('Low Load','Normal Load','High Load','Overload Warning','N/A')),
  energy_pf NUMERIC(4,3),
  load_factor_pct NUMERIC(6,2),
  efficiency_pct NUMERIC(6,2), -- NULL means Insufficient Data (no loss specs configured)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_transformer_perf_reading ON public.transformer_performance (reading_id);

-- 5. Generator Energy Readings (for integrated Utility vs Backup Generator comparison without double counting)
CREATE TABLE IF NOT EXISTS public.generator_energy_readings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  generator_code TEXT NOT NULL, -- e.g. gen-50, gen-300, gen-400
  report_year INT NOT NULL CHECK (report_year >= 2020 AND report_year <= 2100),
  report_month INT NOT NULL CHECK (report_month >= 1 AND report_month <= 12),
  generated_kwh NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (generated_kwh >= 0),
  fuel_consumed_liters NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fuel_consumed_liters >= 0),
  fuel_cost_bdt NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (fuel_cost_bdt >= 0),
  running_hours NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (running_hours >= 0),
  remarks TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (generator_code, report_year, report_month)
);

-- 6. Energy Meter & Threshold Settings
CREATE TABLE IF NOT EXISTS public.energy_meter_settings (
  id TEXT PRIMARY KEY DEFAULT 'main_315kva',
  transformer_capacity_kva NUMERIC(10,2) NOT NULL DEFAULT 315 CHECK (transformer_capacity_kva > 0),
  system_voltage_hv TEXT NOT NULL DEFAULT '11 kV',
  system_voltage_lv TEXT NOT NULL DEFAULT '415 V',
  meter_name TEXT NOT NULL DEFAULT 'ST Energy Meter (3-Phase)',
  tolerance_kwh NUMERIC(8,2) NOT NULL DEFAULT 1.0 CHECK (tolerance_kwh >= 0),
  target_pf NUMERIC(4,3) NOT NULL DEFAULT 0.90 CHECK (target_pf > 0 AND target_pf <= 1),
  load_normal_pct NUMERIC(5,2) NOT NULL DEFAULT 50,
  load_high_pct NUMERIC(5,2) NOT NULL DEFAULT 80,
  no_load_loss_kw NUMERIC(10,3),
  full_load_loss_kw NUMERIC(10,3),
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.energy_meter_settings (id) VALUES ('main_315kva') ON CONFLICT (id) DO NOTHING;

-- 7. Immutable Energy Meter Audit Logs (Append-only)
CREATE TABLE IF NOT EXISTS public.energy_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reading_id UUID,
  reading_date DATE NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('edit','meter_reset','delete')),
  old_total_kwh NUMERIC(14,3),
  new_total_kwh NUMERIC(14,3),
  reason TEXT,
  actor_uid UUID REFERENCES auth.users(id),
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_energy_audit_logs_date ON public.energy_audit_logs (created_at DESC);

-- Auto-update updated_at trigger
CREATE OR REPLACE FUNCTION public.sums_touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_energy_readings_updated ON public.energy_meter_readings;
CREATE TRIGGER trg_energy_readings_updated BEFORE UPDATE ON public.energy_meter_readings
FOR EACH ROW EXECUTE FUNCTION public.sums_touch_updated_at();

DROP TRIGGER IF EXISTS trg_tariffs_updated ON public.electricity_tariffs;
CREATE TRIGGER trg_tariffs_updated BEFORE UPDATE ON public.electricity_tariffs
FOR EACH ROW EXECUTE FUNCTION public.sums_touch_updated_at();
