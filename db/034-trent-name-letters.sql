-- db/034-trent-name-letters.sql
-- The voice helper's name (db/033-trent-assistant-name.sql, profiles.assistant_name) may hold the
-- letters of any alphabet, accents included: Zoë, Hélène, Олена. db/033's check took plain
-- letters alone (A to Z), so such a name was refused by the database. This file puts a wider
-- check in its place, under the same name:
--   profiles_assistant_name_check   null, or 1 to 24 characters with at least one that is not a
--                                   space or an apostrophe, and none of: a control character,
--                                   a symbol or punctuation mark of the keyboard other than the
--                                   apostrophe (! " # $ % & ( ) * + , - . / : ; < = > ? @ [ \ ]
--                                   ^ _ ` { | } ~), the Latin 1 signs, general punctuation
--                                   (dashes, curly quotes, invisible marks), arrows, mathematical
--                                   and technical signs, box and shape drawing, and emoji.
-- The application holds the exact rule and checks it before it writes (lib/trent/rules.js
-- cleanAssistantName: letters, combining marks and numbers of any alphabet, spaces and
-- apostrophes, with a letter or a number among them). The database's check is the wider of the
-- two on purpose, written as ranges of characters so it reads the same under every collation: it
-- never refuses a name the application takes, and it still refuses markup and symbols.
-- Every name stored under db/033's rule passes this one, so no row changes and none is refused.
-- Run once in the Supabase SQL editor, after db/033-trent-assistant-name.sql.
-- IDEMPOTENT: the check is replaced only while it is db/033's own (its definition names the
-- plain letters, A-Za-z0-9). A second run finds this file's check and changes nothing. A check
-- of that name that is neither (one put there by hand) is left exactly as it is. Where no check
-- of that name is on the table, this file's is added. Every other constraint on public.profiles
-- is left exactly as it is: profiles_pkey, profiles_plan_check, profiles_billing_interval_check,
-- profiles_onboarding_step_check, profiles_board_check, profiles_signup_source_check,
-- profiles_invite_code_key, profiles_invite_code_check, profiles_invited_by_fkey and
-- profiles_not_invited_by_self. No column, policy, index, trigger or grant is touched, and no
-- other table. Where public.profiles or the column is not there the file says so and does
-- nothing.
-- The application tolerates this file not having run: a name in plain letters saves as before,
-- and for a name with an accent the profile page says that it could not be saved yet.

DO $$
DECLARE
  held text;
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE NOTICE 'db/034: public.profiles is not there yet. Run the schema first, then this file again.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'assistant_name') THEN
    RAISE NOTICE 'db/034: profiles.assistant_name is not there yet. Run db/033-trent-assistant-name.sql first, then this file again.';
    RETURN;
  END IF;

  SELECT pg_get_constraintdef(oid) INTO held FROM pg_constraint
    WHERE conname = 'profiles_assistant_name_check' AND conrelid = 'public.profiles'::regclass;
  -- Already this file's check, or one of that name put there by hand: left as it is.
  IF held IS NOT NULL AND position('A-Za-z0-9' IN held) = 0 THEN
    RETURN;
  END IF;
  IF held IS NOT NULL THEN
    ALTER TABLE public.profiles DROP CONSTRAINT profiles_assistant_name_check;
  END IF;
  ALTER TABLE public.profiles ADD CONSTRAINT profiles_assistant_name_check
    CHECK (assistant_name IS NULL OR (
      char_length(assistant_name) BETWEEN 1 AND 24
      AND assistant_name ~ '[^ '']'
      AND assistant_name !~ '[\u0001-\u001f!-&(-/:-@\[-`{-©«-±´¶-¸»¿×÷ -⁯←-⏿─-❵\U0001f000-\U0001faff]'
    ));
  COMMENT ON COLUMN public.profiles.assistant_name IS 'The realtor''s name for the voice helper. 1 to 24 letters of any alphabet, numbers, spaces and apostrophes. Null reads as Trent.';
END $$;
