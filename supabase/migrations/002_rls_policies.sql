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
