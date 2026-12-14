-- db/038-name-parts.sql
-- A co applicant's and a guarantor's name in two parts. The forms ask for a first name and a last
-- name (components/tenant/PartiesCard.js, pages/party/[token].js), and application_parties keeps
-- the two beside full_name, which stays what every reader reads: the first name, one space, then
-- the last name (lib/tenantProfile.js nameFromForm, lib/parties.js partyRowFromForm,
-- lib/partyStore.js insertParty and updateParty).
-- The applicant's own two parts need no column: they live in the application's stored record
-- beside its full name (pages/api/generate.js, tenant.firstName and tenant.lastName), and
-- applications.full_name is untouched. So is every other table.
-- Run once in the Supabase SQL editor, after db/002-application-state-tables.sql.
-- IDEMPOTENT: each column is ADD COLUMN IF NOT EXISTS, nullable, with no default, so no existing
-- row is rewritten, and each comment is written again with the same words. A second run changes
-- nothing. No stored name is split or changed by this file: a row from before it keeps its
-- full_name alone, with both parts null, and its form opens on that name split at its last space
-- until the person saves it. No constraint, index, policy, trigger or grant is touched. Where
-- db/002 has not run there is no table to change: the file says so and does nothing.
-- The application tolerates this file not having run: a write that carries the two parts is made
-- again without them, the full name is stored as it always was, and the server logs one line
-- (lib/partyStore.js).
--
-- application_parties:
--   first_name  the first name as typed on the two field forms. Null: the row holds a full name alone.
--   last_name   the last name as typed, of one word or several. Null: the same.

DO $$
BEGIN
  IF to_regclass('public.application_parties') IS NULL THEN
    RAISE NOTICE 'db/038: public.application_parties is not there yet. Run db/002-application-state-tables.sql, then this file again.';
    RETURN;
  END IF;
  ALTER TABLE public.application_parties ADD COLUMN IF NOT EXISTS first_name text;
  ALTER TABLE public.application_parties ADD COLUMN IF NOT EXISTS last_name text;
  COMMENT ON COLUMN public.application_parties.first_name IS 'The first name as typed on the two field forms. full_name stays the first name, one space, then the last name. Null on a row that holds a full name alone.';
  COMMENT ON COLUMN public.application_parties.last_name IS 'The last name as typed on the two field forms, of one word or several. Null on a row that holds a full name alone.';
END $$;
