-- db/041-source-check.sql
-- The source check (lib/sourceCheck, pages/api/sourceCheck): before the founder office phones
-- the employer and the previous landlord of a Rentletter check, the server looks both up in
-- public sources, so the call can go to a number Rentletter found itself. Run once in the
-- Supabase SQL editor, after db/036-verification.sql.
--
-- What it creates:
--   1. public.source_check_runs   one row a run of a check: the check, which run it is (the
--                                 first, or the one more the founder may ask for), its state,
--                                 the findings as the server validated them, the pages they
--                                 came from, how many searches it made, the model's name, and
--                                 when it started and finished.
--   2. public.start_source_check(check, cap, again, model)
--                                 the one way a run starts. Under one lock it holds the three
--                                 limits, whoever calls: one run a check, one more when asked
--                                 again, and no more than the cap in any 24 hours across every
--                                 realtor. Past the cap it writes a row that says so and starts
--                                 nothing.
--   3. A trigger: a run that has finished never changes, and a running one changes only by
--      finishing.
--   4. Row level security, on, with no policy and nothing granted to anon or to authenticated:
--      the service role alone reads and writes, behind the server's own routes. A realtor
--      reads the findings of their own finished checks through the server
--      (pages/api/sourceCheck/findings.js), never from the table.
--
-- What a row never holds: nothing about the tenant. The findings are about the employer and
-- the previous landlord the tenant named, each one a sentence the server wrote itself from a
-- fixed list, a page address a search returned, and a business's public phone number. No text
-- from a web page is stored.
--
-- The timeline (events.type) gains nothing, and no other table changes.
--
-- IDEMPOTENT: the table and the indexes are IF NOT EXISTS, the functions are CREATE OR REPLACE,
-- the trigger is dropped if it is there and created again with the same definition, and the
-- revokes and grants repeat without effect. A second run changes no column, constraint, index,
-- policy, grant or row.
--
-- The application tolerates this file not having run: no source check runs, nothing of it
-- shows, and the server logs one line (lib/sourceCheck/store.js).

DO $$
BEGIN
  IF to_regclass('public.verification_checks') IS NULL THEN
    RAISE EXCEPTION 'db/041: run db/036-verification.sql first (verification_checks must exist).';
  END IF;
END $$;

-- ── 1. The runs ──────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.source_check_runs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  check_id    uuid NOT NULL REFERENCES public.verification_checks(id) ON DELETE CASCADE,
  -- 1 is the run made when the check was requested, 2 the one more the founder asked for.
  -- 0 is not a run: the row that says the daily limit was reached and nothing ran.
  run_number  smallint NOT NULL CONSTRAINT source_check_runs_number_check CHECK (run_number BETWEEN 0 AND 2),
  status      text NOT NULL CONSTRAINT source_check_runs_status_check CHECK (status IN ('running', 'done', 'failed', 'daily_limit')),
  findings    jsonb NOT NULL DEFAULT '[]'::jsonb
              CONSTRAINT source_check_runs_findings_shape CHECK (jsonb_typeof(findings) = 'array' AND jsonb_array_length(findings) <= 16 AND char_length(findings::text) <= 12000),
  sources     jsonb NOT NULL DEFAULT '[]'::jsonb
              CONSTRAINT source_check_runs_sources_shape CHECK (jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) <= 16 AND char_length(sources::text) <= 8000),
  searches    smallint NOT NULL DEFAULT 0 CONSTRAINT source_check_runs_searches_check CHECK (searches BETWEEN 0 AND 8),
  model       text CONSTRAINT source_check_runs_model_length CHECK (model IS NULL OR char_length(model) BETWEEN 1 AND 80),
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT source_check_runs_one_per_number UNIQUE (check_id, run_number),
  CONSTRAINT source_check_runs_limit_row CHECK ((run_number = 0) = (status = 'daily_limit')),
  CONSTRAINT source_check_runs_finished_set CHECK ((status = 'running') = (finished_at IS NULL)),
  CONSTRAINT source_check_runs_empty_unless_done CHECK (status = 'done' OR (findings = '[]'::jsonb AND sources = '[]'::jsonb))
);
COMMENT ON TABLE public.source_check_runs IS 'The source check of a Rentletter check (lib/sourceCheck): the employer and the previous landlord the tenant named, looked up in public sources before the founder office calls. One row a run. Holds nothing about the tenant and no text from a web page.';
COMMENT ON COLUMN public.source_check_runs.run_number IS '1 the run made with the request, 2 the one more the founder asked for, 0 the row that says the daily limit was reached.';
COMMENT ON COLUMN public.source_check_runs.findings IS 'What the server kept after its own checks (lib/sourceCheck/shape.js): each a sentence from a fixed list, a page a search returned and, for a phone finding, a public number.';
COMMENT ON COLUMN public.source_check_runs.sources IS 'The pages the findings came from, each one an address a search returned.';

