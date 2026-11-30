-- db/030-listing-feedback.sql
-- Listing details from realtor feedback, the months of rent an applicant offers to pay upfront, and
-- a tenant profile's first and last name.
--   listings.dens              0, 1, 2 or 3, where 3 reads "3 plus" (lib/unitType.js). Null: a listing from
--                              before this file, or a room for rent, and reads as none.
--   listings.bedrooms          a value that carried its den ("1+den", "2+den") becomes the plain count
--                              with dens 1. Each one is recorded in listing_details_028_changes, twice:
--                              once for the bedrooms and once for the dens.
--   listings.available_now     true: the unit is free now. Null or false: it is free from
--                              possession_date, the column the Move in field always wrote, or nothing
--                              is said (lib/unitRules.js availabilityLabel).
--   listings.description       the realtor's short description, plain text, 300 characters at most.
--   listings.parking_details   one short line when parking_included is 'yes', 80 characters at most.
--                              parking_included itself is not touched: it exists, with its check for
--                              'no' and 'yes', from before the repository.
--   listings.square_feet       a whole number from 100 to 20000.
--   applications.prepay_months the months of rent the applicant offered to pay upfront, 1 to 12. 0:
--                              the applicant chose None, an explicit no. Null: the question was not
--                              answered. The applicant's own offer, never a requirement, never read by Fit.
--   tenant_profiles.facts      gains firstName and lastName beside fullName, split at the last space of
--                              the full name (one word goes to the first name). fullName is not changed.
--                              No column is added to tenant_profiles.
--   tenant_name_split_030      one row per profile whose name this file split, so each can be checked by
--                              hand. Service role only.
-- The deposit columns of db/012 are not touched: the form no longer asks for them and no page shows
-- them, and every stored value stays where it is.
-- Run once in the Supabase SQL editor, after db/029-rent-to-income-default.sql.
-- IDEMPOTENT: columns are ADD COLUMN IF NOT EXISTS, nullable, with no default; the table is IF NOT
-- EXISTS; each constraint is added only when no constraint of that name is on its table (with one
-- replacement: an earlier copy of this file made applications_prepay_months_range as 1 to 12, which
-- refuses None. The check that is found is asked whether it admits 0, by evaluating its own
-- expression on the value 0 with no row read or written; only a check that refuses 0 is dropped and
-- added back as 0 to 12, however it is written, and a further run finds a check that admits 0 and
-- leaves it alone); and the two
-- data changes select only rows that still hold the old shape (a bedroom value ending in "+den"; a
-- full name with no first and no last name beside it), so a second run finds none, changes no row and
-- records nothing. Where public.listings or the record table of db/028 is not there the file says so
-- and does nothing to listings; the same for public.applications and public.tenant_profiles.
-- The application tolerates this file not having run: the listing form shows no dens, availability,
-- description, parking details or square footage and works as before, the apply form does not ask
-- about paying upfront, and a profile's name is split in code when it is read (lib/tenantProfile.js).

