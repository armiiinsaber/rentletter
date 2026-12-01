-- db/031-tenant-accounts.sql
-- Tenants get accounts: one login per email (Supabase Auth, the users a realtor signs in with), a
-- password, and the tenant profile that login owns (lib/tenantAccount.js,
-- lib/tenantProfileStore.js, lib/realtorSession.js). Run once in the Supabase SQL editor, after
-- db/tenant-profiles.sql.
--
-- WHAT IT DOES
--
-- 1. tenant_profiles learns the login it belongs to.
--      auth_user_id          uuid, nullable, the auth user that owns this profile. One profile a
--                            login (tenant_profiles_auth_user_id_key); the profile outlives the
--                            login (tenant_profiles_auth_user_id_fkey, ON DELETE SET NULL).
--      draft                 boolean, NOT NULL, default false. True for the profile an account
--                            builds on before its email is confirmed. A draft is keyed by its
--                            account and never by its email, so nothing that looks a profile up by
--                            email can reach it. Confirming the email is the only thing that turns
--                            a draft into the email's profile, or hands the email's existing
--                            profile to the login (lib/tenantAccount.js confirmAccount).
--      sessions_valid_after  timestamptz, nullable. Sign out everywhere: a tenant session opened
--                            before this moment no longer works.
--
-- 2. The email of a profile stays unique among the profiles that are not drafts. A draft carries
--    the email its account signed up with, which a profile from an earlier application may
--    already hold; until the account confirms, the two stand side by side. The table's plain
--    UNIQUE (email) is replaced by the partial unique index tenant_profiles_email_live_key
--    (email, WHERE NOT draft). The index is made first, then the constraint goes, in one
--    transaction: no moment without the rule. email_key keeps its own UNIQUE, untouched.
--
-- 3. A tenant sign up gets no realtor profile, no trial and no founder slot. Production holds two
--    triggers on auth.users: handle_new_user (AFTER INSERT: the profiles row, and a founder slot
--    for a user confirmed as it is made) and handle_user_confirmed (AFTER UPDATE: a founder slot
--    when the email becomes confirmed). Both functions are replaced in place with one line added
--    at the top: a user whose raw_app_meta_data says account_kind 'tenant' is returned at once.
--    That mark is written by the server, with the service role, in the same call that makes the
--    user (auth.admin.createUser), so it is there when handle_new_user fires; a user cannot
--    change app metadata. For every other user both functions do exactly what they did: the same
--    statements, in the same order, SECURITY DEFINER, search_path public. The triggers
--    themselves, public.assign_founder_slot and profiles_start_trial are not touched.
--
-- 4. Row level security refuses a tenant only session on every table a browser role reads. A
--    tenant only user has no profiles row, so the policies keyed on auth.uid() already give it
--    nothing; this makes the wall explicit and independent of that. One RESTRICTIVE policy a
--    table, named <table>_not_tenant_only, FOR ALL TO authenticated, on listings,
--    listing_applicants, profiles, events, event_reads, closings and application_events: the
--    session's own app_metadata must not say account_kind 'tenant'. A restrictive policy only
--    ever narrows: every existing policy is left as it is, and a realtor's session passes as
--    before. tenant_profiles keeps row level security on with no policy: service role only.
--
-- IDEMPOTENT. The columns are ADD COLUMN IF NOT EXISTS; each constraint is added only when no
-- constraint of its name exists; the index is CREATE UNIQUE INDEX IF NOT EXISTS; the old UNIQUE
-- (email) is dropped only where one is found, by what it covers and never by its name; the two
-- functions are CREATE OR REPLACE with the same text every run; each policy is made only when no
-- policy of its name exists on its table. No row is changed. A second run changes nothing.
-- Where a part of the database is not there (tenant_profiles, auth.users, a trigger function, a
-- table, auth.jwt()), that part says so and is skipped; run the file again once it is.
--
-- The application tolerates this file not having run: it asks the table for the new columns
-- (lib/tenantProfileStore.js accountsReady) and, until they are there, makes no account and
-- offers tenants the emailed sign in link alone, as before.
--
-- scripts/verify-migrations.mjs proves: a realtor sign up still gets the profiles row, the trial
-- and a founder slot on confirming; a tenant sign up gets none of the three, before and after
-- confirming, and can never take a founder slot; a tenant only session reads and writes no row
-- of the seven tables while a realtor's reads its own; and a second run changes nothing.

DO $$
DECLARE
  old_unique text;
  tbl text;
