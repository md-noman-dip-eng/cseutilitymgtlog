-- SUMS — Daily Generator Logbook & Monthly Performance Management
-- Normalized Supabase PostgreSQL Schema (6 Tables)
-- Execute in Supabase SQL Editor

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Generators Master Table
CREATE TABLE IF NOT EXISTS public.generators (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  capacity_kva NUMERIC(10,2) NOT NULL CHECK (capacity_kva > 0),
  rated_pf NUMERIC(4,2) NOT NULL DEFAULT 0.80 CHECK (rated_pf > 0 AND rated_pf <= 1),
  tank_name TEXT,
  meter_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.generators (id, name, capacity_kva, rated_pf, tank_name, meter_available)
VALUES
  ('gen-50', 'Generator 1 – 50 kVA', 50, 0.80, 'Tank 1 (50 kVA)', FALSE),
  ('gen-300', 'Generator 2 – 300 kVA', 300, 0.80, 'Tank 2 (300 kVA)', TRUE),
  ('gen-400', 'Generator 3 – 400 kVA', 400, 0.80, 'Tank 3 (400 kVA)', TRUE)
ON CONFLICT (id) DO NOTHING;

-- 2. Daily Generator Logbook Table
CREATE TABLE IF NOT EXISTS public.generator_daily_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  generator_id TEXT NOT NULL REFERENCES public.generators(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  reading_time TIME,
  prev_hour_reading NUMERIC(12,2) CHECK (prev_hour_reading >= 0),
  curr_hour_reading NUMERIC(12,2) CHECK (curr_hour_reading >= 0),
  daily_running_hours NUMERIC(10,2) CHECK (daily_running_hours >= 0),
  cumulative_hours NUMERIC(14,2) CHECK (cumulative_hours >= 0),
  meter_reset BOOLEAN NOT NULL DEFAULT FALSE,
  reset_note TEXT,
  fuel_refill_liters NUMERIC(12,2) CHECK (fuel_refill_liters >= 0),
  fuel_refill_date DATE,
  diesel_received_liters NUMERIC(12,2) CHECK (diesel_received_liters >= 0),
  fuel_opening_stock NUMERIC(12,2) CHECK (fuel_opening_stock >= 0),
  fuel_closing_stock NUMERIC(12,2) CHECK (fuel_closing_stock >= 0),
  prev_kwh NUMERIC(14,2) CHECK (prev_kwh >= 0),
  curr_kwh NUMERIC(14,2) CHECK (curr_kwh >= 0),
  remarks TEXT,
  recorded_by TEXT,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Prevent duplicate daily entries for same generator and date
  CONSTRAINT uq_gen_daily_log UNIQUE (generator_id, log_date)
);

-- 3. Fuel Transactions Table
CREATE TABLE IF NOT EXISTS public.generator_fuel_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  generator_id TEXT NOT NULL REFERENCES public.generators(id) ON DELETE CASCADE,
  daily_log_id UUID REFERENCES public.generator_daily_logs(id) ON DELETE SET NULL,
  tx_date DATE NOT NULL,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('refill', 'received', 'opening_stock', 'closing_stock', 'adjustment')),
  liters NUMERIC(12,2) NOT NULL CHECK (liters >= 0),
  unit_price NUMERIC(10,2) CHECK (unit_price >= 0),
  supplier TEXT,
  remarks TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Optional Energy (kWh) Logs Table
CREATE TABLE IF NOT EXISTS public.generator_energy_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  generator_id TEXT NOT NULL REFERENCES public.generators(id) ON DELETE CASCADE,
  daily_log_id UUID REFERENCES public.generator_daily_logs(id) ON DELETE SET NULL,
  reading_date DATE NOT NULL,
  prev_kwh NUMERIC(14,2) CHECK (prev_kwh >= 0),
  curr_kwh NUMERIC(14,2) CHECK (curr_kwh >= 0),
  generated_kwh NUMERIC(14,2) CHECK (generated_kwh >= 0),
  avg_load_kw NUMERIC(10,2) CHECK (avg_load_kw >= 0),
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Preventive Maintenance Logs (Cumulative Hour Based)
CREATE TABLE IF NOT EXISTS public.generator_maintenance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  generator_id TEXT NOT NULL REFERENCES public.generators(id) ON DELETE CASCADE,
  task_type TEXT NOT NULL CHECK (task_type IN (
    'engine_oil', 'oil_filter', 'fuel_filter', 'air_filter',
    'battery', 'coolant', 'general_service', 'hour_meter_replacement'
  )),
  interval_hours NUMERIC(10,2) NOT NULL DEFAULT 250 CHECK (interval_hours > 0),
  last_service_date DATE NOT NULL,
  last_service_hours NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (last_service_hours >= 0),
  technician TEXT,
  cost NUMERIC(12,2) CHECK (cost >= 0),
  remarks TEXT,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Hour Meter Audit History (Immutable)
CREATE TABLE IF NOT EXISTS public.generator_hour_meter_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  daily_log_id UUID REFERENCES public.generator_daily_logs(id) ON DELETE SET NULL,
  generator_id TEXT NOT NULL REFERENCES public.generators(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('edit', 'meter_reset', 'delete')),
  old_reading NUMERIC(12,2),
  new_reading NUMERIC(12,2),
  reason TEXT,
  actor_uid UUID REFERENCES auth.users(id),
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Helpful Indexes
CREATE INDEX IF NOT EXISTS idx_gen_daily_logs_gen_date ON public.generator_daily_logs (generator_id, log_date DESC);
CREATE INDEX IF NOT EXISTS idx_gen_maint_gen ON public.generator_maintenance_logs (generator_id, last_service_date DESC);
CREATE INDEX IF NOT EXISTS idx_gen_hm_hist_gen ON public.generator_hour_meter_history (generator_id, created_at DESC);

-- Automatic updated_at trigger
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_daily_logs_upd ON public.generator_daily_logs;
CREATE TRIGGER trg_daily_logs_upd BEFORE UPDATE ON public.generator_daily_logs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS trg_maint_logs_upd ON public.generator_maintenance_logs;
CREATE TRIGGER trg_maint_logs_upd BEFORE UPDATE ON public.generator_maintenance_logs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
