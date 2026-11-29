-- db/029-rent-to-income-default.sql
-- Rent to income is 40 where nobody chose it.
--   listings.pref_rent_to_income_max_pct   the column default was 30, from before the form existed, so
--                            a listing that never set the value holds 30. The default becomes 40, the
--                            value a new listing takes from the form (lib/listingForm.js), and every
--                            listing that holds exactly 30 becomes 40. Each one is recorded in
--                            listing_details_028_changes, as db/028 records its own changes, and the
--                            last statement of the file reads the record out.
-- Run once in the Supabase SQL editor, after db/028-listing-details-photos.sql.
-- IDEMPOTENT: the listings are changed only while the column default is still 30, which is true the
-- first time this file runs and never again, because the same run sets the default to 40. A second
-- run finds the default at 40, changes no row and records nothing. That matters: 30 is a value a
-- realtor can choose in Advanced settings, and one chosen after this file has run is never touched.
-- Where public.listings or the record table of db/028 is not there the file says so and does nothing.
-- The application tolerates this file not having run: a new listing stores 40 either way, because
-- the create route writes it (lib/realtorWrites.js createListing), and Fit reads the stored value.

DO $$
DECLARE
  current_default text;
BEGIN
  IF to_regclass('public.listings') IS NULL THEN
    RAISE NOTICE 'db/029: public.listings is not there yet. Run the schema first, then this file again.';
    RETURN;
  END IF;
  IF to_regclass('public.listing_details_028_changes') IS NULL THEN
    RAISE NOTICE 'db/029: the record table of db/028 is not there yet. Run db/028-listing-details-photos.sql first, then this file again.';
    RETURN;
  END IF;

  SELECT pg_get_expr(d.adbin, d.adrelid) INTO current_default
  FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attrelid = 'public.listings'::regclass AND a.attname = 'pref_rent_to_income_max_pct' AND NOT a.attisdropped;

  -- 1. The listings, only while the default is still the old 30: nobody chose that value.
  IF current_default = '30' THEN
    WITH was AS (
      SELECT id, name, address FROM public.listings WHERE pref_rent_to_income_max_pct = 30 FOR UPDATE
    ), done AS (
      UPDATE public.listings l SET pref_rent_to_income_max_pct = 40
      FROM was WHERE l.id = was.id
      RETURNING l.id, was.name, was.address
    )
    INSERT INTO public.listing_details_028_changes (listing_id, listing_name, listing_address, field, old_value, new_value)
    SELECT id, name, address, 'pref_rent_to_income_max_pct', '30', '40' FROM done;
  END IF;

  -- 2. The default. Setting it to the value it already has changes nothing.
  ALTER TABLE public.listings ALTER COLUMN pref_rent_to_income_max_pct SET DEFAULT 40;
END $$;

-- 3. What db/028 and this file changed, to check each listing by hand.
SELECT listing_id, listing_name, listing_address, field, old_value, new_value, changed_at
FROM public.listing_details_028_changes ORDER BY id;
