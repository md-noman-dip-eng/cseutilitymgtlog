-- SUMS / CSE Utility Log Management
-- Supabase Row Level Security (RLS) Policies
-- Requires a public.profiles table with column role IN ('admin', 'operator', 'viewer')

ALTER TABLE public.monthly_generator_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generator_thresholds ENABLE ROW LEVEL SECURITY;

-- Helper: check current authenticated user's role
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Monthly Generator Reports:
-- Read: Any active authenticated user (admin/operator/viewer)
CREATE POLICY "Read monthly generator reports"
ON public.monthly_generator_reports FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'operator', 'viewer'));

-- Insert/Update: Admin or Operator only
CREATE POLICY "Insert monthly generator reports"
ON public.monthly_generator_reports FOR INSERT
TO authenticated
WITH CHECK (public.current_user_role() IN ('admin', 'operator'));

CREATE POLICY "Update monthly generator reports"
ON public.monthly_generator_reports FOR UPDATE
TO authenticated
USING (public.current_user_role() IN ('admin', 'operator'))
WITH CHECK (public.current_user_role() IN ('admin', 'operator'));

-- Delete: Admin only
CREATE POLICY "Delete monthly generator reports"
ON public.monthly_generator_reports FOR DELETE
TO authenticated
USING (public.current_user_role() = 'admin');

-- Generator Alert Thresholds:
-- Read: Authenticated staff
CREATE POLICY "Read generator thresholds"
ON public.generator_thresholds FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'operator', 'viewer'));

-- Write: Admin only
CREATE POLICY "Manage generator thresholds"
ON public.generator_thresholds FOR ALL
TO authenticated
USING (public.current_user_role() = 'admin')
WITH CHECK (public.current_user_role() = 'admin');
