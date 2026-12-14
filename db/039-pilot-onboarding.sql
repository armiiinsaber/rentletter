-- db/039-pilot-onboarding.sql
-- Pilot links, the sample listing, the first run tour and the screening tool answer
-- (lib/pilot, lib/onboarding, pages/pilot, pages/api/pilot, pages/api/onboarding).
-- Run once in the Supabase SQL editor, after db/036-verification.sql and
-- db/037-document-checks.sql.
--
-- What it creates, in order:
--   1. public.pilot_links      one row a link the founder office makes for a company: the code in
--                              the link (the company's slug and four random characters), the
--                              credits and the days a sign up is granted, how many accounts may
--                              take it, whether it is on, and when the founder last opened its
--                              sign ups.
--   2. public.pilot_signups    one row an account that took a link, with the grant it was given.
--                              One row an account a link, never updated. A trigger holds the
--                              link's limit and refuses a link that is switched off, whoever
--                              writes.
--   3. credit_ledger.pilot_link_id   nullable, the link a grant came from. Every row already
--                              there stays null. A row that names a link is a grant made by
--                              system with an expiry, and an account holds one grant a link
--                              (credit_ledger_one_grant_per_pilot_link). The ledger stays append
--                              only: no rule, trigger, index or policy of db/036 is changed.
--   4. redeem_pilot_link(code, profile)   one sign up, one grant, under a lock on the realtor's
--                              row and on the link's row: unknown, off, full, already or granted.
--   5. profiles.tour_seen_at, profiles.sample_state, profiles.screening_tool,
--      profiles.screening_tool_other, profiles.screening_answered_at.
--                              The first time the file runs, every account already there is
--                              marked as having seen the tour and as holding no sample
--                              (sample_state none), so only an account made afterwards is offered
--                              either. A later run marks nobody.
--   6. listings.is_sample and applications.is_sample, false for every row already there, and the
--      rules that keep a sample a sample:
--        the mark never changes on a row, and no browser role writes a row that carries it
--        an account holds one sample listing at most
--        a sample application sits only on a sample listing, and a real one never does
--        a sample application is never given a Rentletter check, so it never spends a credit and
--          never enters the founder's queue
--   7. Row level security on the two new tables, with no policy: only the service role, behind
--      the server's own routes, reads or writes them. Nothing is granted to anon or to
--      authenticated.
--
-- No table here has a column for an amount of money.
--
-- IDEMPOTENT: every table and index is IF NOT EXISTS, every column is ADD COLUMN IF NOT EXISTS,
-- every constraint is added only when none of its name is on the table, every function is
-- CREATE OR REPLACE, every trigger is dropped if it is there and created again with the same
-- definition, and the grants and revokes repeat without effect. The marking of the accounts
-- already there happens only in the run that adds profiles.sample_state. A second run changes no
-- column, constraint, index, policy, grant or row.
--
-- The application tolerates this file not having run: pilot links, the sample listing, the tour
-- and the screening question stay hidden and the server logs one line (lib/pilot/store.js,
-- lib/onboarding/store.js).

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.listings') IS NULL
     OR to_regclass('public.applications') IS NULL OR to_regclass('public.listing_applicants') IS NULL THEN
    RAISE EXCEPTION 'db/039: profiles, listings, applications and listing_applicants must exist first.';
  END IF;
  IF to_regclass('public.credit_ledger') IS NULL OR to_regclass('public.verification_checks') IS NULL THEN
    RAISE EXCEPTION 'db/039: credit_ledger and verification_checks must exist first. Run db/036-verification.sql, then this file again.';
  END IF;
END $$;

-- ── 1. Pilot links ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pilot_links (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The last part of the link: the company's slug, then four random characters.
  code            text NOT NULL CONSTRAINT pilot_links_code_key UNIQUE
                  CONSTRAINT pilot_links_code_check CHECK (code ~ '^[a-z0-9]+(-[a-z0-9]+)*-[a-z2-9]{4}$' AND char_length(code) <= 60),
  company         text NOT NULL CONSTRAINT pilot_links_company_check CHECK (char_length(btrim(company)) BETWEEN 1 AND 80),
  credits         integer NOT NULL DEFAULT 100 CONSTRAINT pilot_links_credits_check CHECK (credits BETWEEN 1 AND 10000),
  days            integer NOT NULL DEFAULT 90 CONSTRAINT pilot_links_days_check CHECK (days BETWEEN 1 AND 3650),
  max_signups     integer NOT NULL DEFAULT 5 CONSTRAINT pilot_links_max_signups_check CHECK (max_signups BETWEEN 1 AND 1000),
  active          boolean NOT NULL DEFAULT true,
  -- When the founder last opened this link's sign ups. A sign up after it reads as new.
  seen_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.pilot_links IS 'A pilot link the founder office makes for a company. Service role only.';

-- ── 2. Sign ups ──────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pilot_signups (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id     uuid NOT NULL REFERENCES public.pilot_links(id) ON DELETE RESTRICT,
  profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  grant_id    uuid REFERENCES public.credit_ledger(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pilot_signups_one_per_account UNIQUE (link_id, profile_id)
);
CREATE INDEX IF NOT EXISTS pilot_signups_profile_idx ON public.pilot_signups (profile_id);
COMMENT ON TABLE public.pilot_signups IS 'An account that took a pilot link, with the grant it was given. Service role only.';

-- The link's limit and its switch, held for every writer. The link's row is locked first, so
-- two sign ups at once are counted one after the other.
CREATE OR REPLACE FUNCTION public.pilot_signup_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.pilot_links%ROWTYPE; taken integer;
BEGIN
  SELECT * INTO l FROM public.pilot_links WHERE id = NEW.link_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'pilot_signups: the link is not there.'; END IF;
  IF NOT l.active THEN RAISE EXCEPTION 'pilot_signups: the link is switched off.'; END IF;
  SELECT count(*) INTO taken FROM public.pilot_signups WHERE link_id = NEW.link_id;
  IF taken >= l.max_signups THEN RAISE EXCEPTION 'pilot_signups: the link is full.'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pilot_signup_check ON public.pilot_signups;
CREATE TRIGGER pilot_signup_check BEFORE INSERT ON public.pilot_signups FOR EACH ROW EXECUTE FUNCTION public.pilot_signup_check();

CREATE OR REPLACE FUNCTION public.pilot_signup_keep() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'pilot_signups: a sign up is never updated.';
END $$;
DROP TRIGGER IF EXISTS pilot_signup_keep ON public.pilot_signups;
CREATE TRIGGER pilot_signup_keep BEFORE UPDATE ON public.pilot_signups FOR EACH ROW EXECUTE FUNCTION public.pilot_signup_keep();

-- ── 3. The ledger says which link a grant came from ──────────────────────────────────────────
ALTER TABLE public.credit_ledger ADD COLUMN IF NOT EXISTS pilot_link_id uuid REFERENCES public.pilot_links(id) ON DELETE RESTRICT;
COMMENT ON COLUMN public.credit_ledger.pilot_link_id IS 'The pilot link a grant came from. Null on every other row.';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'credit_ledger_pilot_shape' AND conrelid = 'public.credit_ledger'::regclass) THEN
    ALTER TABLE public.credit_ledger ADD CONSTRAINT credit_ledger_pilot_shape
      CHECK (pilot_link_id IS NULL OR (reason = 'grant' AND actor = 'system' AND expires_at IS NOT NULL));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_grant_per_pilot_link ON public.credit_ledger (profile_id, pilot_link_id) WHERE pilot_link_id IS NOT NULL;

-- ── 4. One sign up, one grant ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.redeem_pilot_link(p_code text, p_profile_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.pilot_links%ROWTYPE; had public.pilot_signups%ROWTYPE; taken integer; g uuid; ends timestamptz;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  SELECT * INTO l FROM public.pilot_links WHERE code = lower(btrim(coalesce(p_code, ''))) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'unknown'); END IF;
  SELECT * INTO had FROM public.pilot_signups WHERE link_id = l.id AND profile_id = p_profile_id;
  IF FOUND THEN RETURN jsonb_build_object('status', 'already', 'link_id', l.id, 'company', l.company, 'grant_id', had.grant_id); END IF;
  IF NOT l.active THEN RETURN jsonb_build_object('status', 'off', 'link_id', l.id); END IF;
  SELECT count(*) INTO taken FROM public.pilot_signups WHERE link_id = l.id;
  IF taken >= l.max_signups THEN RETURN jsonb_build_object('status', 'full', 'link_id', l.id); END IF;
  ends := now() + make_interval(days => l.days);
  INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, expires_at, note, pilot_link_id)
  VALUES (p_profile_id, l.credits, 'grant', 'system', ends, left('Pilot link ' || l.code, 200), l.id)
  RETURNING id INTO g;
  INSERT INTO public.pilot_signups (link_id, profile_id, grant_id) VALUES (l.id, p_profile_id, g);
  RETURN jsonb_build_object('status', 'granted', 'link_id', l.id, 'company', l.company, 'credits', l.credits, 'days', l.days, 'expires_at', ends, 'grant_id', g);
END $$;
REVOKE ALL ON FUNCTION public.redeem_pilot_link(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_pilot_link(text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pilot_signup_check() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pilot_signup_keep() FROM PUBLIC, anon, authenticated;

-- ── 5. The account: tour seen, sample state, screening tool ──────────────────────────────────
DO $$
DECLARE first_run boolean;
BEGIN
  first_run := NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'sample_state');
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS tour_seen_at timestamptz;
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS sample_state text;
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS screening_tool text;
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS screening_tool_other text;
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS screening_answered_at timestamptz;
  COMMENT ON COLUMN public.profiles.tour_seen_at IS 'When the realtor finished or skipped the first run tour. Null: not yet offered.';
  COMMENT ON COLUMN public.profiles.sample_state IS 'The sample listing: null not yet offered, seeded, removed, or none for an account from before db/039.';
  COMMENT ON COLUMN public.profiles.screening_tool IS 'What the realtor said they screen tenants with today, one of a fixed list. Null: not answered.';
  COMMENT ON COLUMN public.profiles.screening_tool_other IS 'Their own words when the answer is something else, 120 characters at most.';
  COMMENT ON COLUMN public.profiles.screening_answered_at IS 'When the screening tool answer was given.';
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_sample_state_check' AND conrelid = 'public.profiles'::regclass) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_sample_state_check CHECK (sample_state IS NULL OR sample_state IN ('seeded', 'removed', 'none'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_screening_tool_check' AND conrelid = 'public.profiles'::regclass) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_screening_tool_check
      CHECK (screening_tool IS NULL OR screening_tool IN ('singlekey', 'frontlobby', 'certn', 'naborly', 'proptx_verify', 'bureau_direct', 'paper_email', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_screening_tool_other_check' AND conrelid = 'public.profiles'::regclass) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_screening_tool_other_check
      CHECK (screening_tool_other IS NULL OR (screening_tool = 'other' AND char_length(screening_tool_other) <= 120));
  END IF;
  -- The accounts from before this file: no tour is offered and no sample is made for them.
  IF first_run THEN
    UPDATE public.profiles SET sample_state = 'none', tour_seen_at = now();
  END IF;
END $$;

-- ── 6. The sample mark ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.listings.is_sample IS 'True on the sample listing a new account starts with. Never changes on a row.';
COMMENT ON COLUMN public.applications.is_sample IS 'True on a sample applicant of a sample listing: synthetic, never a person. Never changes on a row.';
CREATE UNIQUE INDEX IF NOT EXISTS listings_one_sample_per_profile ON public.listings (profile_id) WHERE is_sample;

-- The mark is written once, by the server, and never changes.
CREATE OR REPLACE FUNCTION public.sample_mark_keep() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_sample AND current_user IN ('anon', 'authenticated') THEN
      RAISE EXCEPTION '%: a sample row is written by the server only.', TG_TABLE_NAME;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.is_sample IS DISTINCT FROM OLD.is_sample THEN
    RAISE EXCEPTION '%: is_sample never changes on a row.', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS listings_sample_mark_keep ON public.listings;
CREATE TRIGGER listings_sample_mark_keep BEFORE INSERT OR UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.sample_mark_keep();
DROP TRIGGER IF EXISTS applications_sample_mark_keep ON public.applications;
CREATE TRIGGER applications_sample_mark_keep BEFORE INSERT OR UPDATE ON public.applications FOR EACH ROW EXECUTE FUNCTION public.sample_mark_keep();

-- A sample application sits only on a sample listing, and a real one never does.
CREATE OR REPLACE FUNCTION public.sample_link_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE of_listing boolean; of_application boolean;
BEGIN
  SELECT is_sample INTO of_listing FROM public.listings WHERE id = NEW.listing_id;
  SELECT is_sample INTO of_application FROM public.applications WHERE id = NEW.application_id;
  IF coalesce(of_listing, false) <> coalesce(of_application, false) THEN
    RAISE EXCEPTION 'listing_applicants: a sample application sits only on a sample listing, and a real one never does.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS listing_applicants_sample_link_check ON public.listing_applicants;
CREATE TRIGGER listing_applicants_sample_link_check BEFORE INSERT OR UPDATE OF listing_id, application_id ON public.listing_applicants FOR EACH ROW EXECUTE FUNCTION public.sample_link_check();

-- A sample application is never given a Rentletter check: no credit, no queue.
CREATE OR REPLACE FUNCTION public.sample_never_checked() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.applications a WHERE a.id = NEW.application_id AND a.is_sample) THEN
    RAISE EXCEPTION 'verification_checks: a sample application is never checked.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS verification_checks_sample_never_checked ON public.verification_checks;
CREATE TRIGGER verification_checks_sample_never_checked BEFORE INSERT ON public.verification_checks FOR EACH ROW EXECUTE FUNCTION public.sample_never_checked();

REVOKE ALL ON FUNCTION public.sample_mark_keep() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sample_link_check() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sample_never_checked() FROM PUBLIC, anon, authenticated;

-- ── 7. Row level security ────────────────────────────────────────────────────────────────────
ALTER TABLE public.pilot_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pilot_signups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pilot_links FROM anon, authenticated;
REVOKE ALL ON public.pilot_signups FROM anon, authenticated;
