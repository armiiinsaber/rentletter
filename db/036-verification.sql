-- db/036-verification.sql
-- Rentletter checks: a tenant's consent, a realtor's credits, the check a realtor asks for, and
-- what the founder office hears on the phone (lib/verification, pages/api/verification).
-- Run once in the Supabase SQL editor, after db/events.sql, db/tenant-profiles.sql and
-- db/031-tenant-accounts.sql. Where one of those has not run the file says so, leaves that part
-- out and does not fail; run it again afterwards.
--
-- What it creates, in order:
--   1. public.verification_consents   one row each time a tenant ticks the consent line of an
--                                     application: the wording's version and the moment. The only
--                                     change a row ever takes is withdrawn_at, once.
--   2. public.credit_ledger           a realtor's credits, append only. A row is a grant (+n, with
--                                     an optional expiry), a check requested (-1) or a refund (+1).
--                                     No row is ever updated, and a row goes only with its realtor.
--   3. public.verification_checks     one row a request. requested, in_progress, then done,
--                                     could_not_complete or withdrawn, and a finished check never
--                                     changes again.
--   4. public.verification_answers    what the employer and the previous landlord said, one row a
--                                     question. The questions are a fixed list and none is about
--                                     money earned.
--   5. public.verification_attempts   the calls: when, to whom, how it ended, a short note.
--   6. The functions and triggers that hold the rules in the database, whoever writes:
--        credit_balance(profile)                 the sum of the rows whose grant has not expired
--        request_verification_check(...)         one request, one check, one credit, under a lock
--                                                on the realtor's own row
--        a check with no credit row cannot be committed, and a credit row is spent on one check
--        a check that could not complete, or whose tenant withdrew, is refunded by a trigger
--        a consent that is withdrawn stops every check of its that has not finished
--   7. Row level security on all five tables. A realtor reads their own ledger rows and their own
--      checks. A tenant with an account reads their own consents and may set withdrawn_at on them.
--      Answers and attempts have no policy: only the service role, behind the founder office's
--      own session check, reads or writes them. Nothing is granted to anon.
--   8. The timeline's check on events.type gains the three things a realtor is told
--      (verification_done, verification_incomplete, verification_withdrawn), read from the
--      constraint and written back with the missing ones at the end, as db/report-snapshots.sql
--      does.
--
-- No table here has a column for an amount of money, and none for a recording: a credit is a
-- whole number, an answer is one of the listed questions, and an attempt is a time, an outcome
-- and a note.
--
-- IDEMPOTENT: every table and index is IF NOT EXISTS, every function is CREATE OR REPLACE, every
-- trigger is dropped if it is there and created again with the same definition, every policy is
-- created only when it is missing, the grants and revokes repeat without effect, and the events
-- block returns when the three types are already accepted. A second run changes no column,
-- constraint, index, policy, grant or row.
--
-- The application tolerates this file not having run: the consent line, the credits, the request
-- button, the founder's Checks tab and the report's Confirmed by Rentletter lines stay hidden and
-- the server logs one line (lib/verification/store.js).

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.listings') IS NULL
     OR to_regclass('public.applications') IS NULL OR to_regclass('public.listing_applicants') IS NULL THEN
    RAISE EXCEPTION 'db/036: profiles, listings, applications and listing_applicants must exist first.';
  END IF;
END $$;

-- ── 1. Consent ───────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.verification_consents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  consent_version text NOT NULL CONSTRAINT verification_consents_version_check CHECK (consent_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.[0-9]+$'),
  consented_at    timestamptz NOT NULL DEFAULT now(),
  withdrawn_at    timestamptz,
  CONSTRAINT verification_consents_withdrawn_after CHECK (withdrawn_at IS NULL OR withdrawn_at >= consented_at)
);
COMMENT ON TABLE public.verification_consents IS 'A tenant''s consent for Rentletter to contact the employer and the previous landlord named in one application (lib/verification/consent.js). Optional; applying never depends on it. Only withdrawn_at ever changes, once.';
-- One consent in force an application.
CREATE UNIQUE INDEX IF NOT EXISTS verification_consents_one_active ON public.verification_consents (application_id) WHERE withdrawn_at IS NULL;
CREATE INDEX IF NOT EXISTS verification_consents_application_idx ON public.verification_consents (application_id, consented_at DESC);

