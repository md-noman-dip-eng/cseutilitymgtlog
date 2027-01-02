-- Optional migration: 004_calculator_suite.sql
-- Enables cross-device cloud sync for Engineering Calculator Favorites, Preferences & History.
-- The app works immediately via localStorage even before running this migration.
-- Run this in Supabase SQL Editor anytime to activate cloud history sync per user.

CREATE TABLE IF NOT EXISTS public.calculator_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  favorites jsonb NOT NULL DEFAULT '[]'::jsonb,
  recent_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_standard text NOT NULL DEFAULT 'BNBC_2020',
  default_unit text NOT NULL DEFAULT 'SI',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.calculator_history (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  calc_id text NOT NULL,
  calc_title text NOT NULL,
  category text NOT NULL,
  standard_profile text NOT NULL,
  inputs jsonb NOT NULL DEFAULT '{}'::jsonb,
  outputs jsonb NOT NULL DEFAULT '[]'::jsonb,
  formula_summary text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ok',
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calc_history_user_created
  ON public.calculator_history (user_id, created_at DESC);

ALTER TABLE public.calculator_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calculator_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own calc preferences" ON public.calculator_preferences;
CREATE POLICY "Users manage own calc preferences"
  ON public.calculator_preferences
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own calc history" ON public.calculator_history;
CREATE POLICY "Users manage own calc history"
  ON public.calculator_history
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
