-- =====================================================================
-- CSE Utility Log Management (SUMS)
-- Supabase PostgreSQL Migration 001: Complete Normalized Schema (14 Tables)
-- Run this script FIRST in Supabase Dashboard -> SQL Editor
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─────────────────────────────────────────────
-- Utility Trigger Function for updated_at
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sums_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF to_jsonb(NEW) ? 'updated_at' THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sums_set_updatedAt()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF to_jsonb(NEW) ? 'updatedAt' THEN
    NEW."updatedAt" := now();
  END IF;
  RETURN NEW;
END;
$$;

-- ─────────────────────────────────────────────
-- 1. RBAC: Staff User Profiles
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.users (
  uid UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  "displayName" TEXT NOT NULL CHECK (char_length("displayName") BETWEEN 2 AND 80),
  role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  department TEXT NOT NULL DEFAULT 'Operations' CHECK (char_length(department) <= 60),
  "inviteId" TEXT NOT NULL CHECK (char_length("inviteId") <= 128),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updatedAt();

-- ─────────────────────────────────────────────
-- 2. RBAC: Authorized Staff Invites
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.invites (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  email TEXT NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 5 AND 160),
  "displayName" TEXT NOT NULL CHECK (char_length("displayName") BETWEEN 2 AND 80),
  department TEXT NOT NULL DEFAULT 'Operations' CHECK (char_length(department) <= 60),
  role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  claimed BOOLEAN NOT NULL DEFAULT FALSE,
  "claimedBy" TEXT NOT NULL DEFAULT '',
  "createdBy" UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invites_email ON public.invites (email);

DROP TRIGGER IF EXISTS trg_invites_updated_at ON public.invites;
CREATE TRIGGER trg_invites_updated_at
  BEFORE UPDATE ON public.invites
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updatedAt();

-- ─────────────────────────────────────────────
-- 3. RBAC: Pending Access Requests
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.access_requests (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  uid UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 5 AND 160),
  "displayName" TEXT NOT NULL CHECK (char_length("displayName") BETWEEN 2 AND 80),
  department TEXT NOT NULL DEFAULT 'Operations' CHECK (char_length(department) <= 60),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_access_requests_updated_at ON public.access_requests;
CREATE TRIGGER trg_access_requests_updated_at
  BEFORE UPDATE ON public.access_requests
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updatedAt();

-- ─────────────────────────────────────────────
-- 4. RBAC: Immutable Audit Logs
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  "actorUid" UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  "actorName" TEXT NOT NULL CHECK (char_length("actorName") <= 80),
  "actorRole" TEXT NOT NULL CHECK ("actorRole" IN ('admin', 'operator', 'viewer')),
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 2 AND 60),
  "targetType" TEXT NOT NULL CHECK (char_length("targetType") BETWEEN 2 AND 40),
  "targetId" TEXT NOT NULL CHECK (char_length("targetId") <= 128),
  summary TEXT NOT NULL CHECK (char_length(summary) <= 300),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs ("createdAt" DESC);

