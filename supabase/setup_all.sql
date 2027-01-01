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


-- =====================================================================
-- CSE Utility Log Management (SUMS)
-- Supabase PostgreSQL Migration 002: Zero-Trust RBAC, Atomic RPCs & RLS
-- Run this script SECOND in Supabase Dashboard -> SQL Editor
-- =====================================================================

-- ─────────────────────────────────────────────
-- Security Helper Functions (SECURITY DEFINER, locked search_path)
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sums_is_verified()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = auth.uid()
        AND u.email IS NOT NULL
        AND u.email_confirmed_at IS NOT NULL
    );
$$;

CREATE OR REPLACE FUNCTION public.sums_current_email()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT lower(u.email)
  FROM auth.users u
  WHERE u.id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.sums_is_bootstrap_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.sums_is_verified()
    AND public.sums_current_email() = 'muhammadnoman1844@gmail.com';
$$;

CREATE OR REPLACE FUNCTION public.sums_is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.sums_is_bootstrap_admin()
    OR (
      public.sums_is_verified()
      AND EXISTS (
        SELECT 1
        FROM public.users p
        WHERE p.uid = auth.uid()
          AND p.status = 'active'
          AND p.role = 'admin'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sums_is_operator_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.sums_is_bootstrap_admin()
    OR (
      public.sums_is_verified()
      AND EXISTS (
        SELECT 1
        FROM public.users p
        WHERE p.uid = auth.uid()
          AND p.status = 'active'
          AND p.role IN ('admin', 'operator')
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sums_is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.sums_is_bootstrap_admin()
    OR (
      public.sums_is_verified()
      AND EXISTS (
        SELECT 1
        FROM public.users p
        WHERE p.uid = auth.uid()
          AND p.status = 'active'
          AND p.role IN ('admin', 'operator', 'viewer')
      )
    );
$$;

-- ─────────────────────────────────────────────
-- Atomic RPC: Bootstrap Admin / Claim Invite (prevents privilege escalation)
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ensure_or_claim_user_profile(p_display_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_confirmed TIMESTAMPTZ;
  v_name TEXT;
  v_profile public.users%ROWTYPE;
  v_invite public.invites%ROWTYPE;
  v_request public.access_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('profile', NULL, 'pendingRequest', NULL);
  END IF;

  SELECT lower(u.email), u.email_confirmed_at
    INTO v_email, v_confirmed
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_email IS NULL OR v_confirmed IS NULL THEN
    RETURN jsonb_build_object('profile', NULL, 'pendingRequest', NULL);
  END IF;

  -- Return existing profile
  SELECT * INTO v_profile FROM public.users WHERE uid = v_uid;
  IF FOUND THEN
    RETURN jsonb_build_object('profile', to_jsonb(v_profile), 'pendingRequest', NULL);
  END IF;

  v_name := trim(COALESCE(NULLIF(trim(p_display_name), ''), regexp_replace(split_part(v_email, '@', 1), '[._-]+', ' ', 'g')));
  IF char_length(v_name) < 2 THEN
    v_name := 'CSE Staff';
  END IF;
  v_name := left(v_name, 80);

  -- Bootstrap initial Admin
  IF v_email = 'muhammadnoman1844@gmail.com' THEN
    INSERT INTO public.users (uid, email, "displayName", role, status, department, "inviteId")
    VALUES (v_uid, v_email, v_name, 'admin', 'active', 'Substation Administration', 'bootstrap-admin')
    RETURNING * INTO v_profile;

    INSERT INTO public.audit_logs (id, "actorUid", "actorName", "actorRole", action, "targetType", "targetId", summary)
    VALUES (
      'aud-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8),
      v_uid, v_name, 'admin', 'BOOTSTRAP_ADMIN', 'users', v_uid::text,
      'Initialized Admin (' || v_email || ')'
    );

    RETURN jsonb_build_object('profile', to_jsonb(v_profile), 'pendingRequest', NULL);
  END IF;

  -- Atomically claim an active, unclaimed staff invite
  SELECT * INTO v_invite
  FROM public.invites
  WHERE email = v_email
    AND active = TRUE
    AND claimed = FALSE
  ORDER BY "createdAt" DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    INSERT INTO public.users (uid, email, "displayName", role, status, department, "inviteId")
    VALUES (
      v_uid,
      v_email,
      left(COALESCE(NULLIF(trim(v_invite."displayName"), ''), v_name), 80),
      v_invite.role,
      'active',
      left(COALESCE(NULLIF(trim(v_invite.department), ''), 'Operations'), 60),
      v_invite.id
    )
    RETURNING * INTO v_profile;

    UPDATE public.invites
    SET claimed = TRUE,
        "claimedBy" = v_uid::text,
        active = FALSE
    WHERE id = v_invite.id;

    INSERT INTO public.audit_logs (id, "actorUid", "actorName", "actorRole", action, "targetType", "targetId", summary)
    VALUES (
      'aud-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8),
      v_uid, v_profile."displayName", v_profile.role, 'INVITE_CLAIMED', 'invites', v_invite.id,
      'Claimed ' || v_profile.role || ' invite'
    );

    RETURN jsonb_build_object('profile', to_jsonb(v_profile), 'pendingRequest', NULL);
  END IF;

  -- Otherwise return any existing access request
  SELECT * INTO v_request FROM public.access_requests WHERE uid = v_uid;
  IF FOUND THEN
    RETURN jsonb_build_object('profile', NULL, 'pendingRequest', to_jsonb(v_request));
  END IF;

  RETURN jsonb_build_object('profile', NULL, 'pendingRequest', NULL);
END;
$$;

-- ─────────────────────────────────────────────
-- Atomic RPC: Admin Approves Access Request & Issues Invite
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.approve_access_request(p_request_id UUID, p_role TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_req public.access_requests%ROWTYPE;
  v_invite_id TEXT;
  v_admin_name TEXT;
BEGIN
  IF NOT public.sums_is_admin() THEN
    RAISE EXCEPTION 'permission denied: admin role required' USING ERRCODE = '42501';
  END IF;

  IF p_role NOT IN ('admin', 'operator', 'viewer') THEN
    RAISE EXCEPTION 'invalid role: %', p_role USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_req FROM public.access_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'access request not found' USING ERRCODE = 'P0002';
  END IF;

  v_invite_id := 'inv-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8);

  UPDATE public.access_requests
  SET status = 'approved'
  WHERE id = p_request_id;

  INSERT INTO public.invites (id, email, "displayName", department, role, active, claimed, "claimedBy", "createdBy")
  VALUES (
    v_invite_id,
    lower(v_req.email),
    left(v_req."displayName", 80),
    left(COALESCE(NULLIF(v_req.department, ''), 'Operations'), 60),
    p_role,
    TRUE,
    FALSE,
    '',
    auth.uid()
  );

  SELECT COALESCE("displayName", 'Admin') INTO v_admin_name FROM public.users WHERE uid = auth.uid();

  INSERT INTO public.audit_logs (id, "actorUid", "actorName", "actorRole", action, "targetType", "targetId", summary)
  VALUES (
    'aud-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8),
    auth.uid(), COALESCE(v_admin_name, 'Admin'), 'admin', 'APPROVE_REQUEST', 'access_requests', p_request_id::text,
    'Approved ' || v_req.email || ' as ' || p_role
  );

  RETURN v_invite_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_or_claim_user_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_or_claim_user_profile(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.approve_access_request(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_access_request(UUID, TEXT) TO authenticated;

-- ─────────────────────────────────────────────
-- Enable RLS on ALL 14 Tables
-- ─────────────────────────────────────────────
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_generator_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_thresholds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_daily_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_maintenance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_hour_meter_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.energy_meter_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.electricity_tariffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.energy_meter_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.energy_audit_logs ENABLE ROW LEVEL SECURITY;

-- ─────────────────────────────────────────────
-- 1. public.users
-- ─────────────────────────────────────────────
DROP POLICY IF EXISTS users_select_self_or_admin ON public.users;
CREATE POLICY users_select_self_or_admin ON public.users
  FOR SELECT TO authenticated
  USING (public.sums_is_verified() AND (uid = auth.uid() OR public.sums_is_admin()));

DROP POLICY IF EXISTS users_update_admin ON public.users;
CREATE POLICY users_update_admin ON public.users
  FOR UPDATE TO authenticated
  USING (public.sums_is_admin())
  WITH CHECK (public.sums_is_admin());

DROP POLICY IF EXISTS users_delete_admin ON public.users;
CREATE POLICY users_delete_admin ON public.users
  FOR DELETE TO authenticated
  USING (public.sums_is_admin() AND uid <> auth.uid());

-- ─────────────────────────────────────────────
-- 2. public.invites
-- ─────────────────────────────────────────────
DROP POLICY IF EXISTS invites_select ON public.invites;
CREATE POLICY invites_select ON public.invites
  FOR SELECT TO authenticated
  USING (public.sums_is_admin() OR (public.sums_is_verified() AND email = public.sums_current_email()));

DROP POLICY IF EXISTS invites_insert_admin ON public.invites;
CREATE POLICY invites_insert_admin ON public.invites
  FOR INSERT TO authenticated
  WITH CHECK (public.sums_is_admin());

DROP POLICY IF EXISTS invites_update_admin ON public.invites;
CREATE POLICY invites_update_admin ON public.invites
  FOR UPDATE TO authenticated
  USING (public.sums_is_admin())
  WITH CHECK (public.sums_is_admin());

DROP POLICY IF EXISTS invites_delete_admin ON public.invites;
CREATE POLICY invites_delete_admin ON public.invites
  FOR DELETE TO authenticated
  USING (public.sums_is_admin());

-- ─────────────────────────────────────────────
-- 3. public.access_requests
-- ─────────────────────────────────────────────
DROP POLICY IF EXISTS access_req_select ON public.access_requests;
CREATE POLICY access_req_select ON public.access_requests
  FOR SELECT TO authenticated
  USING (public.sums_is_admin() OR (public.sums_is_verified() AND uid = auth.uid()));

DROP POLICY IF EXISTS access_req_insert_self ON public.access_requests;
CREATE POLICY access_req_insert_self ON public.access_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.sums_is_verified()
    AND id = auth.uid()
    AND uid = auth.uid()
    AND email = public.sums_current_email()
    AND status = 'pending'
  );

DROP POLICY IF EXISTS access_req_update_admin ON public.access_requests;
CREATE POLICY access_req_update_admin ON public.access_requests
  FOR UPDATE TO authenticated
  USING (public.sums_is_admin())
  WITH CHECK (public.sums_is_admin());

DROP POLICY IF EXISTS access_req_delete ON public.access_requests;
CREATE POLICY access_req_delete ON public.access_requests
  FOR DELETE TO authenticated
  USING (public.sums_is_admin() OR (public.sums_is_verified() AND uid = auth.uid()));

-- ─────────────────────────────────────────────
-- 4. public.audit_logs (Append-only)
-- ─────────────────────────────────────────────
DROP POLICY IF EXISTS audit_logs_select_admin ON public.audit_logs;
CREATE POLICY audit_logs_select_admin ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.sums_is_admin());

DROP POLICY IF EXISTS audit_logs_insert_staff ON public.audit_logs;
CREATE POLICY audit_logs_insert_staff ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.sums_is_active_staff() AND "actorUid" = auth.uid());

-- ─────────────────────────────────────────────
-- 5. Admin-Managed Master & Config Tables
-- (Read: Active Staff · Write: Admin Only)
-- ─────────────────────────────────────────────
DROP POLICY IF EXISTS generators_select ON public.generators;
CREATE POLICY generators_select ON public.generators
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS generators_insert ON public.generators;
CREATE POLICY generators_insert ON public.generators
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_admin());
DROP POLICY IF EXISTS generators_update ON public.generators;
CREATE POLICY generators_update ON public.generators
  FOR UPDATE TO authenticated USING (public.sums_is_admin()) WITH CHECK (public.sums_is_admin());
DROP POLICY IF EXISTS generators_delete ON public.generators;
CREATE POLICY generators_delete ON public.generators
  FOR DELETE TO authenticated USING (public.sums_is_admin());

DROP POLICY IF EXISTS gen_thresholds_select ON public.generator_thresholds;
CREATE POLICY gen_thresholds_select ON public.generator_thresholds
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS gen_thresholds_insert ON public.generator_thresholds;
CREATE POLICY gen_thresholds_insert ON public.generator_thresholds
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_admin());
DROP POLICY IF EXISTS gen_thresholds_update ON public.generator_thresholds;
CREATE POLICY gen_thresholds_update ON public.generator_thresholds
  FOR UPDATE TO authenticated USING (public.sums_is_admin()) WITH CHECK (public.sums_is_admin());
DROP POLICY IF EXISTS gen_thresholds_delete ON public.generator_thresholds;
CREATE POLICY gen_thresholds_delete ON public.generator_thresholds
  FOR DELETE TO authenticated USING (public.sums_is_admin());

DROP POLICY IF EXISTS tariffs_select ON public.electricity_tariffs;
CREATE POLICY tariffs_select ON public.electricity_tariffs
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS tariffs_insert ON public.electricity_tariffs;
CREATE POLICY tariffs_insert ON public.electricity_tariffs
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_admin());
DROP POLICY IF EXISTS tariffs_update ON public.electricity_tariffs;
CREATE POLICY tariffs_update ON public.electricity_tariffs
  FOR UPDATE TO authenticated USING (public.sums_is_admin()) WITH CHECK (public.sums_is_admin());
DROP POLICY IF EXISTS tariffs_delete ON public.electricity_tariffs;
CREATE POLICY tariffs_delete ON public.electricity_tariffs
  FOR DELETE TO authenticated USING (public.sums_is_admin());

DROP POLICY IF EXISTS energy_settings_select ON public.energy_meter_settings;
CREATE POLICY energy_settings_select ON public.energy_meter_settings
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS energy_settings_insert ON public.energy_meter_settings;
CREATE POLICY energy_settings_insert ON public.energy_meter_settings
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_admin());
DROP POLICY IF EXISTS energy_settings_update ON public.energy_meter_settings;
CREATE POLICY energy_settings_update ON public.energy_meter_settings
  FOR UPDATE TO authenticated USING (public.sums_is_admin()) WITH CHECK (public.sums_is_admin());

-- ─────────────────────────────────────────────
-- 6. Operational Utility Tables
-- (Read: Active Staff · Create/Update: Operator & Admin · Delete: Admin Only)
-- ─────────────────────────────────────────────
DROP POLICY IF EXISTS monthly_gen_select ON public.monthly_generator_reports;
CREATE POLICY monthly_gen_select ON public.monthly_generator_reports
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS monthly_gen_insert ON public.monthly_generator_reports;
CREATE POLICY monthly_gen_insert ON public.monthly_generator_reports
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_operator_or_admin());
DROP POLICY IF EXISTS monthly_gen_update ON public.monthly_generator_reports;
CREATE POLICY monthly_gen_update ON public.monthly_generator_reports
  FOR UPDATE TO authenticated USING (public.sums_is_operator_or_admin()) WITH CHECK (public.sums_is_operator_or_admin());
