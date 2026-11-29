-- db/027-office-updates-and-prospects.sql
-- The founder office: an Updates log (/admin/updates) and the property manager prospect list in
-- the CRM (/admin/crm). Founder only data, reached only through the admin session
-- (pages/api/admin/updates.js, pages/api/admin/crm.js) with the service role client. No realtor
-- or tenant reads or writes any of it, and nothing here references realtor or tenant data.
-- Run once in the Supabase SQL editor, after db/crm.sql.
--
-- IDEMPOTENT. Every table is CREATE TABLE IF NOT EXISTS, every column ADD COLUMN IF NOT EXISTS
-- (nullable, no default, so no existing row is rewritten), every constraint is added only when no
-- constraint of its name exists, and every row is inserted only when it is not there yet:
--   a prospect   only when no CRM record has the same name (the company), compared without case
--                and without extra spaces. A record that exists is never changed, so Shervin,
--                Pouya, Ardalan and anything else already in the CRM stay exactly as they are.
--   the note     on Baytree (its address) only when that record has no note with the same words.
--   the pin      only when no pinned note exists.
--   the update   only when office_updates is empty.
-- A second run changes nothing. Where db/crm.sql has not run, the CRM part says so and does
-- nothing; the Updates log is still made. Run db/crm.sql, then this file again.
-- The application tolerates this file not having run: the Updates tab shows one line asking for
-- it, and the CRM works as before without the prospect fields.
--
-- office_updates        the Updates log, newest first: id, created_at, title, body.
-- crm_pinned_notes      short notes shown above the CRM list.
-- crm_leads, new columns (a prospect is a CRM record whose name is the company):
--   category            A Rent guarantee PMs, B Leasing brokerages and teams, C Condo PMs for
--                       investors, D Later. Null: not a prospect.
--   fit                 why they fit.
--   screening_tool      the screening tool they use now. Null: not known.
--   contacts            a JSON array of { "name", "role" }; role may be null. Null: none known.
--   reach               how we reach them, in words. The existing source and referred_by hold
--                       the same as a channel and a person (referral through Pouya, cold).
--   next_step           the next step, in words. The existing follow_up_at is its date.
--   status              to_contact, intro_drafted, talking, parked, watch. The existing stage
--                       places the record on the board: To contact and Intro drafted are New,
--                       Talking is Contacted, Parked is Follow up later, Watch is Set aside.
--   priority            1 is the top. Null: no priority.
-- Phone, source, referred_by, stage and notes are the CRM's own columns, reused.
--
-- Access: row level security on and no policy, as db/crm.sql does, so only the service role
-- reads or writes; and nothing is granted to anon or authenticated.

-- ── the Updates log ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.office_updates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  title       text NOT NULL,
  body        text
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_updates_title_length') THEN
    ALTER TABLE public.office_updates ADD CONSTRAINT office_updates_title_length CHECK (char_length(title) BETWEEN 1 AND 200);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'office_updates_body_length') THEN
    ALTER TABLE public.office_updates ADD CONSTRAINT office_updates_body_length CHECK (body IS NULL OR char_length(body) BETWEEN 1 AND 8000);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS office_updates_created_idx ON public.office_updates (created_at DESC);
COMMENT ON TABLE public.office_updates IS 'Founder office: the Updates log, newest first. Service role only (deny all RLS).';
ALTER TABLE public.office_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.office_updates FROM anon, authenticated;

INSERT INTO public.office_updates (title, body)
SELECT 'Prospect list loaded',
       '12 property management and leasing prospects are in the CRM. Property.ca is first. Qterra is parked until we have pilot numbers. The pitch is the cost of a bad tenant and the fraud a person catches, not price per report.'
WHERE NOT EXISTS (SELECT 1 FROM public.office_updates);