-- ─────────────────────────────────────────────
-- 5. Master Table: Generators
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.generators (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  capacity_kva NUMERIC(10,2) CHECK (capacity_kva IS NULL OR (capacity_kva >= 0 AND capacity_kva <= 100000)),
  rated_pf NUMERIC(4,2) CHECK (rated_pf IS NULL OR (rated_pf >= 0 AND rated_pf <= 1)),
  tank_capacity NUMERIC(12,2) CHECK (tank_capacity IS NULL OR (tank_capacity >= 0 AND tank_capacity <= 500000)),
  meter_available BOOLEAN NOT NULL DEFAULT FALSE,
  service_hours NUMERIC(12,2) CHECK (service_hours IS NULL OR (service_hours >= 0 AND service_hours <= 1000000)),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_generators_updated_at ON public.generators;
CREATE TRIGGER trg_generators_updated_at
  BEFORE UPDATE ON public.generators
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updated_at();

-- ─────────────────────────────────────────────
-- 6. Monthly Generator Fuel Reports
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.monthly_generator_reports (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  generator_id TEXT NOT NULL CHECK (char_length(generator_id) BETWEEN 1 AND 128),
  generator_name TEXT NOT NULL CHECK (char_length(generator_name) BETWEEN 1 AND 120),
  capacity_kva NUMERIC(10,2) NOT NULL CHECK (capacity_kva > 0 AND capacity_kva <= 100000),
  rated_pf NUMERIC(4,2) NOT NULL DEFAULT 0.80 CHECK (rated_pf > 0 AND rated_pf <= 1),
  fuel_type TEXT NOT NULL DEFAULT 'Diesel' CHECK (char_length(fuel_type) BETWEEN 1 AND 40),
  report_year INT NOT NULL CHECK (report_year BETWEEN 2000 AND 2100),
  report_month INT NOT NULL CHECK (report_month BETWEEN 1 AND 12),
  month_str TEXT NOT NULL CHECK (month_str IN ('01','02','03','04','05','06','07','08','09','10','11','12')),
  opening_fuel NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (opening_fuel >= 0 AND opening_fuel <= 500000),
  fuel_purchased NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fuel_purchased >= 0 AND fuel_purchased <= 500000),
  transfer_in NUMERIC(12,2) CHECK (transfer_in IS NULL OR (transfer_in >= 0 AND transfer_in <= 500000)),
  transfer_out NUMERIC(12,2) CHECK (transfer_out IS NULL OR (transfer_out >= 0 AND transfer_out <= 500000)),
  closing_fuel NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (closing_fuel >= 0 AND closing_fuel <= 500000),
  diesel_price NUMERIC(10,2) CHECK (diesel_price IS NULL OR (diesel_price >= 0 AND diesel_price <= 100000)),
  purchases JSONB NOT NULL DEFAULT '[]'::jsonb,
  hour_opening NUMERIC(12,2) CHECK (hour_opening IS NULL OR (hour_opening >= 0 AND hour_opening <= 10000000)),
  hour_closing NUMERIC(12,2) CHECK (hour_closing IS NULL OR (hour_closing >= 0 AND hour_closing <= 10000000)),
  manual_hours NUMERIC(8,2) CHECK (manual_hours IS NULL OR (manual_hours >= 0 AND manual_hours <= 744)),
  manual_minutes INT CHECK (manual_minutes IS NULL OR (manual_minutes BETWEEN 0 AND 59)),
  total_starts INT CHECK (total_starts IS NULL OR (total_starts BETWEEN 0 AND 10000)),
  testing_hours NUMERIC(8,2) CHECK (testing_hours IS NULL OR (testing_hours >= 0 AND testing_hours <= 744)),
  kwh_opening NUMERIC(14,2) CHECK (kwh_opening IS NULL OR (kwh_opening >= 0 AND kwh_opening <= 1000000000)),
  kwh_closing NUMERIC(14,2) CHECK (kwh_closing IS NULL OR (kwh_closing >= 0 AND kwh_closing <= 1000000000)),
  kwh_multiplier NUMERIC(8,2) DEFAULT 1 CHECK (kwh_multiplier IS NULL OR (kwh_multiplier >= 0 AND kwh_multiplier <= 100000)),
  manual_kwh NUMERIC(14,2) CHECK (manual_kwh IS NULL OR (manual_kwh >= 0 AND manual_kwh <= 1000000000)),
  actual_avg_pf NUMERIC(4,2) CHECK (actual_avg_pf IS NULL OR (actual_avg_pf >= 0 AND actual_avg_pf <= 1)),
  meter_reset BOOLEAN NOT NULL DEFAULT FALSE,
  remarks TEXT CHECK (remarks IS NULL OR char_length(remarks) <= 600),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_monthly_gen_period UNIQUE (generator_id, report_year, report_month)
);
CREATE INDEX IF NOT EXISTS idx_monthly_gen_period ON public.monthly_generator_reports (report_year DESC, report_month DESC);

DROP TRIGGER IF EXISTS trg_monthly_gen_updated_at ON public.monthly_generator_reports;
CREATE TRIGGER trg_monthly_gen_updated_at
  BEFORE UPDATE ON public.monthly_generator_reports
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updated_at();