DROP POLICY IF EXISTS monthly_gen_delete ON public.monthly_generator_reports;
CREATE POLICY monthly_gen_delete ON public.monthly_generator_reports
  FOR DELETE TO authenticated USING (public.sums_is_admin());

DROP POLICY IF EXISTS daily_logs_select ON public.generator_daily_logs;
CREATE POLICY daily_logs_select ON public.generator_daily_logs
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS daily_logs_insert ON public.generator_daily_logs;
CREATE POLICY daily_logs_insert ON public.generator_daily_logs
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_operator_or_admin());
DROP POLICY IF EXISTS daily_logs_update ON public.generator_daily_logs;
CREATE POLICY daily_logs_update ON public.generator_daily_logs
  FOR UPDATE TO authenticated USING (public.sums_is_operator_or_admin()) WITH CHECK (public.sums_is_operator_or_admin());
DROP POLICY IF EXISTS daily_logs_delete ON public.generator_daily_logs;
CREATE POLICY daily_logs_delete ON public.generator_daily_logs
  FOR DELETE TO authenticated USING (public.sums_is_admin());

DROP POLICY IF EXISTS gen_maint_select ON public.generator_maintenance_logs;
CREATE POLICY gen_maint_select ON public.generator_maintenance_logs
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS gen_maint_insert ON public.generator_maintenance_logs;
CREATE POLICY gen_maint_insert ON public.generator_maintenance_logs
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_operator_or_admin());
DROP POLICY IF EXISTS gen_maint_update ON public.generator_maintenance_logs;
CREATE POLICY gen_maint_update ON public.generator_maintenance_logs
  FOR UPDATE TO authenticated USING (public.sums_is_operator_or_admin()) WITH CHECK (public.sums_is_operator_or_admin());