-- ── 3 before 2: the ledger names the check it paid for ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.verification_checks (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id            uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  application_id        uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  listing_id            uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  link_id               uuid REFERENCES public.listing_applicants(id) ON DELETE SET NULL,
  consent_id            uuid NOT NULL REFERENCES public.verification_consents(id) ON DELETE CASCADE,
  status                text NOT NULL DEFAULT 'requested' CONSTRAINT verification_checks_status_check CHECK (status IN ('requested', 'in_progress', 'done', 'could_not_complete', 'withdrawn')),
  reason                text CONSTRAINT verification_checks_reason_length CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 200),
  employer_phone        text CONSTRAINT verification_checks_employer_phone_length CHECK (employer_phone IS NULL OR char_length(employer_phone) <= 40),
  employer_phone_source text CONSTRAINT verification_checks_employer_source_check CHECK (employer_phone_source IS NULL OR employer_phone_source IN ('applicant', 'independent')),
  landlord_phone        text CONSTRAINT verification_checks_landlord_phone_length CHECK (landlord_phone IS NULL OR char_length(landlord_phone) <= 40),
  landlord_phone_source text CONSTRAINT verification_checks_landlord_source_check CHECK (landlord_phone_source IS NULL OR landlord_phone_source IN ('applicant', 'independent')),
  requested_at          timestamptz NOT NULL DEFAULT now(),
  started_at            timestamptz,
  finished_at           timestamptz,
  -- A check that could not complete says why, in one line the realtor reads.
  CONSTRAINT verification_checks_incomplete_reason CHECK (status <> 'could_not_complete' OR reason IS NOT NULL),
  -- A number is kept with where it came from.
  CONSTRAINT verification_checks_employer_source_set CHECK ((employer_phone IS NULL) = (employer_phone_source IS NULL)),
  CONSTRAINT verification_checks_landlord_source_set CHECK ((landlord_phone IS NULL) = (landlord_phone_source IS NULL)),
  CONSTRAINT verification_checks_finished_set CHECK ((status IN ('done', 'could_not_complete', 'withdrawn')) = (finished_at IS NOT NULL))
);
COMMENT ON TABLE public.verification_checks IS 'A Rentletter check a realtor asked for on one applicant (lib/verification/checks.js). One credit each (credit_ledger). The founder office works it; a finished check never changes.';
COMMENT ON COLUMN public.verification_checks.employer_phone_source IS 'applicant: the number the applicant gave. independent: found by Rentletter, for example the company''s public number. Shown to the realtor.';
-- One open check an applicant a realtor: the second tap, or the second tab, finds the first.
CREATE UNIQUE INDEX IF NOT EXISTS verification_checks_one_open ON public.verification_checks (application_id, profile_id) WHERE status IN ('requested', 'in_progress');
CREATE INDEX IF NOT EXISTS verification_checks_profile_idx ON public.verification_checks (profile_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS verification_checks_open_idx ON public.verification_checks (requested_at) WHERE status IN ('requested', 'in_progress');
CREATE INDEX IF NOT EXISTS verification_checks_consent_idx ON public.verification_checks (consent_id);

-- ── 2. The credit ledger ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.credit_ledger (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delta       integer NOT NULL,
  reason      text NOT NULL CONSTRAINT credit_ledger_reason_check CHECK (reason IN ('grant', 'check_requested', 'refund')),
  -- Who made the row: founder, realtor, tenant (a withdrawal) or system.
  actor       text NOT NULL CONSTRAINT credit_ledger_actor_check CHECK (actor IN ('founder', 'realtor', 'tenant', 'system')),
  -- The grant a spent or refunded credit belongs to. Null on the grant itself.
  grant_id    uuid REFERENCES public.credit_ledger(id) ON DELETE CASCADE,
  check_id    uuid REFERENCES public.verification_checks(id) ON DELETE SET NULL,
  expires_at  timestamptz,
  note        text CONSTRAINT credit_ledger_note_length CHECK (note IS NULL OR char_length(note) <= 200),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT credit_ledger_grant_shape CHECK (reason <> 'grant' OR (delta BETWEEN 1 AND 10000 AND grant_id IS NULL AND check_id IS NULL)),
  CONSTRAINT credit_ledger_spend_shape CHECK (reason <> 'check_requested' OR (delta = -1 AND grant_id IS NOT NULL AND expires_at IS NULL)),
  CONSTRAINT credit_ledger_refund_shape CHECK (reason <> 'refund' OR (delta = 1 AND grant_id IS NOT NULL AND expires_at IS NULL)),
  CONSTRAINT credit_ledger_expiry_after CHECK (expires_at IS NULL OR expires_at > created_at)
);
COMMENT ON TABLE public.credit_ledger IS 'A realtor''s credits for Rentletter checks, append only (lib/verification/credits.js). The balance is the sum of the rows whose grant has not expired (public.credit_balance). Never updated; a row goes only with its realtor.';
COMMENT ON COLUMN public.credit_ledger.check_id IS 'The check a spent or refunded credit is for. Kept by an index to one spend and one refund a check. Null once that check''s applicant is deleted.';
-- One credit a check, and one refund a check.
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_spend_per_check ON public.credit_ledger (check_id) WHERE reason = 'check_requested';
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_refund_per_check ON public.credit_ledger (check_id) WHERE reason = 'refund';
CREATE INDEX IF NOT EXISTS credit_ledger_profile_idx ON public.credit_ledger (profile_id, created_at);
CREATE INDEX IF NOT EXISTS credit_ledger_grant_idx ON public.credit_ledger (grant_id);

-- ── 4. Answers ───────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.verification_answers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  check_id    uuid NOT NULL REFERENCES public.verification_checks(id) ON DELETE CASCADE,
  party       text NOT NULL CONSTRAINT verification_answers_party_check CHECK (party IN ('employer', 'landlord')),
  question    text NOT NULL,
  answer      text NOT NULL CONSTRAINT verification_answers_answer_length CHECK (char_length(answer) BETWEEN 1 AND 300),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  -- The questions, and whose they are. None asks what a person earns.
  CONSTRAINT verification_answers_question_check CHECK (
    (party = 'employer' AND question IN ('works_there_now', 'start_date', 'role_title', 'hours'))
    OR (party = 'landlord' AND question IN ('rented_from', 'rented_to', 'paid_on_time', 'proper_notice', 'rent_again', 'open_dispute'))
  ),
  -- An employer's answer never carries an amount of money.
  CONSTRAINT verification_answers_no_amount CHECK (party <> 'employer' OR answer !~ '(\$|\mCAD\M|\mdollars?\M|[0-9]\s*(k|K)\M|[0-9]{2},[0-9]{3})'),
  CONSTRAINT verification_answers_one_per_question UNIQUE (check_id, question)
);
COMMENT ON TABLE public.verification_answers IS 'What the employer and the previous landlord told Rentletter on one check, one row a question (lib/verification/questions.js). Written only by the founder office''s routes. No question is about earnings.';

