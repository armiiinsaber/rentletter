-- db/037-document-checks.sql
-- The edit check on a credit report a tenant uploads (lib/documentCheck, pages/api/documents):
-- one row each time a report is checked. Run once in the Supabase SQL editor, after the base
-- tables (profiles, listings, applications, listing_applicants).
--
-- What it creates:
--   1. public.document_checks   the application, the upload (the held file's own row id,
--                               applicant_documents.id), the result, the reasons, how old the
--                               report was in whole days, whether the name or the address on it
--                               differed from the application, the version of the check and the
--                               time. A new upload is a new row: a row is never rewritten, so the
--                               realtor sees every result an application has had.
--   2. A trigger that refuses any change to a row once it is written.
--   3. Row level security. A realtor reads the checks of their own applications and writes
--      nothing: rows are written by the server routes alone, with the service role. Nothing is
--      granted to anon.
--
-- What it never holds: no file, no part of one, no text from one, no name, no address, no date
-- and no figure of the report. A reason is one of a fixed list of codes
-- (lib/documentCheck/rules.js REASONS), held by a constraint, so no free text can be stored; the
-- age is a count of days; the mismatch is which of the two differed, never either value.
--
-- The timeline (events.type) gains nothing: asking for a fresh download writes to the tenant and
-- the bell has nothing to say about it, so db/events.sql, db/021-realtor-circle.sql and
-- lib/eventTypes.js are as they were.
--
-- IDEMPOTENT: the table and the indexes are IF NOT EXISTS, the function is CREATE OR REPLACE,
-- the trigger is dropped if it is there and created again with the same definition, the policy is
-- created only when it is missing, and the grants and revokes repeat without effect. A second
-- run changes no column, constraint, index, policy, grant or row.
--
-- The application tolerates this file not having run: nothing is checked, Checked for edits and
-- Ask for a fresh download stay hidden, and the server logs one line (lib/documentCheck/store.js).

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.applications') IS NULL
     OR to_regclass('public.listing_applicants') IS NULL THEN
    RAISE EXCEPTION 'db/037: profiles, applications and listing_applicants must exist first.';
  END IF;
END $$;

-- ── 1. The checks ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.document_checks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  link_id        uuid NOT NULL REFERENCES public.listing_applicants(id) ON DELETE CASCADE,
  document_id    uuid NOT NULL,
  result         text NOT NULL CONSTRAINT document_checks_result_check CHECK (result IN ('no_signs', 'looks_edited', 'could_not_check')),
  reasons        text[] NOT NULL DEFAULT '{}'::text[]
                 CONSTRAINT document_checks_reasons_check CHECK (reasons <@ ARRAY['saved_again', 'different_font', 'covered', 'history_unclear', 'font_unclear', 'cover_unclear', 'picture_page', 'photo', 'no_text', 'not_opened', 'too_long', 'made_once', 'one_set_of_fonts', 'nothing_over_text']::text[]),
  age_days       integer CONSTRAINT document_checks_age_check CHECK (age_days IS NULL OR age_days BETWEEN 0 AND 36500),
  mismatch       text CONSTRAINT document_checks_mismatch_check CHECK (mismatch IS NULL OR mismatch IN ('name', 'address', 'name_address')),
  check_version  integer NOT NULL CONSTRAINT document_checks_version_check CHECK (check_version >= 1),
  checked_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_checks_one_per_upload UNIQUE (document_id, check_version)
);
COMMENT ON TABLE public.document_checks IS 'The edit check on a credit report a tenant uploads (lib/documentCheck). One row a checked upload, never rewritten. Holds the result and coded reasons only: no file content and no figure of the report.';
COMMENT ON COLUMN public.document_checks.document_id IS 'The held file''s own row, applicant_documents.id (db/documents.sql). Not a foreign key: that table is set up by its own file, and its rows outlive the file they name.';
COMMENT ON COLUMN public.document_checks.reasons IS 'Codes from a fixed list (lib/documentCheck/rules.js REASONS). The words are built in code.';
COMMENT ON COLUMN public.document_checks.age_days IS 'Whole days between the report''s date and the upload. The date itself is not stored.';
COMMENT ON COLUMN public.document_checks.mismatch IS 'Which of the name and the address on the report differed from the application. Neither value is stored.';

CREATE INDEX IF NOT EXISTS document_checks_link_idx ON public.document_checks (link_id, checked_at);
CREATE INDEX IF NOT EXISTS document_checks_profile_idx ON public.document_checks (profile_id);
CREATE INDEX IF NOT EXISTS document_checks_application_idx ON public.document_checks (application_id);

-- ── 2. A row is never rewritten ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.document_checks_keep() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'document_checks: a check is never rewritten. A new upload is a new row.';
END $$;
DROP TRIGGER IF EXISTS document_checks_no_update ON public.document_checks;
CREATE TRIGGER document_checks_no_update BEFORE UPDATE ON public.document_checks
  FOR EACH ROW EXECUTE FUNCTION public.document_checks_keep();
REVOKE ALL ON FUNCTION public.document_checks_keep() FROM PUBLIC, anon, authenticated;

-- ── 3. Row level security ────────────────────────────────────────────────────────────────────
ALTER TABLE public.document_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.document_checks FROM anon, authenticated;
-- A realtor reads the checks of their own applications, and writes none.
GRANT SELECT ON public.document_checks TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'document_checks' AND policyname = 'document_checks_select_own') THEN
    CREATE POLICY document_checks_select_own ON public.document_checks FOR SELECT TO authenticated USING (profile_id = auth.uid());
  END IF;
END $$;