DROP POLICY IF EXISTS gen_maint_delete ON public.generator_maintenance_logs;
CREATE POLICY gen_maint_delete ON public.generator_maintenance_logs
  FOR DELETE TO authenticated USING (public.sums_is_admin());

DROP POLICY IF EXISTS energy_readings_select ON public.energy_meter_readings;
CREATE POLICY energy_readings_select ON public.energy_meter_readings
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS energy_readings_insert ON public.energy_meter_readings;
CREATE POLICY energy_readings_insert ON public.energy_meter_readings
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_operator_or_admin());
DROP POLICY IF EXISTS energy_readings_update ON public.energy_meter_readings;
CREATE POLICY energy_readings_update ON public.energy_meter_readings
  FOR UPDATE TO authenticated USING (public.sums_is_operator_or_admin()) WITH CHECK (public.sums_is_operator_or_admin());
DROP POLICY IF EXISTS energy_readings_delete ON public.energy_meter_readings;
CREATE POLICY energy_readings_delete ON public.energy_meter_readings
  FOR DELETE TO authenticated USING (public.sums_is_admin());

-- ─────────────────────────────────────────────
-- 7. Immutable History & Energy Audit Logs (Append-only)
-- ─────────────────────────────────────────────
DROP POLICY IF EXISTS hm_history_select ON public.generator_hour_meter_history;
CREATE POLICY hm_history_select ON public.generator_hour_meter_history
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS hm_history_insert ON public.generator_hour_meter_history;
CREATE POLICY hm_history_insert ON public.generator_hour_meter_history
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_operator_or_admin() AND actor_uid = auth.uid());