-- ── the prospect list in the CRM ────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.crm_leads') IS NULL OR to_regclass('public.crm_notes') IS NULL THEN
    RAISE NOTICE 'db/027: the CRM tables are not there yet. Run db/crm.sql, then this file again. The Updates log is in place.';
    RETURN;
  END IF;

  ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS category text;
  ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS fit text;
  ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS screening_tool text;
  ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS contacts jsonb;
  ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS reach text;
  ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS next_step text;
  ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS status text;
  ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS priority integer;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_leads_category_known') THEN
    ALTER TABLE public.crm_leads ADD CONSTRAINT crm_leads_category_known CHECK (category IS NULL OR category IN ('A', 'B', 'C', 'D'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_leads_status_known') THEN
    ALTER TABLE public.crm_leads ADD CONSTRAINT crm_leads_status_known CHECK (status IS NULL OR status IN ('to_contact', 'intro_drafted', 'talking', 'parked', 'watch'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_leads_priority_positive') THEN
    ALTER TABLE public.crm_leads ADD CONSTRAINT crm_leads_priority_positive CHECK (priority IS NULL OR priority BETWEEN 1 AND 999);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_leads_contacts_list') THEN
    ALTER TABLE public.crm_leads ADD CONSTRAINT crm_leads_contacts_list CHECK (contacts IS NULL OR jsonb_typeof(contacts) = 'array');
  END IF;
  CREATE INDEX IF NOT EXISTS crm_leads_priority_idx ON public.crm_leads (priority);

  COMMENT ON COLUMN public.crm_leads.category IS 'Prospect category: A Rent guarantee PMs, B Leasing brokerages and teams, C Condo PMs for investors, D Later. Null: not a prospect.';
  COMMENT ON COLUMN public.crm_leads.fit IS 'Why the prospect fits.';
  COMMENT ON COLUMN public.crm_leads.screening_tool IS 'The screening tool the prospect uses now. Null: not known.';
  COMMENT ON COLUMN public.crm_leads.contacts IS 'People at the prospect: a JSON array of { name, role }, role may be null.';
  COMMENT ON COLUMN public.crm_leads.reach IS 'How we reach the prospect, in words.';
  COMMENT ON COLUMN public.crm_leads.next_step IS 'The next step, in words.';
  COMMENT ON COLUMN public.crm_leads.status IS 'Prospect status: to_contact, intro_drafted, talking, parked, watch.';
  COMMENT ON COLUMN public.crm_leads.priority IS 'Prospect priority, 1 is the top.';

  CREATE TABLE IF NOT EXISTS public.crm_pinned_notes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    body        text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
  );
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_pinned_notes_body_length') THEN
    ALTER TABLE public.crm_pinned_notes ADD CONSTRAINT crm_pinned_notes_body_length CHECK (char_length(body) BETWEEN 1 AND 1000);
  END IF;
  COMMENT ON TABLE public.crm_pinned_notes IS 'Founder CRM: notes pinned above the list. Service role only (deny all RLS).';
  ALTER TABLE public.crm_pinned_notes ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.crm_pinned_notes FROM anon, authenticated;

  INSERT INTO public.crm_pinned_notes (body)
  SELECT 'First call question: What do you use to screen tenants, what does it cost per applicant, and what did your last bad tenant cost you?'
  WHERE NOT EXISTS (SELECT 1 FROM public.crm_pinned_notes);

  INSERT INTO public.crm_leads (name, phone, source, referred_by, stage, category, fit, screening_tool, contacts, reach, next_step, status, priority)
  SELECT v.name, v.phone, v.source, v.referred_by, v.stage, v.category, v.fit, NULL, v.contacts::jsonb, v.reach, v.next_step, v.status, v.priority
  FROM (VALUES
    ('Property.ca', NULL, 'referral', 'Armin''s friend', 'new', 'B',
     'Over 300 agents and runs condos.ca. Realtors are the product we already built.',
     '[{"name": "Armin''s friend", "role": "Office manager"}, {"name": "Blair Anderson", "role": "Broker of Record and VP of Operations"}, {"name": "Jeff Benoliel", "role": "General Manager"}]',
     'Warm, through the friend', 'Coffee with the friend; ask who owns rental screening and what they use today.', 'to_contact', 1),
    ('Baytree Real Estate Inc.', NULL, 'referral', 'Pouya', 'new', 'B',
     'Downtown condo rentals. Said no to Pouya because they already use a screening tool.',
     NULL,
     'Through Pouya', 'Confirm with Pouya this is the right Baytree and which tool they use.', 'to_contact', 2),
    ('Buttonwood Property Management', '(416) 835 7191', 'cold', NULL, 'new', 'A',
     'Offers a rent guarantee. Brokerage through Keller Williams Portfolio Realty.',
     NULL,
     'Cold call', 'Call and ask the three discovery questions.', 'to_contact', 3),
    ('RE/MAX Plus City, GTA Landlord', NULL, 'cold', NULL, 'new', 'A',
     'Advertises a 12 step screening process and a first year rent guarantee.',
     NULL,
     'Cold', 'Find the team lead.', 'to_contact', 4),
    ('BREL (getwhatyouwant.ca)', NULL, 'cold', NULL, 'new', 'B',
     'Runs tenant searches for hundreds of landlords.',
     NULL,
     'Cold', 'Find who runs leasing.', 'to_contact', 5),
    ('DASH Property Management', NULL, 'cold', NULL, 'new', 'C',
     'Full service residential PM in Toronto, including tenant placement.',
     NULL,
     'Cold', 'Find the leasing lead.', 'to_contact', 6),
    ('Lionheart Property Management', NULL, 'cold', NULL, 'new', 'C',
     'Markets its tenant screening as a strength.',
     NULL,
     'Cold', 'Find the leasing lead.', 'to_contact', 7),
    ('Right At Home Realty', NULL, 'referral', 'Ardalan', 'new', 'B',
     'Handles relocations for Ferrovial.',
     '[{"name": "George Antunes", "role": null}]',
     'Warm, through Ardalan', 'Send the intro email once Ardalan okays using his name.', 'intro_drafted', 8),
    ('Sotheby''s International Realty Canada', NULL, 'referral', 'Ardalan', 'new', 'D',
     'New purpose built rental lease ups.',
     '[{"name": "Daniel Kim", "role": "SVP Sales"}]',
     'Warm, through Ardalan', 'Send the intro email once Ardalan okays using his name.', 'intro_drafted', 9),
    ('Qterra', NULL, 'referral', 'Pouya', 'follow_up_later', 'A',
     'Rent guarantee program, rigorous screening, reports rent to Equifax.',
     '[{"name": "Eddy Aman", "role": "Director of Tenant Placement and Property Management"}, {"name": "Nureen Rose", "role": "Director of Leasing"}]',
     'Through Pouya (no reply)', 'Revisit once we have pilot numbers.', 'parked', 10),
    ('FirstService Residential', NULL, 'other', NULL, 'follow_up_later', 'D',
     'Large multifamily rental operator.',
     NULL,
     NULL, 'Later.', 'parked', 11),
    ('Royal York Property Management', NULL, 'other', NULL, 'set_aside', 'A',
     'Runs its own screening on a database of over 550,000 tenants and a reusable “Verified by Royal York” profile. Treat as a competitor first.',
     NULL,
     NULL, 'Watch.', 'watch', 12)
  ) AS v(name, phone, source, referred_by, stage, category, fit, contacts, reach, next_step, status, priority)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.crm_leads l
    WHERE lower(regexp_replace(btrim(l.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(v.name), '\s+', ' ', 'g'))
  );

  INSERT INTO public.crm_notes (lead_id, body)
  SELECT l.id, 'Address: 120 Carlton St #314, Toronto.'
  FROM public.crm_leads l
  WHERE lower(btrim(l.name)) = 'baytree real estate inc.'
    AND NOT EXISTS (SELECT 1 FROM public.crm_notes n WHERE n.lead_id = l.id AND n.body = 'Address: 120 Carlton St #314, Toronto.');
END $$;
