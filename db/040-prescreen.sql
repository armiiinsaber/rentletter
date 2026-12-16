-- db/040-prescreen.sql
-- Before you apply: the tenant's Yes or No to the listing's own terms, kept on the application.
-- The apply link opens on one short step that shows the listing's terms (the move in date, the
-- lease length, the monthly rent, and the pets and smoking rules where the listing has them) and
-- asks for a Yes or a No to each (pages/apply/[token].js, lib/prescreen.js). The answers are
-- written here once the application's row exists (pages/api/applications/mirror.js), and the
-- listing's realtor reads them as one plain line on the applicant.
-- Run once in the Supabase SQL editor, after the applications table exists.
-- IDEMPOTENT: the column is ADD COLUMN IF NOT EXISTS, nullable, with no default, so no existing
-- row is rewritten; the check is added only when it is not there; the comment is written again
-- with the same words. A second run changes nothing.
-- Row level security is as it is for applications: the table keeps row level security on with no
-- policy, so the service role alone reads and writes it, and this file adds no policy and no
-- grant. The new column is covered by that as every other column of the table is.
-- No index, trigger or other table is touched. Where there is no applications table the file says
-- so and does nothing.
-- The application tolerates this file not having run: the write that names the column is refused,
-- nothing is stored, the tenant's step and the submission work as they always do, nothing of it
-- shows on the realtor's side, and the server logs one line (pages/api/applications/mirror.js).
--
-- applications:
--   prescreen   null, or one object: { v, at, terms: [{ key, value, answer }] }.
--               key is one of moveIn, lease, rent, pets, smoking: the listing's own terms and
--               nothing else. value is the term in the listing's words as the server read them.
--               answer is yes or no. Never free text, and never anything about the tenant.
--               It is never read by Fit or by a rank, and never reaches a landlord's report.

DO $$
BEGIN
  IF to_regclass('public.applications') IS NULL THEN
    RAISE NOTICE 'db/040: public.applications is not there yet. Nothing was changed.';
    RETURN;
  END IF;
  ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS prescreen jsonb;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'applications_prescreen_shape' AND conrelid = 'public.applications'::regclass) THEN
    ALTER TABLE public.applications ADD CONSTRAINT applications_prescreen_shape
      CHECK (prescreen IS NULL OR CASE WHEN jsonb_typeof(prescreen) = 'object' AND jsonb_typeof(prescreen -> 'terms') = 'array' THEN jsonb_array_length(prescreen -> 'terms') BETWEEN 1 AND 5 ELSE false END);
  END IF;
  COMMENT ON COLUMN public.applications.prescreen IS 'Before you apply: the tenant''s yes or no to the listing''s own terms (move in date, lease length, monthly rent, pets rule, smoking rule), as { v, at, terms: [{ key, value, answer }] }. Null when the step was not answered. Read by the listing''s realtor only. Never read by Fit or a rank, never on a landlord''s report.';
  -- As for applications: row level security stays on. This changes nothing where it is already on.
  ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
END $$;