-- ── 5. Attempts ──────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.verification_attempts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  check_id     uuid NOT NULL REFERENCES public.verification_checks(id) ON DELETE CASCADE,
  party        text NOT NULL CONSTRAINT verification_attempts_party_check CHECK (party IN ('employer', 'landlord')),
  outcome      text NOT NULL CONSTRAINT verification_attempts_outcome_check CHECK (outcome IN ('reached', 'voicemail', 'no_answer', 'wrong_number', 'declined')),
  note         text CONSTRAINT verification_attempts_note_length CHECK (note IS NULL OR char_length(note) <= 300),
  attempted_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.verification_attempts IS 'Each call the founder office made for a check: when, to the employer or the previous landlord, how it ended, and a short note. Nothing of the call itself is kept.';
CREATE INDEX IF NOT EXISTS verification_attempts_check_idx ON public.verification_attempts (check_id, attempted_at);

-- ── 6. The rules, held by the database ───────────────────────────────────────────────────────

-- The balance: every row counts while the grant it belongs to has not expired.
CREATE OR REPLACE FUNCTION public.credit_balance(p_profile_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(l.delta), 0)::integer
  FROM public.credit_ledger l
  JOIN public.credit_ledger g ON g.id = coalesce(l.grant_id, l.id)
  WHERE l.profile_id = p_profile_id AND (g.expires_at IS NULL OR g.expires_at > now())