DROP POLICY IF EXISTS energy_audit_select ON public.energy_audit_logs;
CREATE POLICY energy_audit_select ON public.energy_audit_logs
  FOR SELECT TO authenticated USING (public.sums_is_active_staff());
DROP POLICY IF EXISTS energy_audit_insert ON public.energy_audit_logs;
CREATE POLICY energy_audit_insert ON public.energy_audit_logs
  FOR INSERT TO authenticated WITH CHECK (public.sums_is_operator_or_admin() AND actor_uid = auth.uid());


-- =====================================================================
-- CSE Utility Log Management (SUMS)
-- Supabase PostgreSQL Migration 003: Username & Password Auth (No Email Verification)
-- Run this script THIRD in Supabase Dashboard -> SQL Editor (after 001 & 002)
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Add username columns to public.users and public.access_requests
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS username TEXT UNIQUE;

ALTER TABLE public.access_requests
  ADD COLUMN IF NOT EXISTS username TEXT UNIQUE;

CREATE INDEX IF NOT EXISTS idx_users_username ON public.users (username);
CREATE INDEX IF NOT EXISTS idx_access_requests_username ON public.access_requests (username);

-- Backfill username for any pre-existing rows (derived from email prefix)
UPDATE public.users
SET username = lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9._-]', '', 'g'))
WHERE username IS NULL;

