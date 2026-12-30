-- SUMS — Daily Generator Logbook Row Level Security (RLS) Policies
-- Requires public.profiles(id UUID, role TEXT CHECK (role IN ('admin','operator','viewer')))

ALTER TABLE public.generators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_daily_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_fuel_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_energy_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_maintenance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_hour_meter_history ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.sums_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Generators (Admin write, Staff read)
CREATE POLICY "staff read generators" ON public.generators FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "admin write generators" ON public.generators FOR ALL TO authenticated USING (public.sums_role() = 'admin') WITH CHECK (public.sums_role() = 'admin');

-- Daily Generator Logs (Staff read, Operator/Admin write, Admin delete)
CREATE POLICY "staff read daily logs" ON public.generator_daily_logs FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op insert daily logs" ON public.generator_daily_logs FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "op update daily logs" ON public.generator_daily_logs FOR UPDATE TO authenticated USING (public.sums_role() IN ('admin','operator')) WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "admin delete daily logs" ON public.generator_daily_logs FOR DELETE TO authenticated USING (public.sums_role() = 'admin');

-- Fuel Transactions
CREATE POLICY "staff read gen fuel tx" ON public.generator_fuel_transactions FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op write gen fuel tx" ON public.generator_fuel_transactions FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "op update gen fuel tx" ON public.generator_fuel_transactions FOR UPDATE TO authenticated USING (public.sums_role() IN ('admin','operator')) WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "admin delete gen fuel tx" ON public.generator_fuel_transactions FOR DELETE TO authenticated USING (public.sums_role() = 'admin');

-- Energy Logs
CREATE POLICY "staff read gen energy" ON public.generator_energy_logs FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op write gen energy" ON public.generator_energy_logs FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "op update gen energy" ON public.generator_energy_logs FOR UPDATE TO authenticated USING (public.sums_role() IN ('admin','operator')) WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "admin delete gen energy" ON public.generator_energy_logs FOR DELETE TO authenticated USING (public.sums_role() = 'admin');

-- Maintenance Logs
CREATE POLICY "staff read gen maint" ON public.generator_maintenance_logs FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op write gen maint" ON public.generator_maintenance_logs FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "op update gen maint" ON public.generator_maintenance_logs FOR UPDATE TO authenticated USING (public.sums_role() IN ('admin','operator')) WITH CHECK (public.sums_role() IN ('admin','operator'));
CREATE POLICY "admin delete gen maint" ON public.generator_maintenance_logs FOR DELETE TO authenticated USING (public.sums_role() = 'admin');

-- Hour Meter Audit History (Append-only immutable audit log)
CREATE POLICY "staff read hm history" ON public.generator_hour_meter_history FOR SELECT TO authenticated USING (public.sums_role() IN ('admin','operator','viewer'));
CREATE POLICY "op insert hm history" ON public.generator_hour_meter_history FOR INSERT TO authenticated WITH CHECK (public.sums_role() IN ('admin','operator'));