$$;

-- The ledger is append only. An update is refused. A delete is refused while the realtor is
-- there: the rows go only when the realtor's own account is deleted.
CREATE OR REPLACE FUNCTION public.credit_ledger_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = OLD.profile_id) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'credit_ledger is append only: a row is never deleted.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- The one change a row takes: its check's applicant was deleted, and the row lets go of it.
    IF NEW.check_id IS NULL AND OLD.check_id IS NOT NULL
       AND (to_jsonb(NEW) - 'check_id') = (to_jsonb(OLD) - 'check_id')
       AND NOT EXISTS (SELECT 1 FROM public.verification_checks WHERE id = OLD.check_id) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'credit_ledger is append only: a row is never updated.';
  END IF;
  RAISE EXCEPTION 'credit_ledger is append only.';
END $$;
DROP TRIGGER IF EXISTS credit_ledger_no_update ON public.credit_ledger;
CREATE TRIGGER credit_ledger_no_update BEFORE UPDATE ON public.credit_ledger
  FOR EACH ROW EXECUTE FUNCTION public.credit_ledger_append_only();
DROP TRIGGER IF EXISTS credit_ledger_no_delete ON public.credit_ledger;
CREATE TRIGGER credit_ledger_no_delete BEFORE DELETE ON public.credit_ledger
  FOR EACH ROW EXECUTE FUNCTION public.credit_ledger_append_only();
DROP TRIGGER IF EXISTS credit_ledger_no_truncate ON public.credit_ledger;
CREATE TRIGGER credit_ledger_no_truncate BEFORE TRUNCATE ON public.credit_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION public.credit_ledger_append_only();

-- What a new ledger row must be true of. Every spend of a realtor waits on the realtor's own
-- row, so two requests at once are one after the other, and the second sees what the first took.
CREATE OR REPLACE FUNCTION public.credit_ledger_check_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g public.credit_ledger%ROWTYPE; c public.verification_checks%ROWTYPE; spent public.credit_ledger%ROWTYPE; remaining integer;
BEGIN
  IF NEW.reason = 'grant' THEN RETURN NEW; END IF;
  PERFORM 1 FROM public.profiles WHERE id = NEW.profile_id FOR UPDATE;
  IF NEW.check_id IS NULL THEN RAISE EXCEPTION 'credit_ledger: a spent or refunded credit names its check.'; END IF;
  SELECT * INTO c FROM public.verification_checks WHERE id = NEW.check_id;
  IF NOT FOUND OR c.profile_id <> NEW.profile_id THEN RAISE EXCEPTION 'credit_ledger: the check is not this realtor''s.'; END IF;
  SELECT * INTO g FROM public.credit_ledger WHERE id = NEW.grant_id;
  IF NOT FOUND OR g.reason <> 'grant' OR g.profile_id <> NEW.profile_id THEN RAISE EXCEPTION 'credit_ledger: the grant is not this realtor''s.'; END IF;
  IF NEW.reason = 'check_requested' THEN
    IF g.expires_at IS NOT NULL AND g.expires_at <= now() THEN RAISE EXCEPTION 'credit_ledger: that grant has expired.'; END IF;
    SELECT g.delta + coalesce(sum(delta), 0) INTO remaining FROM public.credit_ledger WHERE grant_id = g.id;
    IF remaining < 1 THEN RAISE EXCEPTION 'credit_ledger: no credit left on that grant.'; END IF;
    RETURN NEW;
  END IF;
  -- A refund: only of a check that could not complete or whose tenant withdrew, and to the grant
  -- its credit came from.
  IF c.status NOT IN ('could_not_complete', 'withdrawn') THEN RAISE EXCEPTION 'credit_ledger: only a check that could not complete, or was withdrawn, is refunded.'; END IF;
  SELECT * INTO spent FROM public.credit_ledger WHERE check_id = NEW.check_id AND reason = 'check_requested';
  IF NOT FOUND OR spent.grant_id <> NEW.grant_id THEN RAISE EXCEPTION 'credit_ledger: a refund goes back to the grant the credit came from.'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS credit_ledger_check_insert ON public.credit_ledger;