BEGIN
  -- ── 1 and 2: tenant_profiles ───────────────────────────────────────────────────────────────
  IF to_regclass('public.tenant_profiles') IS NULL THEN
    RAISE NOTICE 'db/031: public.tenant_profiles is not there yet. Run db/tenant-profiles.sql, then this file again.';
  ELSE
    ALTER TABLE public.tenant_profiles ADD COLUMN IF NOT EXISTS auth_user_id uuid;
    ALTER TABLE public.tenant_profiles ADD COLUMN IF NOT EXISTS draft boolean NOT NULL DEFAULT false;
    ALTER TABLE public.tenant_profiles ADD COLUMN IF NOT EXISTS sessions_valid_after timestamptz;
    COMMENT ON COLUMN public.tenant_profiles.auth_user_id IS 'The login (auth.users) this profile belongs to, once its email was confirmed, or whose draft this is. Null: a profile with no account (lib/tenantAccount.js).';
    COMMENT ON COLUMN public.tenant_profiles.draft IS 'True for the profile an account builds on before its email is confirmed. Keyed by the account, never found by its email (lib/tenantProfileStore.js createDraft).';
    COMMENT ON COLUMN public.tenant_profiles.sessions_valid_after IS 'Sign out everywhere: a tenant session opened before this moment no longer works (lib/tenantProfileStore.js endAllSessions).';

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_profiles_auth_user_id_key') THEN
      ALTER TABLE public.tenant_profiles ADD CONSTRAINT tenant_profiles_auth_user_id_key UNIQUE (auth_user_id);
    END IF;
    IF to_regclass('auth.users') IS NULL THEN
      RAISE NOTICE 'db/031: auth.users is not there. tenant_profiles.auth_user_id is added without its foreign key; run this file again where auth.users exists.';
    ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_profiles_auth_user_id_fkey') THEN
      ALTER TABLE public.tenant_profiles ADD CONSTRAINT tenant_profiles_auth_user_id_fkey FOREIGN KEY (auth_user_id) REFERENCES auth.users (id) ON DELETE SET NULL;
    END IF;

    -- The email: unique among the profiles that are not drafts. The index first, then the plain
    -- UNIQUE (email) goes, found by the one column it covers.
    CREATE UNIQUE INDEX IF NOT EXISTS tenant_profiles_email_live_key ON public.tenant_profiles (email) WHERE NOT draft;
    FOR old_unique IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = 'public.tenant_profiles'::regclass AND c.contype = 'u'
        AND c.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attname = 'email')]::smallint[]
    LOOP
      EXECUTE format('ALTER TABLE public.tenant_profiles DROP CONSTRAINT %I', old_unique);
    END LOOP;
  END IF;

  -- ── 3: the sign up triggers ────────────────────────────────────────────────────────────────
  IF to_regprocedure('public.handle_new_user()') IS NULL THEN
    RAISE NOTICE 'db/031: public.handle_new_user() is not there. Nothing to replace.';
  ELSE
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
begin
  if coalesce(new.raw_app_meta_data ->> 'account_kind', '') = 'tenant' then
    return new;
  end if;
  insert into public.profiles (id, email, subscription_status)
  values (new.id, new.email, 'pending')
  on conflict (id) do nothing;
  if new.email_confirmed_at is not null then
    perform public.assign_founder_slot(new.id);
  end if;
  return new;
end
$body$
    $fn$;
  END IF;
  IF to_regprocedure('public.handle_user_confirmed()') IS NULL THEN
    RAISE NOTICE 'db/031: public.handle_user_confirmed() is not there. Nothing to replace.';
  ELSE
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.handle_user_confirmed() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
begin
  if coalesce(new.raw_app_meta_data ->> 'account_kind', '') = 'tenant' then
    return new;
  end if;
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    perform public.assign_founder_slot(new.id);
  end if;
  return new;
end
$body$
    $fn$;
  END IF;

  -- ── 4: row level security ──────────────────────────────────────────────────────────────────
  IF to_regprocedure('auth.jwt()') IS NULL THEN
    RAISE NOTICE 'db/031: auth.jwt() is not there. No policy is added; run this file again where it exists.';
  ELSE
    FOREACH tbl IN ARRAY ARRAY['listings', 'listing_applicants', 'profiles', 'events', 'event_reads', 'closings', 'application_events']
    LOOP
      IF to_regclass(format('public.%I', tbl)) IS NULL THEN
        RAISE NOTICE 'db/031: public.% is not there. No policy is added to it.', tbl;
      ELSIF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl AND policyname = tbl || '_not_tenant_only') THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (coalesce(auth.jwt() -> ''app_metadata'' ->> ''account_kind'', '''') <> ''tenant'') WITH CHECK (coalesce(auth.jwt() -> ''app_metadata'' ->> ''account_kind'', '''') <> ''tenant'')',
          tbl || '_not_tenant_only', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;
