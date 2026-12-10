-- db/033-trent-assistant-name.sql
-- The name a realtor gives the voice helper in their dashboard (components/trent, lib/trent). One
-- column on profiles:
--   profiles.assistant_name   text, nullable, DEFAULT 'Trent'. 1 to 24 characters: letters, numbers,
--                             spaces and apostrophes only, with a letter or a number among them
--                             (profiles_assistant_name_check; lib/trent/rules.js cleanAssistantName
--                             holds the same rule, and the profile route checks it before it
--                             writes). Null reads as Trent.
-- Every realtor already there reads Trent, the default, and no other value of any row changes.
-- Written by the realtor's profile page through /api/profile/update (lib/realtorWrites.js
-- updateProfile). Read by the dashboard with the rest of the profile row, and by /api/trent.
-- Run once in the Supabase SQL editor, after db/032-listing-location.sql.
-- IDEMPOTENT: the column is added only if it is missing (ADD COLUMN IF NOT EXISTS), and the check
-- only when no constraint of its name is on the table. Every constraint already on public.profiles
-- is left exactly as it is: profiles_pkey, profiles_plan_check, profiles_billing_interval_check,
-- profiles_onboarding_step_check, profiles_board_check, profiles_signup_source_check,
-- profiles_invite_code_key, profiles_invite_code_check, profiles_invited_by_fkey and
-- profiles_not_invited_by_self. No policy, index, trigger or grant is touched, and no other
-- table. A second run changes nothing. Where public.profiles is not there the file says so and
-- does nothing.
-- The application tolerates this file not having run: the name is Trent, and the profile page
-- says that a new name could not be saved yet.

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE NOTICE 'db/033: public.profiles is not there yet. Run the schema first, then this file again.';
    RETURN;
  END IF;

  -- 1. The column. A constant default: no existing row is rewritten, and each reads Trent.
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assistant_name text DEFAULT 'Trent';
  COMMENT ON COLUMN public.profiles.assistant_name IS 'The realtor''s name for the voice helper. 1 to 24 letters, numbers, spaces and apostrophes. Null reads as Trent.';

  -- 2. The rule, added only when no constraint of its name is on the table.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_assistant_name_check' AND conrelid = 'public.profiles'::regclass) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_assistant_name_check
      CHECK (assistant_name IS NULL OR (assistant_name ~ '^[A-Za-z0-9 '']{1,24}$' AND assistant_name ~ '[A-Za-z0-9]'));
  END IF;
END $$;