CREATE TRIGGER credit_ledger_check_insert BEFORE INSERT ON public.credit_ledger
  FOR EACH ROW EXECUTE FUNCTION public.credit_ledger_check_insert();

-- A check is committed only with the one credit that paid for it.
CREATE OR REPLACE FUNCTION public.verification_check_needs_credit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.verification_checks WHERE id = NEW.id) THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.credit_ledger WHERE check_id = NEW.id AND reason = 'check_requested') THEN
    RAISE EXCEPTION 'verification_checks: a check needs the credit that paid for it.';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS verification_check_needs_credit ON public.verification_checks;
CREATE CONSTRAINT TRIGGER verification_check_needs_credit AFTER INSERT ON public.verification_checks
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verification_check_needs_credit();

-- A check starts as requested, on a consent that is in force for its own application.
CREATE OR REPLACE FUNCTION public.verification_check_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status <> 'requested' THEN RAISE EXCEPTION 'verification_checks: a check starts as requested.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.verification_consents WHERE id = NEW.consent_id AND application_id = NEW.application_id AND withdrawn_at IS NULL) THEN
    RAISE EXCEPTION 'verification_checks: the tenant has not consented.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS verification_check_insert ON public.verification_checks;
CREATE TRIGGER verification_check_insert BEFORE INSERT ON public.verification_checks
  FOR EACH ROW EXECUTE FUNCTION public.verification_check_insert();

-- The steps a check may take, and nothing else about it changes: who asked, for whom, on which
-- consent and when stay as written. A finished check stays on record as it is.
CREATE OR REPLACE FUNCTION public.verification_check_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.profile_id <> OLD.profile_id OR NEW.application_id <> OLD.application_id OR NEW.consent_id <> OLD.consent_id OR NEW.requested_at <> OLD.requested_at THEN
    RAISE EXCEPTION 'verification_checks: who asked, for whom and when never change.';
  END IF;
  IF OLD.status IN ('done', 'could_not_complete', 'withdrawn') THEN
    -- Only the links to a listing or an applicant that was deleted may fall away.
    IF (to_jsonb(NEW) - 'listing_id' - 'link_id') = (to_jsonb(OLD) - 'listing_id' - 'link_id') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'verification_checks: a finished check never changes.';
  END IF;
  IF NEW.status = 'requested' AND OLD.status = 'in_progress' THEN RAISE EXCEPTION 'verification_checks: a check never goes back to requested.'; END IF;
  IF NEW.status = 'in_progress' AND NEW.started_at IS NULL THEN NEW.started_at := now(); END IF;
  IF NEW.status IN ('done', 'could_not_complete', 'withdrawn') AND NEW.finished_at IS NULL THEN NEW.finished_at := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS verification_check_update ON public.verification_checks;
CREATE TRIGGER verification_check_update BEFORE UPDATE ON public.verification_checks
  FOR EACH ROW EXECUTE FUNCTION public.verification_check_update();