-- 2. Disable email verification gate inside RLS helpers
-- (Users are authenticated directly by username + password and controlled by Admin permissions)
CREATE OR REPLACE FUNCTION public.sums_is_verified()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL;
$$;

-- Helper: Validate & normalize username
CREATE OR REPLACE FUNCTION public.sums_normalize_username(p_input TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean TEXT := lower(trim(COALESCE(p_input, '')));
BEGIN
  IF v_clean !~ '^[a-z0-9._-]{3,40}$' THEN
    RAISE EXCEPTION 'Username must be 3-40 characters using letters, numbers, dots, underscores, or hyphens.'
      USING ERRCODE = '22023';
  END IF;
  RETURN v_clean;
END;
$$;

-- 3. Safe check for login screen: true only when no active Admin exists yet
CREATE OR REPLACE FUNCTION public.check_bootstrap_needed()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.users WHERE role = 'admin' AND status = 'active'
  );
$$;

-- 4. Public Username + Password Registration (NO Email Verification Required)
--    - If NO active Admin exists yet -> creates the first Admin immediately (atomic lock).
--    - Otherwise -> creates a Pending access request awaiting Admin approval.
CREATE OR REPLACE FUNCTION public.register_username_account(
  p_username TEXT,
  p_password TEXT,
  p_display_name TEXT,
  p_department TEXT DEFAULT 'Substation Operations',
  p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_username TEXT;
  v_email TEXT;
  v_name TEXT;
  v_dept TEXT;
  v_reason TEXT;
  v_uid UUID;
  v_is_first_admin BOOLEAN;
BEGIN
  v_username := public.sums_normalize_username(p_username);

  IF p_password IS NULL OR char_length(p_password) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters.' USING ERRCODE = '22023';
  END IF;

  v_name := left(COALESCE(NULLIF(trim(p_display_name), ''), v_username), 80);
  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Full name must be at least 2 characters.' USING ERRCODE = '22023';
  END IF;

  v_dept := left(COALESCE(NULLIF(trim(p_department), ''), 'Substation Operations'), 60);
  v_reason := left(COALESCE(trim(p_reason), ''), 300);
  v_email := v_username || '@cseutility.app';

  -- Prevent duplicate username or internal auth email
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email)
     OR EXISTS (SELECT 1 FROM public.users WHERE username = v_username)
     OR EXISTS (SELECT 1 FROM public.access_requests WHERE username = v_username) THEN
    RAISE EXCEPTION 'duplicate key value: username "%" is already taken.', v_username USING ERRCODE = '23505';
  END IF;

  -- Lock table briefly to guarantee only ONE concurrent bootstrap Admin
  LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE;
  v_is_first_admin := NOT EXISTS (
    SELECT 1 FROM public.users WHERE role = 'admin' AND status = 'active'
  );

  v_uid := gen_random_uuid();

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_uid,
    'authenticated',
    'authenticated',
    v_email,
    crypt(p_password, gen_salt('bf')),
    now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
    jsonb_build_object('username', v_username, 'display_name', v_name, 'full_name', v_name, 'department', v_dept),
    now(),
    now(),
    '', '', '', ''
  );

  INSERT INTO auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    v_uid::text,
    jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    'email',
    now(),
    now(),
    now()
  );

  IF v_is_first_admin THEN
    INSERT INTO public.users (uid, username, email, "displayName", role, status, department, "inviteId")
    VALUES (v_uid, v_username, v_email, v_name, 'admin', 'active', 'Substation Administration', 'bootstrap-admin');

    INSERT INTO public.audit_logs (id, "actorUid", "actorName", "actorRole", action, "targetType", "targetId", summary)
    VALUES (
      'aud-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8),
      v_uid, v_name, 'admin', 'BOOTSTRAP_ADMIN', 'users', v_uid::text,
      'Created initial Admin (@' || v_username || ')'
    );

    RETURN jsonb_build_object('uid', v_uid, 'username', v_username, 'status', 'admin_created');
  ELSE
    INSERT INTO public.access_requests (id, uid, username, email, "displayName", department, reason, status)
    VALUES (v_uid, v_uid, v_username, v_email, v_name, v_dept, v_reason, 'pending');

    RETURN jsonb_build_object('uid', v_uid, 'username', v_username, 'status', 'pending_approval');
  END IF;
