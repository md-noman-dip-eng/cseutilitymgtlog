-- SUMS / CSE Utility Log Management
-- Supabase PostgreSQL Schema: Monthly Generator Fuel Management & Performance Analysis

CREATE TABLE IF NOT EXISTS public.monthly_generator_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  generator_id TEXT NOT NULL CHECK (generator_id IN ('gen-50', 'gen-300', 'gen-400')),
  generator_name TEXT NOT NULL,
  capacity_kva NUMERIC(10,2) NOT NULL CHECK (capacity_kva > 0),
  rated_pf NUMERIC(4,2) NOT NULL DEFAULT 0.80 CHECK (rated_pf > 0 AND rated_pf <= 1),
  fuel_type TEXT NOT NULL DEFAULT 'Diesel',
  report_year INT NOT NULL CHECK (report_year BETWEEN 2000 AND 2100),
  report_month INT NOT NULL CHECK (report_month BETWEEN 1 AND 12),

  -- Fuel Info (Litres & BDT)
  opening_fuel NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (opening_fuel >= 0),
  fuel_purchased NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fuel_purchased >= 0),
  transfer_in NUMERIC(12,2) DEFAULT 0 CHECK (transfer_in >= 0),
  transfer_out NUMERIC(12,2) DEFAULT 0 CHECK (transfer_out >= 0),
  closing_fuel NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (closing_fuel >= 0),
  diesel_price NUMERIC(10,2) CHECK (diesel_price >= 0),
  purchases JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Operating Info
  hour_opening NUMERIC(12,2) CHECK (hour_opening >= 0),
  hour_closing NUMERIC(12,2) CHECK (hour_closing >= 0),
  manual_hours NUMERIC(8,2) CHECK (manual_hours >= 0 AND manual_hours <= 744),
  manual_minutes INT CHECK (manual_minutes BETWEEN 0 AND 59),
  total_starts INT CHECK (total_starts >= 0),
  testing_hours NUMERIC(8,2) CHECK (testing_hours >= 0),

  -- Electrical Info
  kwh_opening NUMERIC(14,2) CHECK (kwh_opening >= 0),
  kwh_closing NUMERIC(14,2) CHECK (kwh_closing >= 0),
  kwh_multiplier NUMERIC(8,2) DEFAULT 1 CHECK (kwh_multiplier > 0),
  manual_kwh NUMERIC(14,2) CHECK (manual_kwh >= 0),
  actual_avg_pf NUMERIC(4,2) CHECK (actual_avg_pf > 0 AND actual_avg_pf <= 1),

  meter_reset BOOLEAN NOT NULL DEFAULT FALSE,
  remarks TEXT,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Prevents duplicate report for the same generator + month + year
  CONSTRAINT uq_monthly_gen_period UNIQUE (generator_id, report_year, report_month)
);

CREATE TABLE IF NOT EXISTS public.generator_thresholds (
  generator_id TEXT PRIMARY KEY CHECK (generator_id IN ('gen-50', 'gen-300', 'gen-400')),
  max_lph NUMERIC(10,2),
  min_lph NUMERIC(10,2),
  max_sfc NUMERIC(6,3),
  min_kwh_per_l NUMERIC(6,2),
  max_load_pct NUMERIC(5,2) DEFAULT 95,
  warning_ratio NUMERIC(3,2) DEFAULT 0.85,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed default alert limits for the 3 office generators
INSERT INTO public.generator_thresholds (generator_id, max_lph, min_lph, max_sfc, min_kwh_per_l, max_load_pct, warning_ratio)
VALUES
  ('gen-50', 14.0, 1.5, 0.420, 2.30, 95, 0.85),
  ('gen-300', 65.0, 6.0, 0.360, 2.80, 95, 0.85),
  ('gen-400', 88.0, 8.0, 0.350, 2.90, 95, 0.85)
ON CONFLICT (generator_id) DO NOTHING;

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_monthly_gen_updated ON public.monthly_generator_reports;
CREATE TRIGGER trg_monthly_gen_updated
BEFORE UPDATE ON public.monthly_generator_reports
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