-- The refund, made here and nowhere else: when a check could not complete, or its tenant
-- withdrew, the credit goes back to the grant it came from.
CREATE OR REPLACE FUNCTION public.verification_check_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE spent public.credit_ledger%ROWTYPE;
BEGIN
  IF NEW.status = OLD.status OR NEW.status NOT IN ('could_not_complete', 'withdrawn') THEN RETURN NULL; END IF;
  SELECT * INTO spent FROM public.credit_ledger WHERE check_id = NEW.id AND reason = 'check_requested';
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, grant_id, check_id, note)
  VALUES (NEW.profile_id, 1, 'refund', CASE WHEN NEW.status = 'withdrawn' THEN 'tenant' ELSE 'founder' END, spent.grant_id, NEW.id,
          CASE WHEN NEW.status = 'withdrawn' THEN 'The tenant withdrew consent.' ELSE 'The check could not complete.' END)
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS verification_check_refund ON public.verification_checks;
CREATE TRIGGER verification_check_refund AFTER UPDATE ON public.verification_checks
  FOR EACH ROW EXECUTE FUNCTION public.verification_check_refund();

-- Answers and attempts belong to a check that is still being worked: once it is finished they
-- stay exactly as they were when it finished.
CREATE OR REPLACE FUNCTION public.verification_record_open_only() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE st text; cid uuid;
BEGIN
  cid := CASE WHEN TG_OP = 'DELETE' THEN OLD.check_id ELSE NEW.check_id END;
  SELECT status INTO st FROM public.verification_checks WHERE id = cid;
  IF NOT FOUND THEN RETURN coalesce(NEW, OLD); END IF; -- the check itself is going, with its rows
  IF st IN ('done', 'could_not_complete', 'withdrawn') THEN RAISE EXCEPTION 'A finished check keeps its answers and attempts as they are.'; END IF;
  RETURN coalesce(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS verification_answers_open_only ON public.verification_answers;
CREATE TRIGGER verification_answers_open_only BEFORE INSERT OR UPDATE OR DELETE ON public.verification_answers
  FOR EACH ROW EXECUTE FUNCTION public.verification_record_open_only();
DROP TRIGGER IF EXISTS verification_attempts_open_only ON public.verification_attempts;
CREATE TRIGGER verification_attempts_open_only BEFORE INSERT OR UPDATE OR DELETE ON public.verification_attempts
  FOR EACH ROW EXECUTE FUNCTION public.verification_record_open_only();

-- A consent keeps its words, its application and its moment. The one change: withdrawn, once.
CREATE OR REPLACE FUNCTION public.verification_consent_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.application_id <> OLD.application_id OR NEW.consent_version <> OLD.consent_version OR NEW.consented_at <> OLD.consented_at THEN
    RAISE EXCEPTION 'verification_consents: a consent is never rewritten.';
  END IF;
  IF OLD.withdrawn_at IS NOT NULL AND NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at THEN
    RAISE EXCEPTION 'verification_consents: a withdrawn consent stays withdrawn.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS verification_consent_update ON public.verification_consents;
CREATE TRIGGER verification_consent_update BEFORE UPDATE ON public.verification_consents
  FOR EACH ROW EXECUTE FUNCTION public.verification_consent_update();

-- Withdrawing stops every check of that consent that has not finished. The refund follows from
-- the check's own trigger. A finished check stays on record.
CREATE OR REPLACE FUNCTION public.verification_consent_withdrawn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.withdrawn_at IS NULL AND NEW.withdrawn_at IS NOT NULL THEN
    UPDATE public.verification_checks SET status = 'withdrawn', finished_at = NEW.withdrawn_at
      WHERE consent_id = NEW.id AND status IN ('requested', 'in_progress');
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS verification_consent_withdrawn ON public.verification_consents;
CREATE TRIGGER verification_consent_withdrawn AFTER UPDATE ON public.verification_consents
  FOR EACH ROW EXECUTE FUNCTION public.verification_consent_withdrawn();

-- One request: the check and its credit, or neither. Returns { status, check_id }:
--   requested    a new check, one credit spent
--   already      this applicant already has an open check of this realtor's (check_id is that one)
--   no_consent   the tenant has not consented, or withdrew
--   no_credit    no credit that has not expired
--   not_found    the applicant is not on a listing of this realtor's
CREATE OR REPLACE FUNCTION public.request_verification_check(p_profile_id uuid, p_link_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j record; consent uuid; open_check uuid; g uuid; new_check uuid;
BEGIN
  -- Every request of one realtor waits here, so two taps, or two tabs, are one after the other.
  PERFORM 1 FROM public.profiles WHERE id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  SELECT la.id AS link_id, la.application_id, la.listing_id INTO j
    FROM public.listing_applicants la JOIN public.listings l ON l.id = la.listing_id
    WHERE la.id = p_link_id AND l.profile_id = p_profile_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  SELECT id INTO open_check FROM public.verification_checks
    WHERE application_id = j.application_id AND profile_id = p_profile_id AND status IN ('requested', 'in_progress');
  IF FOUND THEN RETURN jsonb_build_object('status', 'already', 'check_id', open_check); END IF;
  SELECT id INTO consent FROM public.verification_consents WHERE application_id = j.application_id AND withdrawn_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'no_consent'); END IF;
  -- The grant to draw from: one with a credit left that has not expired, the soonest to expire first.
  SELECT gr.id INTO g FROM public.credit_ledger gr
    WHERE gr.profile_id = p_profile_id AND gr.reason = 'grant' AND (gr.expires_at IS NULL OR gr.expires_at > now())
      AND gr.delta + coalesce((SELECT sum(s.delta) FROM public.credit_ledger s WHERE s.grant_id = gr.id), 0) >= 1
    ORDER BY gr.expires_at ASC NULLS LAST, gr.created_at ASC, gr.id ASC LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'no_credit'); END IF;
  BEGIN
    INSERT INTO public.verification_checks (profile_id, application_id, listing_id, link_id, consent_id)
      VALUES (p_profile_id, j.application_id, j.listing_id, j.link_id, consent) RETURNING id INTO new_check;
  EXCEPTION WHEN unique_violation THEN
    SELECT id INTO open_check FROM public.verification_checks
      WHERE application_id = j.application_id AND profile_id = p_profile_id AND status IN ('requested', 'in_progress');
    RETURN jsonb_build_object('status', 'already', 'check_id', open_check);
  END;
  INSERT INTO public.credit_ledger (profile_id, delta, reason, actor, grant_id, check_id)
    VALUES (p_profile_id, -1, 'check_requested', 'realtor', g, new_check);
  RETURN jsonb_build_object('status', 'requested', 'check_id', new_check);