END;
$$;

-- 5. Admin Creates an Immediately Active Staff User (Username + Password + Role)
CREATE OR REPLACE FUNCTION public.admin_create_user(
  p_username TEXT,
  p_password TEXT,
  p_display_name TEXT,
  p_department TEXT,
  p_role TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_username TEXT;
  v_email TEXT;
  v_name TEXT;
  v_dept TEXT;
  v_uid UUID;
  v_admin_name TEXT;
BEGIN
  IF NOT public.sums_is_admin() THEN
    RAISE EXCEPTION 'permission denied: admin role required' USING ERRCODE = '42501';
  END IF;

  IF p_role NOT IN ('admin', 'operator', 'viewer') THEN
    RAISE EXCEPTION 'Invalid role: %', p_role USING ERRCODE = '22023';
  END IF;

  v_username := public.sums_normalize_username(p_username);

  IF p_password IS NULL OR char_length(p_password) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters.' USING ERRCODE = '22023';
  END IF;

  v_name := left(COALESCE(NULLIF(trim(p_display_name), ''), v_username), 80);
  v_dept := left(COALESCE(NULLIF(trim(p_department), ''), 'Operations'), 60);
  v_email := v_username || '@cseutility.app';

  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email)
     OR EXISTS (SELECT 1 FROM public.users WHERE username = v_username) THEN
    RAISE EXCEPTION 'duplicate key value: username "%" already exists.', v_username USING ERRCODE = '23505';
  END IF;

  v_uid := gen_random_uuid();

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_uid,
    'authenticated',
    'authenticated',
    v_email,
    crypt(p_password, gen_salt('bf')),
    now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
    jsonb_build_object('username', v_username, 'display_name', v_name, 'full_name', v_name, 'department', v_dept),
    now(),
    now(),
    '', '', '', ''
  );

  INSERT INTO auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    v_uid::text,
    jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    'email',
    now(),
    now(),
    now()
  );

  INSERT INTO public.users (uid, username, email, "displayName", role, status, department, "inviteId")
  VALUES (v_uid, v_username, v_email, v_name, p_role, 'active', v_dept, 'admin-created');

  SELECT COALESCE("displayName", 'Admin') INTO v_admin_name FROM public.users WHERE uid = auth.uid();

  INSERT INTO public.audit_logs (id, "actorUid", "actorName", "actorRole", action, "targetType", "targetId", summary)
  VALUES (
    'aud-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8),
    auth.uid(), COALESCE(v_admin_name, 'Admin'), 'admin', 'CREATE_USER', 'users', v_uid::text,
    'Created @' || v_username || ' as ' || p_role
  );

  RETURN jsonb_build_object('uid', v_uid, 'username', v_username, 'role', p_role);
