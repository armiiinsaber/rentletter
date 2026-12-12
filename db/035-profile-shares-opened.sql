-- db/035-profile-shares-opened.sql
-- The tenant profile remembers that its tenant has opened Who can see your profile, so the
-- section counts as done on every device (components/tenant/ProfileLayout.js sectionStates).
-- Written by lib/tenantProfileStore.js recordSharesOpened, once, the first time, for the signed in
-- tenant's own profile (POST /api/tenant/profile shares-opened). No realtor reads it: the view a
-- realtor facing read goes through (tenant_profile_shareable, db/015) names its columns and does
-- not name this one.
-- Run once in the Supabase SQL editor, after db/tenant-profiles.sql.
-- IDEMPOTENT: the column is ADD COLUMN IF NOT EXISTS, nullable, with no default, so no existing
-- row is rewritten, and its comment is written again with the same words. A second run changes
-- nothing. Where db/tenant-profiles.sql has not run there is no table to change: the file says so
-- and does nothing.
-- The application tolerates this file not having run: the moment is kept in the profile's KV
-- record and the row is written without the column (lib/tenantProfileStore.js).
--
-- tenant_profiles:
--   shares_opened_at  when the tenant first opened Who can see your profile. Null: not opened yet.

DO $$
BEGIN
  IF to_regclass('public.tenant_profiles') IS NULL THEN
    RAISE NOTICE 'db/035: public.tenant_profiles is not there yet. Run db/tenant-profiles.sql, then this file again.';
    RETURN;
  END IF;
  ALTER TABLE public.tenant_profiles ADD COLUMN IF NOT EXISTS shares_opened_at timestamptz;
  COMMENT ON COLUMN public.tenant_profiles.shares_opened_at IS 'When the tenant first opened Who can see your profile on their own profile page (lib/tenantProfileStore.js recordSharesOpened). Null: not opened yet. Never read by a realtor.';
END $$;