END $$;

REVOKE ALL ON FUNCTION public.request_verification_check(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_verification_check(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.credit_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_balance(uuid) TO service_role;

-- ── 7. Row level security ────────────────────────────────────────────────────────────────────
ALTER TABLE public.verification_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.verification_consents FROM anon, authenticated;
REVOKE ALL ON public.credit_ledger FROM anon, authenticated;
REVOKE ALL ON public.verification_checks FROM anon, authenticated;
REVOKE ALL ON public.verification_answers FROM anon, authenticated;
REVOKE ALL ON public.verification_attempts FROM anon, authenticated;

-- A realtor reads their own ledger and their own checks, and writes neither.
GRANT SELECT ON public.credit_ledger TO authenticated;
GRANT SELECT ON public.verification_checks TO authenticated;
-- A tenant reads their own consents and may withdraw one: withdrawn_at is the only column granted.
GRANT SELECT ON public.verification_consents TO authenticated;
GRANT UPDATE (withdrawn_at) ON public.verification_consents TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'credit_ledger' AND policyname = 'credit_ledger_select_own') THEN
    CREATE POLICY credit_ledger_select_own ON public.credit_ledger FOR SELECT TO authenticated USING (profile_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'verification_checks' AND policyname = 'verification_checks_select_own') THEN
    CREATE POLICY verification_checks_select_own ON public.verification_checks FOR SELECT TO authenticated USING (profile_id = auth.uid());
  END IF;
  -- The tenant's policies need the tenant's account (db/tenant-profiles.sql, db/031).
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_profiles' AND column_name = 'auth_user_id')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'applications' AND column_name = 'tenant_profile_id') THEN
    RAISE NOTICE 'db/036: tenant accounts are not there yet (db/tenant-profiles.sql, db/031-tenant-accounts.sql). The consent table has no tenant policy until this file runs again after them; the server routes work without it.';
    RETURN;
  END IF;
  -- Whether a consent's application belongs to the signed in tenant. The tenant may read neither
  -- applications nor tenant_profiles directly, so the question is answered by a function that
  -- may, and that answers nothing else.
  EXECUTE 'CREATE OR REPLACE FUNCTION public.verification_consent_is_mine(p_application_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $f$ SELECT EXISTS (SELECT 1 FROM public.applications a JOIN public.tenant_profiles tp ON tp.id = a.tenant_profile_id WHERE a.id = p_application_id AND tp.auth_user_id IS NOT NULL AND tp.auth_user_id = auth.uid()) $f$';
  EXECUTE 'REVOKE ALL ON FUNCTION public.verification_consent_is_mine(uuid) FROM PUBLIC, anon';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.verification_consent_is_mine(uuid) TO authenticated, service_role';
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'verification_consents' AND policyname = 'verification_consents_select_own') THEN
    EXECUTE 'CREATE POLICY verification_consents_select_own ON public.verification_consents FOR SELECT TO authenticated USING (public.verification_consent_is_mine(application_id))';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'verification_consents' AND policyname = 'verification_consents_withdraw_own') THEN
    EXECUTE 'CREATE POLICY verification_consents_withdraw_own ON public.verification_consents FOR UPDATE TO authenticated USING (public.verification_consent_is_mine(application_id)) WITH CHECK (public.verification_consent_is_mine(application_id))';
  END IF;