-- 1. The record of the names split below. No foreign key: a row outlives its profile.
CREATE TABLE IF NOT EXISTS public.tenant_name_split_030 (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_profile_id uuid NOT NULL,
  full_name         text,
  first_name        text,
  last_name         text,
  split_at          timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.tenant_name_split_030 IS 'Each tenant profile whose full name db/030 split into a first and a last name, with the three as they were written. Service role only.';
-- Row level security on and no policy, so only the service role reads or writes; and nothing is
-- granted to anon or authenticated.
ALTER TABLE public.tenant_name_split_030 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_name_split_030 FROM anon, authenticated;

-- 2. Listings.
DO $$
BEGIN
  IF to_regclass('public.listings') IS NULL THEN
    RAISE NOTICE 'db/030: public.listings is not there yet. Run the schema first, then this file again.';
    RETURN;
  END IF;
  IF to_regclass('public.listing_details_028_changes') IS NULL THEN
    RAISE NOTICE 'db/030: the record table of db/028 is not there yet. Run db/028-listing-details-photos.sql first, then this file again.';
    RETURN;
  END IF;

  -- 2a. The new columns. Nullable with no default: no existing row is rewritten.
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS dens smallint;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS available_now boolean;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS description text;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS parking_details text;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS square_feet integer;
  COMMENT ON COLUMN public.listings.dens IS 'Dens: 0, 1, 2 or 3 (3 reads 3 plus). Null: not stated, reads as none.';
  COMMENT ON COLUMN public.listings.available_now IS 'True: available immediately. Otherwise the unit is available from possession_date, or nothing is said.';
  COMMENT ON COLUMN public.listings.description IS 'The short description tenants read, plain text. 300 characters at most.';
  COMMENT ON COLUMN public.listings.parking_details IS 'One short line when parking_included is yes. 80 characters at most.';
  COMMENT ON COLUMN public.listings.square_feet IS 'Square footage, a whole number from 100 to 20000. Null: not stated.';

  -- 2b. Dens: a bedroom value that carried its den becomes the plain count with one den. Only rows
  --     that still end in "+den" are selected, so a second run finds none.
  WITH was AS (
    SELECT id, name, address, bedrooms, dens FROM public.listings WHERE bedrooms ~ '^[0-9]+\+den$' FOR UPDATE
  ), done AS (
    UPDATE public.listings l
    SET bedrooms = substring(was.bedrooms from '^[0-9]+'), dens = 1
    FROM was WHERE l.id = was.id
    RETURNING l.id, was.name, was.address, was.bedrooms AS old_bedrooms, l.bedrooms AS new_bedrooms, was.dens AS old_dens
  )
  INSERT INTO public.listing_details_028_changes (listing_id, listing_name, listing_address, field, old_value, new_value)
  SELECT id, name, address, 'bedrooms', old_bedrooms, new_bedrooms FROM done
  UNION ALL
  SELECT id, name, address, 'dens', COALESCE(old_dens::text, 'not set'), '1' FROM done;

  -- 2c. The rules, each added only when no constraint of its name is on the table.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_dens_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_dens_check CHECK (dens IS NULL OR dens BETWEEN 0 AND 3);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_description_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_description_check CHECK (description IS NULL OR char_length(description) <= 300);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_parking_details_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_parking_details_check CHECK (parking_details IS NULL OR char_length(parking_details) <= 80);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_square_feet_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_square_feet_check CHECK (square_feet IS NULL OR square_feet BETWEEN 100 AND 20000);
  END IF;
END $$;

-- 3. Applications: the months of rent the applicant offered to pay upfront (0: None, null: not answered).
DO $$
DECLARE
  held text;
  admits_none boolean;
BEGIN
  IF to_regclass('public.applications') IS NULL THEN
    RAISE NOTICE 'db/030: public.applications is not there yet. Run the schema first, then this file again.';
    RETURN;
  END IF;
  ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS prepay_months smallint;
  COMMENT ON COLUMN public.applications.prepay_months IS 'Months of rent the applicant offered to pay upfront, 1 to 12. 0: they chose None. Null: not answered. Their own offer, never required, never read by Fit.';
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'applications_prepay_months_range' AND conrelid = 'public.applications'::regclass) THEN
    ALTER TABLE public.applications ADD CONSTRAINT applications_prepay_months_range CHECK (prepay_months IS NULL OR prepay_months BETWEEN 0 AND 12);
  ELSE
    -- A check of that name is there. An earlier copy of this file made it as 1 to 12, which refuses
    -- None (0). Whether it is that one is decided by what it does, never by how it is written: its
    -- own expression is evaluated on the value 0. A check passes a value unless its expression is
    -- false. No row is read or written by the question.
    SELECT pg_get_expr(conbin, conrelid) INTO held FROM pg_constraint
    WHERE conname = 'applications_prepay_months_range' AND conrelid = 'public.applications'::regclass AND contype = 'c';
    BEGIN
      EXECUTE 'SELECT (' || held || ') IS NOT FALSE FROM (SELECT 0::smallint AS prepay_months) AS probe' INTO admits_none;
    EXCEPTION WHEN OTHERS THEN
      admits_none := NULL;
      RAISE NOTICE 'db/030: applications_prepay_months_range could not be asked whether it admits 0 (%). It is left as it is.', SQLERRM;
    END;
    IF admits_none IS FALSE THEN
      -- Replaced in one statement, so the column is never without its check. Every value the old
      -- check kept is 1 to 12 or null, so every row passes the wider one.
      ALTER TABLE public.applications
        DROP CONSTRAINT applications_prepay_months_range,
        ADD CONSTRAINT applications_prepay_months_range CHECK (prepay_months IS NULL OR prepay_months BETWEEN 0 AND 12);
      RAISE NOTICE 'db/030: applications_prepay_months_range refused None (0) and is now 0 to 12.';
    END IF;
  END IF;
END $$;

-- 4. Tenant profiles: the full name split at its last space into firstName and lastName, inside
--    facts beside fullName. Runs of spaces count as one and the ends are trimmed before the split;
--    a name of one word goes to the first name whole and the last name is empty. Only a profile with
--    a full name and neither part is selected, so a second run finds none. fullName, every other fact
--    and every other column stay as they were.
DO $$
BEGIN
  IF to_regclass('public.tenant_profiles') IS NULL THEN
    RAISE NOTICE 'db/030: public.tenant_profiles is not there yet. Run db/tenant-profiles.sql first, then this file again.';
    RETURN;
  END IF;
  WITH was AS (
    SELECT id, facts->>'fullName' AS full_name,
           btrim(regexp_replace(facts->>'fullName', '\s+', ' ', 'g')) AS tidy
    FROM public.tenant_profiles
    WHERE jsonb_typeof(facts) = 'object'
      AND btrim(COALESCE(facts->>'fullName', '')) <> ''
      AND btrim(COALESCE(facts->>'firstName', '')) = ''
      AND btrim(COALESCE(facts->>'lastName', '')) = ''
    FOR UPDATE
  ), parts AS (
    SELECT id, full_name,
           CASE WHEN strpos(tidy, ' ') = 0 THEN tidy ELSE left(tidy, length(tidy) - strpos(reverse(tidy), ' ')) END AS first_name,
           CASE WHEN strpos(tidy, ' ') = 0 THEN '' ELSE right(tidy, strpos(reverse(tidy), ' ') - 1) END AS last_name
    FROM was
  ), done AS (
    UPDATE public.tenant_profiles p
    SET facts = p.facts || jsonb_build_object('firstName', parts.first_name, 'lastName', parts.last_name)
    FROM parts WHERE p.id = parts.id
    RETURNING p.id, parts.full_name, parts.first_name, parts.last_name
  )
  INSERT INTO public.tenant_name_split_030 (tenant_profile_id, full_name, first_name, last_name)
  SELECT id, full_name, first_name, last_name FROM done;
END $$;

-- 5. What this file changed, to check each one by hand: the listings whose bedrooms carried a den,
--    then every name it split. Empty when nothing needed changing.
SELECT 'listing' AS what, listing_id::text AS id, COALESCE(listing_name, listing_address) AS name, field, old_value, new_value, changed_at
FROM public.listing_details_028_changes WHERE field IN ('bedrooms', 'dens')
UNION ALL
SELECT 'tenant name', tenant_profile_id::text, full_name, 'firstName, lastName', full_name, first_name || ' | ' || last_name, split_at
FROM public.tenant_name_split_030
ORDER BY what, changed_at, id, field;