END;
$$;

-- 6. Admin Resets Any User's Password
CREATE OR REPLACE FUNCTION public.admin_reset_user_password(
  p_target_uid UUID,
  p_new_password TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_username TEXT;
  v_admin_name TEXT;
BEGIN
  IF NOT public.sums_is_admin() THEN
    RAISE EXCEPTION 'permission denied: admin role required' USING ERRCODE = '42501';
  END IF;

  IF p_new_password IS NULL OR char_length(p_new_password) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters.' USING ERRCODE = '22023';
  END IF;

  UPDATE auth.users
  SET encrypted_password = crypt(p_new_password, gen_salt('bf')),
      updated_at = now()
  WHERE id = p_target_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(username, email) INTO v_username FROM public.users WHERE uid = p_target_uid;
  SELECT COALESCE("displayName", 'Admin') INTO v_admin_name FROM public.users WHERE uid = auth.uid();

  INSERT INTO public.audit_logs (id, "actorUid", "actorName", "actorRole", action, "targetType", "targetId", summary)
  VALUES (
    'aud-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8),
    auth.uid(), COALESCE(v_admin_name, 'Admin'), 'admin', 'RESET_USER_PASSWORD', 'users', p_target_uid::text,
    'Updated password for @' || COALESCE(v_username, p_target_uid::text)
  );
END;
$$;

-- 7. Admin Approves a Pending Username Request Immediately (no invite claim needed)
CREATE OR REPLACE FUNCTION public.approve_pending_user(
  p_request_id UUID,
  p_role TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_req public.access_requests%ROWTYPE;
  v_username TEXT;
  v_admin_name TEXT;
BEGIN
  IF NOT public.sums_is_admin() THEN
    RAISE EXCEPTION 'permission denied: admin role required' USING ERRCODE = '42501';
  END IF;

  IF p_role NOT IN ('admin', 'operator', 'viewer') THEN
    RAISE EXCEPTION 'Invalid role: %', p_role USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_req FROM public.access_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Access request not found' USING ERRCODE = 'P0002';
  END IF;

  v_username := COALESCE(v_req.username, lower(regexp_replace(split_part(v_req.email, '@', 1), '[^a-zA-Z0-9._-]', '', 'g')));

  UPDATE public.access_requests SET status = 'approved' WHERE id = p_request_id;

  INSERT INTO public.users (uid, username, email, "displayName", role, status, department, "inviteId")
  VALUES (
    v_req.uid,
    v_username,
    lower(v_req.email),
    left(v_req."displayName", 80),
    p_role,
    'active',
    left(COALESCE(NULLIF(v_req.department, ''), 'Operations'), 60),
    'approved-request'
  )
  ON CONFLICT (uid) DO UPDATE
  SET role = EXCLUDED.role,
      status = 'active',
      username = COALESCE(public.users.username, EXCLUDED.username);

  SELECT COALESCE("displayName", 'Admin') INTO v_admin_name FROM public.users WHERE uid = auth.uid();

  INSERT INTO public.audit_logs (id, "actorUid", "actorName", "actorRole", action, "targetType", "targetId", summary)
  VALUES (
    'aud-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8),
    auth.uid(), COALESCE(v_admin_name, 'Admin'), 'admin', 'APPROVE_REQUEST', 'users', v_req.uid::text,
    'Approved @' || v_username || ' as ' || p_role
  );
END;
$$;

-- 8. Admin Deletes a Staff User Completely (frees up username)
CREATE OR REPLACE FUNCTION public.admin_delete_user(p_target_uid UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_username TEXT;
  v_admin_name TEXT;
BEGIN
  IF NOT public.sums_is_admin() THEN
    RAISE EXCEPTION 'permission denied: admin role required' USING ERRCODE = '42501';
  END IF;

  IF p_target_uid = auth.uid() THEN
    RAISE EXCEPTION 'Cannot delete your own admin account' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(username, email) INTO v_username FROM public.users WHERE uid = p_target_uid;
  SELECT COALESCE("displayName", 'Admin') INTO v_admin_name FROM public.users WHERE uid = auth.uid();

  DELETE FROM auth.users WHERE id = p_target_uid;

  INSERT INTO public.audit_logs (id, "actorUid", "actorName", "actorRole", action, "targetType", "targetId", summary)
  VALUES (
    'aud-' || extract(epoch from now())::bigint || '-' || substr(gen_random_uuid()::text, 1, 8),
    auth.uid(), COALESCE(v_admin_name, 'Admin'), 'admin', 'DELETE_USER', 'users', p_target_uid::text,
    'Deleted @' || COALESCE(v_username, p_target_uid::text)
  );
END;
$$;

-- 9. Update ensure_or_claim_user_profile so email confirmation is NEVER required
CREATE OR REPLACE FUNCTION public.ensure_or_claim_user_profile(p_display_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.users%ROWTYPE;
  v_request public.access_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('profile', NULL, 'pendingRequest', NULL);
  END IF;

  SELECT * INTO v_profile FROM public.users WHERE uid = v_uid;
  IF FOUND THEN
    RETURN jsonb_build_object('profile', to_jsonb(v_profile), 'pendingRequest', NULL);
  END IF;

  SELECT * INTO v_request FROM public.access_requests WHERE uid = v_uid;
  IF FOUND THEN
    RETURN jsonb_build_object('profile', NULL, 'pendingRequest', to_jsonb(v_request));
  END IF;

  RETURN jsonb_build_object('profile', NULL, 'pendingRequest', NULL);
END;
$$;

-- 10. Strict Function Permissions
REVOKE ALL ON FUNCTION public.check_bootstrap_needed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_bootstrap_needed() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.register_username_account(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_username_account(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.admin_create_user(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_user(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_reset_user_password(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reset_user_password(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.approve_pending_user(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_pending_user(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_delete_user(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.ensure_or_claim_user_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_or_claim_user_profile(TEXT) TO authenticated;

-- 11. Refresh Supabase PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