END $$;

-- ── 8. The timeline learns what a realtor is told about a check ──────────────────────────────
-- Read from the constraint and written back with the missing ones at the end, never a list of
-- this file's own, so a type another file added is never dropped (db/report-snapshots.sql).
DO $$
DECLARE
  cdef text;
  held text[];
  missing text[];
BEGIN
  IF to_regclass('public.events') IS NULL THEN RETURN; END IF; -- db/events.sql has not run yet
  SELECT pg_get_constraintdef(oid) INTO cdef FROM pg_constraint
    WHERE conname = 'events_type_check' AND conrelid = 'public.events'::regclass;
  IF cdef IS NULL THEN RETURN; END IF; -- no check to widen: db/events.sql adds its own
  IF cdef !~ '^CHECK \(\(type = ANY \(ARRAY\[''[a-z0-9_]+''::text(, ''[a-z0-9_]+''::text)*\]\)\)\)$' THEN
    RAISE WARNING 'db/036: events_type_check is not a plain list of types and was left as it is: %', cdef;
    RETURN;
  END IF;
  SELECT array_agg(m[1] ORDER BY ord) INTO held
    FROM regexp_matches(cdef, '''([a-z0-9_]+)''::text', 'g') WITH ORDINALITY AS r(m, ord);
  SELECT array_agg(t ORDER BY ord) INTO missing
    FROM unnest(ARRAY['verification_done', 'verification_incomplete', 'verification_withdrawn']) WITH ORDINALITY AS w(t, ord)
    WHERE NOT (t = ANY (held));
  IF missing IS NULL THEN RETURN; END IF; -- all three are already accepted
  ALTER TABLE public.events DROP CONSTRAINT events_type_check;
  EXECUTE format(
    'ALTER TABLE public.events ADD CONSTRAINT events_type_check CHECK (type IN (%s))',
    (SELECT string_agg(quote_literal(t), ', ' ORDER BY ord) FROM unnest(held || missing) WITH ORDINALITY AS a(t, ord))
  );
END $$;
