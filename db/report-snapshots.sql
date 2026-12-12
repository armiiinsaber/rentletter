-- db/report-snapshots.sql
-- Every send of the landlord report freezes a snapshot: the landlord opens a private page built
-- from it, answers per applicant, and the realtor sees the answer. Run once in the Supabase SQL
-- editor, after public.profiles and public.listings exist (they do, from before the repository).
--
-- What it does, in order:
--   1. Creates public.report_snapshots, with its comment, if it is not there.
--   2. Switches row level security on for it and creates no policy, and revokes every privilege
--      anon and authenticated might hold on it: only the service role reads or writes it
--      (lib/reportSnapshotStore.js, pages/api/report/answer.js).
--   3. Creates its two indexes if they are not there.
--   4. Makes sure the check on events.type accepts report_opened and landlord_answered. It reads
--      the types the constraint accepts today out of the constraint itself and writes the same
--      list back with the missing ones added at the end. It never writes a list of its own, so
--      it can never take a type away, and no existing row can fail the new check.
--
-- IDEMPOTENT: the table and the indexes are IF NOT EXISTS, the comment is written again with the
-- same words, a second ENABLE is a no op, the REVOKE repeats without effect, and the events
-- block reads the constraint and returns when both types are already there. A second run changes
-- no column, constraint, index, policy, grant or row. The events block does nothing at all where
-- db/events.sql has not run, where events has no events_type_check, where the check already
-- accepts both types (production: db/events.sql and every later file list them), and where the
-- check is not the plain list of types this file knows how to read, which it leaves as it is
-- with a warning. Nothing here touches an existing row of any table, and a report_snapshots
-- table that is already there keeps its columns as they are.
--
-- The application tolerates the table being absent (send-report falls back to today's
-- behaviour with one server log line), so this can run before or after the deploy.
--
--   profile_id  the realtor who sent the report. A realtor who is deleted takes their snapshots
--               with them, as their listings and their timeline go (db/events.sql).
--   listing_id  the listing the report was about. A listing that is deleted leaves the snapshot
--               in place with no listing, until it expires.
--   token       32 characters from the id alphabet (lib/applicationIds.js), the page's only credential.
--   payload     the frozen report (lib/reportSnapshot.js buildSnapshot): screenable facts only.
--   answers     { "<rank>": { "answer": "meet" | "pass", "at": iso } } written by /api/report/answer.

create table if not exists public.report_snapshots (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.listings(id) on delete set null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  token text not null unique,
  payload jsonb not null,
  sent_to_name text,
  sent_to_email text,
  answers jsonb not null default '{}'::jsonb,
  opened_count int not null default 0,
  last_opened_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

comment on table public.report_snapshots is 'One frozen landlord report per send. Opened by /r/{token}; answers from /api/report/answer. Service role only.';

-- RLS on, no policies, nothing granted to anon or authenticated: only the service role reads or writes.
alter table public.report_snapshots enable row level security;
revoke all on public.report_snapshots from anon, authenticated;

create index if not exists report_snapshots_listing_created_idx on public.report_snapshots (listing_id, created_at desc);
create index if not exists report_snapshots_token_idx on public.report_snapshots (token);

-- The timeline gains report_opened and landlord_answered (lib/eventTypes.js). The check
-- constraint on events.type is rebuilt from the types it accepts today plus whichever of the two
-- is missing. Guarded: nothing happens when both are already accepted, and the list is read from
-- the constraint, never written here, so a type added by a later file is never dropped.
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
  -- Only the plain list is read: CHECK ((type = ANY (ARRAY['a'::text, 'b'::text]))), which is
  -- how Postgres prints CHECK (type IN ('a', 'b')). Any other shape is left exactly as it is.
  IF cdef !~ '^CHECK \(\(type = ANY \(ARRAY\[''[a-z0-9_]+''::text(, ''[a-z0-9_]+''::text)*\]\)\)\)$' THEN
    RAISE WARNING 'db/report-snapshots.sql: events_type_check is not a plain list of types and was left as it is: %', cdef;
    RETURN;
  END IF;
  SELECT array_agg(m[1] ORDER BY ord) INTO held
    FROM regexp_matches(cdef, '''([a-z0-9_]+)''::text', 'g') WITH ORDINALITY AS r(m, ord);
  SELECT array_agg(t ORDER BY ord) INTO missing
    FROM unnest(ARRAY['report_opened', 'landlord_answered']) WITH ORDINALITY AS w(t, ord)
    WHERE NOT (t = ANY (held));
  IF missing IS NULL THEN RETURN; END IF; -- both are already accepted
  ALTER TABLE public.events DROP CONSTRAINT events_type_check;
  EXECUTE format(
    'ALTER TABLE public.events ADD CONSTRAINT events_type_check CHECK (type IN (%s))',
    (SELECT string_agg(quote_literal(t), ', ' ORDER BY ord) FROM unnest(held || missing) WITH ORDINALITY AS a(t, ord))
  );
END $$;