-- ─────────────────────────────────────────────
-- 7. Generator Alert Thresholds
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.generator_thresholds (
  generator_id TEXT PRIMARY KEY CHECK (char_length(generator_id) BETWEEN 1 AND 128),
  max_lph NUMERIC(10,2) CHECK (max_lph IS NULL OR (max_lph >= 0 AND max_lph <= 10000)),
  min_lph NUMERIC(10,2) CHECK (min_lph IS NULL OR (min_lph >= 0 AND min_lph <= 10000)),
  max_sfc NUMERIC(6,3) CHECK (max_sfc IS NULL OR (max_sfc >= 0 AND max_sfc <= 100)),
  min_kwh_per_l NUMERIC(6,2) CHECK (min_kwh_per_l IS NULL OR (min_kwh_per_l >= 0 AND min_kwh_per_l <= 100)),
  max_load_pct NUMERIC(5,2) CHECK (max_load_pct IS NULL OR (max_load_pct >= 0 AND max_load_pct <= 200)),
  warning_ratio NUMERIC(4,2) DEFAULT 0.85 CHECK (warning_ratio IS NULL OR (warning_ratio >= 0.1 AND warning_ratio <= 1)),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.generator_thresholds (generator_id, max_lph, min_lph, max_sfc, min_kwh_per_l, max_load_pct, warning_ratio)
VALUES
  ('gen-50', 14.0, 1.5, 0.420, 2.30, 95, 0.85),
  ('gen-300', 65.0, 6.0, 0.360, 2.80, 95, 0.85),
  ('gen-400', 88.0, 8.0, 0.350, 2.90, 95, 0.85)
ON CONFLICT (generator_id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_gen_thresholds_updated_at ON public.generator_thresholds;
CREATE TRIGGER trg_gen_thresholds_updated_at
  BEFORE UPDATE ON public.generator_thresholds
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updated_at();

-- ─────────────────────────────────────────────
-- 8. Daily Generator Logbook
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.generator_daily_logs (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  generator_id TEXT NOT NULL CHECK (char_length(generator_id) BETWEEN 1 AND 128),
  generator_name TEXT NOT NULL CHECK (char_length(generator_name) BETWEEN 1 AND 120),
  capacity_kva NUMERIC(10,2) NOT NULL CHECK (capacity_kva > 0 AND capacity_kva <= 100000),
  log_date DATE NOT NULL,
  reading_time TEXT CHECK (reading_time IS NULL OR char_length(reading_time) <= 16),
  prev_hour_reading NUMERIC(12,2) CHECK (prev_hour_reading IS NULL OR (prev_hour_reading >= 0 AND prev_hour_reading <= 10000000)),
  curr_hour_reading NUMERIC(12,2) CHECK (curr_hour_reading IS NULL OR (curr_hour_reading >= 0 AND curr_hour_reading <= 10000000)),
  daily_running_hours NUMERIC(10,2) CHECK (daily_running_hours IS NULL OR (daily_running_hours >= 0 AND daily_running_hours <= 2400)),
  cumulative_hours NUMERIC(14,2) CHECK (cumulative_hours IS NULL OR (cumulative_hours >= 0 AND cumulative_hours <= 100000000)),
  meter_reset BOOLEAN NOT NULL DEFAULT FALSE,
  reset_note TEXT CHECK (reset_note IS NULL OR char_length(reset_note) <= 300),
  fuel_refill_liters NUMERIC(12,2) CHECK (fuel_refill_liters IS NULL OR (fuel_refill_liters >= 0 AND fuel_refill_liters <= 500000)),
  fuel_refill_date DATE,
  diesel_received_liters NUMERIC(12,2) CHECK (diesel_received_liters IS NULL OR (diesel_received_liters >= 0 AND diesel_received_liters <= 500000)),
  fuel_opening_stock NUMERIC(12,2) CHECK (fuel_opening_stock IS NULL OR (fuel_opening_stock >= 0 AND fuel_opening_stock <= 500000)),
  fuel_closing_stock NUMERIC(12,2) CHECK (fuel_closing_stock IS NULL OR (fuel_closing_stock >= 0 AND fuel_closing_stock <= 500000)),
  prev_kwh NUMERIC(14,2) CHECK (prev_kwh IS NULL OR (prev_kwh >= 0 AND prev_kwh <= 1000000000)),
  curr_kwh NUMERIC(14,2) CHECK (curr_kwh IS NULL OR (curr_kwh >= 0 AND curr_kwh <= 1000000000)),
  remarks TEXT CHECK (remarks IS NULL OR char_length(remarks) <= 600),
  recorded_by TEXT CHECK (recorded_by IS NULL OR char_length(recorded_by) <= 120),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_gen_daily_log UNIQUE (generator_id, log_date)
);
CREATE INDEX IF NOT EXISTS idx_gen_daily_logs_date ON public.generator_daily_logs (generator_id, log_date ASC);

DROP TRIGGER IF EXISTS trg_gen_daily_logs_updated_at ON public.generator_daily_logs;
CREATE TRIGGER trg_gen_daily_logs_updated_at
  BEFORE UPDATE ON public.generator_daily_logs
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updated_at();

-- ─────────────────────────────────────────────
-- 9. Generator Maintenance Logs (used by Daily Logbook)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.generator_maintenance_logs (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  generator_id TEXT NOT NULL CHECK (char_length(generator_id) BETWEEN 1 AND 128),
  generator_name TEXT NOT NULL CHECK (char_length(generator_name) BETWEEN 1 AND 120),
  task_type TEXT NOT NULL CHECK (task_type IN (
    'engine_oil', 'oil_filter', 'fuel_filter', 'air_filter',
    'battery', 'coolant', 'general_service', 'hour_meter_replacement'
  )),
  interval_hours NUMERIC(10,2) DEFAULT 250 CHECK (interval_hours IS NULL OR (interval_hours >= 1 AND interval_hours <= 100000)),
  last_service_date DATE,
  last_service_hours NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (last_service_hours >= 0 AND last_service_hours <= 100000000),
  technician TEXT CHECK (technician IS NULL OR char_length(technician) <= 120),
  cost NUMERIC(12,2) CHECK (cost IS NULL OR (cost >= 0 AND cost <= 100000000)),
  remarks TEXT CHECK (remarks IS NULL OR char_length(remarks) <= 500),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_gen_maint_logs_updated_at ON public.generator_maintenance_logs;
CREATE TRIGGER trg_gen_maint_logs_updated_at
  BEFORE UPDATE ON public.generator_maintenance_logs
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updated_at();

-- ─────────────────────────────────────────────
-- 10. Hour Meter Audit History (Immutable)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.generator_hour_meter_history (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  daily_log_id TEXT NOT NULL,
  generator_id TEXT NOT NULL,
  log_date DATE NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('edit', 'meter_reset', 'delete')),
  old_reading NUMERIC(12,2),
  new_reading NUMERIC(12,2),
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 400),
  actor_uid UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name TEXT CHECK (actor_name IS NULL OR char_length(actor_name) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hm_history_created_at ON public.generator_hour_meter_history (created_at DESC);

-- ─────────────────────────────────────────────
-- 11. Smart Energy Meter Readings (315 kVA ST Meter)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.energy_meter_readings (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  reading_date DATE NOT NULL UNIQUE,
  reading_time TEXT CHECK (reading_time IS NULL OR char_length(reading_time) <= 16),
  total_kwh NUMERIC(14,3) NOT NULL CHECK (total_kwh >= 0 AND total_kwh <= 1000000000),
  peak_kwh NUMERIC(14,3) NOT NULL CHECK (peak_kwh >= 0 AND peak_kwh <= 1000000000),
  off_peak_kwh NUMERIC(14,3) NOT NULL CHECK (off_peak_kwh >= 0 AND off_peak_kwh <= 1000000000),
  kvah NUMERIC(14,3) CHECK (kvah IS NULL OR (kvah >= 0 AND kvah <= 1000000000)),
  kvarh NUMERIC(14,3) CHECK (kvarh IS NULL OR (kvarh >= 0 AND kvarh <= 1000000000)),
  power_factor NUMERIC(4,3) CHECK (power_factor IS NULL OR (power_factor >= 0 AND power_factor <= 1)),
  load_kw NUMERIC(10,2) CHECK (load_kw IS NULL OR (load_kw >= 0 AND load_kw <= 100000)),
  meter_reset BOOLEAN NOT NULL DEFAULT FALSE,
  reset_note TEXT CHECK (reset_note IS NULL OR char_length(reset_note) <= 300),
  remarks TEXT CHECK (remarks IS NULL OR char_length(remarks) <= 600),
  operator_name TEXT CHECK (operator_name IS NULL OR char_length(operator_name) <= 120),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_energy_readings_date ON public.energy_meter_readings (reading_date ASC);

DROP TRIGGER IF EXISTS trg_energy_readings_updated_at ON public.energy_meter_readings;
CREATE TRIGGER trg_energy_readings_updated_at
  BEFORE UPDATE ON public.energy_meter_readings
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updated_at();

-- ─────────────────────────────────────────────
-- 12. Date-Effective Electricity Tariffs
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.electricity_tariffs (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  effective_start DATE NOT NULL,
  effective_end DATE CHECK (effective_end IS NULL OR effective_end >= effective_start),
  peak_rate NUMERIC(10,4) CHECK (peak_rate IS NULL OR (peak_rate >= 0 AND peak_rate <= 10000)),
  off_peak_rate NUMERIC(10,4) CHECK (off_peak_rate IS NULL OR (off_peak_rate >= 0 AND off_peak_rate <= 10000)),
  flat_rate NUMERIC(10,4) CHECK (flat_rate IS NULL OR (flat_rate >= 0 AND flat_rate <= 10000)),
  demand_charge NUMERIC(12,2) CHECK (demand_charge IS NULL OR (demand_charge >= 0 AND demand_charge <= 1000000)),
  demand_unit TEXT NOT NULL DEFAULT 'kw' CHECK (demand_unit IN ('kw', 'kva')),
  fixed_charge NUMERIC(12,2) CHECK (fixed_charge IS NULL OR (fixed_charge >= 0 AND fixed_charge <= 1000000)),
  meter_rent NUMERIC(12,2) CHECK (meter_rent IS NULL OR (meter_rent >= 0 AND meter_rent <= 1000000)),
  pf_penalty_rate NUMERIC(10,4) CHECK (pf_penalty_rate IS NULL OR (pf_penalty_rate >= 0 AND pf_penalty_rate <= 1000000)),
  vat_percent NUMERIC(6,2) CHECK (vat_percent IS NULL OR (vat_percent >= 0 AND vat_percent <= 100)),
  other_charges NUMERIC(12,2) CHECK (other_charges IS NULL OR (other_charges >= 0 AND other_charges <= 1000000)),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_electricity_tariffs_start ON public.electricity_tariffs (effective_start DESC);

DROP TRIGGER IF EXISTS trg_electricity_tariffs_updated_at ON public.electricity_tariffs;
CREATE TRIGGER trg_electricity_tariffs_updated_at
  BEFORE UPDATE ON public.electricity_tariffs
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updated_at();

-- ─────────────────────────────────────────────
-- 13. 315 kVA Transformer & Meter Settings
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.energy_meter_settings (
  id TEXT PRIMARY KEY DEFAULT 'main_315kva',
  transformer_capacity_kva NUMERIC(10,2) NOT NULL DEFAULT 315 CHECK (transformer_capacity_kva > 0 AND transformer_capacity_kva <= 100000),
  system_voltage_hv TEXT DEFAULT '11 kV' CHECK (system_voltage_hv IS NULL OR char_length(system_voltage_hv) <= 40),
  system_voltage_lv TEXT DEFAULT '415 V' CHECK (system_voltage_lv IS NULL OR char_length(system_voltage_lv) <= 40),
  meter_name TEXT DEFAULT 'ST Energy Meter (3-Phase)' CHECK (meter_name IS NULL OR char_length(meter_name) <= 80),
  tolerance_kwh NUMERIC(8,2) DEFAULT 1.0 CHECK (tolerance_kwh IS NULL OR (tolerance_kwh >= 0 AND tolerance_kwh <= 10000)),
  target_pf NUMERIC(4,3) DEFAULT 0.90 CHECK (target_pf IS NULL OR (target_pf >= 0.1 AND target_pf <= 1)),
  load_normal_pct NUMERIC(5,2) DEFAULT 50 CHECK (load_normal_pct IS NULL OR (load_normal_pct >= 1 AND load_normal_pct <= 200)),
  load_high_pct NUMERIC(5,2) DEFAULT 80 CHECK (load_high_pct IS NULL OR (load_high_pct >= 1 AND load_high_pct <= 200)),
  no_load_loss_kw NUMERIC(10,3) CHECK (no_load_loss_kw IS NULL OR (no_load_loss_kw >= 0 AND no_load_loss_kw <= 10000)),
  full_load_loss_kw NUMERIC(10,3) CHECK (full_load_loss_kw IS NULL OR (full_load_loss_kw >= 0 AND full_load_loss_kw <= 10000)),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.energy_meter_settings (id)
VALUES ('main_315kva')
ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_energy_settings_updated_at ON public.energy_meter_settings;
CREATE TRIGGER trg_energy_settings_updated_at
  BEFORE UPDATE ON public.energy_meter_settings
  FOR EACH ROW EXECUTE FUNCTION public.sums_set_updated_at();

-- ─────────────────────────────────────────────
-- 14. Energy Meter Audit Logs (Immutable)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.energy_audit_logs (
  id TEXT PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128),
  reading_id TEXT NOT NULL,
  reading_date DATE NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('edit', 'meter_reset', 'delete')),
  old_total_kwh NUMERIC(14,3),
  new_total_kwh NUMERIC(14,3),
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 400),
  actor_uid UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name TEXT CHECK (actor_name IS NULL OR char_length(actor_name) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_energy_audit_created_at ON public.energy_audit_logs (created_at DESC);
