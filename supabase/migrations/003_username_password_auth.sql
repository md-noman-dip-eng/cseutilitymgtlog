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
