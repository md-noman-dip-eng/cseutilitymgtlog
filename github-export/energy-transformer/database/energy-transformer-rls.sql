-- CSE Utility Log Management (SUMS) — Smart Energy Meter & Transformer RLS Policies
-- Requires public.profiles(id UUID, role TEXT CHECK (role IN ('admin','operator','viewer')))

ALTER TABLE public.transformer_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.electricity_tariffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.energy_meter_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transformer_performance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_energy_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.energy_meter_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.energy_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.sums_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 1. transformer_details (Staff read, Admin write)
CREATE POLICY "staff read transformer_details" ON public.transformer_details
  FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "admin manage transformer_details" ON public.transformer_details
  FOR ALL TO authenticated USING (public.sums_role() = 'admin') WITH CHECK (public.sums_role() = 'admin');

-- 2. electricity_tariffs (Staff read, Admin write ONLY)
CREATE POLICY "staff read electricity_tariffs" ON public.electricity_tariffs
  FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "admin manage electricity_tariffs" ON public.electricity_tariffs
  FOR ALL TO authenticated USING (public.sums_role() = 'admin') WITH CHECK (public.sums_role() = 'admin');

-- 3. energy_meter_readings (Staff read, Operator/Admin insert & update, Admin delete)
CREATE POLICY "staff read energy_readings" ON public.energy_meter_readings
  FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op insert energy_readings" ON public.energy_meter_readings
  FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "op update energy_readings" ON public.energy_meter_readings
  FOR UPDATE TO authenticated USING (public.sums_role() IN ('admin','operator'))
  WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "admin delete energy_readings" ON public.energy_meter_readings
  FOR DELETE TO authenticated USING (public.sums_role() = 'admin');

-- 4. transformer_performance (Staff read, Operator/Admin write, Admin delete)
CREATE POLICY "staff read transformer_perf" ON public.transformer_performance
  FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op write transformer_perf" ON public.transformer_performance
  FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "op update transformer_perf" ON public.transformer_performance
  FOR UPDATE TO authenticated USING (public.sums_role() IN ('admin','operator'))
  WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "admin delete transformer_perf" ON public.transformer_performance
  FOR DELETE TO authenticated USING (public.sums_role() = 'admin');

-- 5. generator_energy_readings (Staff read, Operator/Admin write, Admin delete)
CREATE POLICY "staff read gen_energy_readings" ON public.generator_energy_readings
  FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op write gen_energy_readings" ON public.generator_energy_readings
  FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "op update gen_energy_readings" ON public.generator_energy_readings
  FOR UPDATE TO authenticated USING (public.sums_role() IN ('admin','operator'))
  WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "admin delete gen_energy_readings" ON public.generator_energy_readings
  FOR DELETE TO authenticated USING (public.sums_role() = 'admin');

-- 6. energy_meter_settings (Staff read, Admin write ONLY)
CREATE POLICY "staff read energy_settings" ON public.energy_meter_settings
  FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "admin manage energy_settings" ON public.energy_meter_settings
  FOR ALL TO authenticated USING (public.sums_role() = 'admin') WITH CHECK (public.sums_role() = 'admin');

-- 7. energy_audit_logs (Append-only immutable audit history)
CREATE POLICY "staff read energy_audit_logs" ON public.energy_audit_logs
  FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op insert energy_audit_logs" ON public.energy_audit_logs
  FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
-- No UPDATE or DELETE policies: audit trail is strictly immutable.