CREATE INDEX IF NOT EXISTS source_check_runs_check_idx ON public.source_check_runs (check_id, run_number);
CREATE INDEX IF NOT EXISTS source_check_runs_started_idx ON public.source_check_runs (started_at) WHERE run_number > 0;

-- ── 2. The one way a run starts ──────────────────────────────────────────────────────────────
-- -> { status: started, run_id, run_number } | { status: already } (a run was made and no more
-- was asked for, or one is still running) | { status: no_more } (both runs are used) |
-- { status: daily_limit } | { status: closed } (the check is finished) | { status: not_found }
CREATE OR REPLACE FUNCTION public.start_source_check(p_check_id uuid, p_cap integer, p_again boolean, p_model text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  st text; made integer; running boolean; used integer; rid uuid;
BEGIN
  -- One at a time, for every check: the cap is counted and the row written under the same lock.
  PERFORM pg_advisory_xact_lock(hashtext('source_check_runs'));
  SELECT status INTO st FROM public.verification_checks WHERE id = p_check_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF st NOT IN ('requested', 'in_progress') THEN RETURN jsonb_build_object('status', 'closed'); END IF;
  SELECT count(*) INTO made FROM public.source_check_runs WHERE check_id = p_check_id AND run_number > 0;
  IF made >= 2 THEN RETURN jsonb_build_object('status', 'no_more'); END IF;
  IF made = 1 AND NOT coalesce(p_again, false) THEN RETURN jsonb_build_object('status', 'already'); END IF;
  SELECT EXISTS (SELECT 1 FROM public.source_check_runs WHERE check_id = p_check_id AND status = 'running' AND started_at > now() - interval '3 minutes') INTO running;
  IF running THEN RETURN jsonb_build_object('status', 'already'); END IF;
  SELECT count(*) INTO used FROM public.source_check_runs WHERE run_number > 0 AND started_at > now() - interval '24 hours';
  IF used >= greatest(coalesce(p_cap, 100), 0) THEN
    INSERT INTO public.source_check_runs (check_id, run_number, status, finished_at)
      VALUES (p_check_id, 0, 'daily_limit', now()) ON CONFLICT (check_id, run_number) DO NOTHING;
    RETURN jsonb_build_object('status', 'daily_limit');
  END IF;
  INSERT INTO public.source_check_runs (check_id, run_number, status, model)
    VALUES (p_check_id, made + 1, 'running', nullif(left(coalesce(p_model, ''), 80), '')) RETURNING id INTO rid;
  RETURN jsonb_build_object('status', 'started', 'run_id', rid, 'run_number', made + 1);
END $$;
REVOKE ALL ON FUNCTION public.start_source_check(uuid, integer, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_source_check(uuid, integer, boolean, text) TO service_role;

-- ── 3. A finished run never changes ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.source_check_runs_keep() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.status <> 'running' THEN
    RAISE EXCEPTION 'source_check_runs: a finished run never changes.';
  END IF;
  IF NEW.id <> OLD.id OR NEW.check_id <> OLD.check_id OR NEW.run_number <> OLD.run_number OR NEW.started_at <> OLD.started_at THEN
    RAISE EXCEPTION 'source_check_runs: a run keeps its check, its number and its start.';
  END IF;
  IF NEW.status NOT IN ('done', 'failed') THEN
    RAISE EXCEPTION 'source_check_runs: a running run changes only by finishing.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS source_check_runs_no_rewrite ON public.source_check_runs;
CREATE TRIGGER source_check_runs_no_rewrite BEFORE UPDATE ON public.source_check_runs
  FOR EACH ROW EXECUTE FUNCTION public.source_check_runs_keep();
REVOKE ALL ON FUNCTION public.source_check_runs_keep() FROM PUBLIC, anon, authenticated;

-- ── 4. Row level security: the service role alone ────────────────────────────────────────────
ALTER TABLE public.source_check_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.source_check_runs FROM anon, authenticated;
