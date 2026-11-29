-- db/028-listing-details-photos.sql
-- Listing photos, the property type with the bathrooms, the pets wording and the rent to income range.
--   listings.property_type   one of nine types (lib/unitType.js). Null: a listing from before this file,
--                            which keeps its bedrooms as stored and shows as it always did.
--   listings.bathrooms       the bathrooms as chosen, text like bedrooms. Null: not stated.
--   listings.pets_note       the realtor's optional note when pets are allowed with restrictions,
--                            140 characters at most.
--   listings.allows_pets     now 'yes' (pets allowed) or 'restricted' (allowed with restrictions).
--                            'any', the column default nobody chose, stays and reads as pets allowed.
--                            'no' is mapped to 'restricted' with an empty note, and is refused after.
--                            Production holds a check from before the repository, listings_allows_pets_check,
--                            that allows only 'any', 'yes' and 'no'. It is dropped first, the rows are
--                            mapped, and it is added back allowing 'any', 'yes', 'restricted' and null.
--   listings.pref_rent_to_income_max_pct   25 to 50. A stored value under 25 becomes 25 and one over 50
--                            becomes 50. Zero or less was always read as not set (40) and becomes null,
--                            which reads the same. A value in range is not touched, on a step of 5 or not.
--   listing_photos           one row per photo of a listing, with its place in the order. The first is
--                            the cover. Service role only (lib/listingPhotos.js).
--   listing-photos           the public storage bucket the photos sit in, each at a random path that
--                            names neither the listing nor the realtor. JPEG only, 5 MB a file.
--   listing_details_028_changes   what this file changed on existing listings, one row per value, so
--                            each can be checked by hand. The last statement of the file reads it out.
-- Run once in the Supabase SQL editor, after db/027-office-updates-and-prospects.sql.
-- IDEMPOTENT: columns are ADD COLUMN IF NOT EXISTS, nullable, with no default; tables and the index are
-- IF NOT EXISTS; each constraint is added only when no constraint of that name is on the table (the
-- old pets check is dropped only while it is still the old one, so a second run leaves the new one); the
-- bucket is ON CONFLICT DO NOTHING; and the two data changes select only rows that still hold an old
-- value, so a second run finds none, changes no row and records nothing. Where public.listings is not
-- there the file says so and does nothing.
-- The application tolerates this file not having run: the listing form shows no photos, property type
-- or bathrooms and works as before, and the apply page shows the listing as it does today.

-- 1. The record of what changes below. No foreign key: a row outlives its listing.
CREATE TABLE IF NOT EXISTS public.listing_details_028_changes (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id      uuid NOT NULL,
  listing_name    text,
  listing_address text,
  field           text NOT NULL,
  old_value       text,
  new_value       text,
  changed_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.listing_details_028_changes IS 'What db/028 changed on listings that existed before it: pets and the rent to income cap. Service role only.';
-- Row level security on and no policy, as db/crm.sql does, so only the service role reads or writes;
-- and nothing is granted to anon or authenticated.
ALTER TABLE public.listing_details_028_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_details_028_changes FROM anon, authenticated;

DO $$
DECLARE
  pets_check text;
BEGIN
  IF to_regclass('public.listings') IS NULL THEN
    RAISE NOTICE 'db/028: public.listings is not there yet. Run the schema first, then this file again.';
    RETURN;
  END IF;

  -- 2. The new columns. Nullable with no default: no existing row is rewritten.
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS property_type text;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS bathrooms text;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS pets_note text;
  COMMENT ON COLUMN public.listings.property_type IS 'The property type (lib/unitType.js). Null: not chosen, the listing shows its bedrooms as stored.';
  COMMENT ON COLUMN public.listings.bathrooms IS 'The bathrooms as chosen for the property type. Null: not stated.';
  COMMENT ON COLUMN public.listings.pets_note IS 'The optional note when pets are allowed with restrictions. 140 characters at most.';

  -- 3. Pets: a listing that said no pets becomes allowed with restrictions, with an empty note.
  --    The check that is on the table today refuses 'restricted', so it goes first; the one that
  --    refuses 'no' is added in step 5, after no row holds 'no'. Dropped only while it is the old
  --    one: a second run finds the new check, which names 'restricted', and leaves it.
  SELECT pg_get_constraintdef(oid) INTO pets_check FROM pg_constraint
  WHERE conname = 'listings_allows_pets_check' AND conrelid = 'public.listings'::regclass;
  IF pets_check IS NOT NULL AND pets_check NOT LIKE '%restricted%' THEN
    ALTER TABLE public.listings DROP CONSTRAINT listings_allows_pets_check;
  END IF;
  WITH was AS (
    SELECT id, name, address, allows_pets FROM public.listings WHERE allows_pets = 'no' FOR UPDATE
  ), done AS (
    UPDATE public.listings l SET allows_pets = 'restricted', pets_note = NULL
    FROM was WHERE l.id = was.id
    RETURNING l.id, was.name, was.address, was.allows_pets AS old_value
  )
  INSERT INTO public.listing_details_028_changes (listing_id, listing_name, listing_address, field, old_value, new_value)
  SELECT id, name, address, 'allows_pets', old_value, 'restricted' FROM done;

  -- 4. Rent to income: the nearest allowed value. Zero or less was read as not set and becomes null.
  WITH was AS (
    SELECT id, name, address, pref_rent_to_income_max_pct AS pct FROM public.listings
    WHERE pref_rent_to_income_max_pct IS NOT NULL AND (pref_rent_to_income_max_pct < 25 OR pref_rent_to_income_max_pct > 50) FOR UPDATE
  ), done AS (
    UPDATE public.listings l
    SET pref_rent_to_income_max_pct = CASE WHEN was.pct <= 0 THEN NULL WHEN was.pct < 25 THEN 25 ELSE 50 END
    FROM was WHERE l.id = was.id
    RETURNING l.id, was.name, was.address, was.pct AS old_value, l.pref_rent_to_income_max_pct AS new_value
  )
  INSERT INTO public.listing_details_028_changes (listing_id, listing_name, listing_address, field, old_value, new_value)
  SELECT id, name, address, 'pref_rent_to_income_max_pct', old_value::text, COALESCE(new_value::text, 'not set, reads 40') FROM done;

  -- 5. The rules, each added only when no constraint of its name is on the table.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_property_type_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_property_type_check CHECK (property_type IS NULL OR property_type IN (
      'condo_apartment', 'condo_townhouse', 'detached_house', 'semi_detached_house', 'townhouse',
      'apartment_in_house', 'basement_apartment', 'loft', 'room'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_allows_pets_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_allows_pets_check CHECK (allows_pets IS NULL OR allows_pets IN ('yes', 'restricted', 'any'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_pets_note_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_pets_note_check CHECK (pets_note IS NULL OR char_length(pets_note) <= 140);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_rent_share_cap_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_rent_share_cap_check CHECK (pref_rent_to_income_max_pct IS NULL OR pref_rent_to_income_max_pct BETWEEN 25 AND 50);
  END IF;

  -- 6. One row per photo. position orders them; the lowest is the cover. Deleting a listing deletes
  --    its rows here; the stored files are removed by the application first (lib/listingPhotos.js).
  CREATE TABLE IF NOT EXISTS public.listing_photos (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id   uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
    profile_id   uuid NOT NULL,
    storage_path text NOT NULL UNIQUE,
    position     integer NOT NULL,
    width        integer,
    height       integer,
    bytes        integer,
    created_at   timestamptz NOT NULL DEFAULT now()
  );
  COMMENT ON TABLE public.listing_photos IS 'A photo of a listing, in the realtor''s order; the first is the cover. Service role only.';
  -- RLS on, no policies, nothing granted to anon or authenticated: only the service role reads or writes.
  ALTER TABLE public.listing_photos ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.listing_photos FROM anon, authenticated;
  CREATE INDEX IF NOT EXISTS listing_photos_listing_idx ON public.listing_photos (listing_id, position);
END $$;

-- 7. The bucket. Public to read, because the apply page shows the listing to anyone with the link;
--    no storage policy for anon or authenticated, so only the service role writes, deletes or lists.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('listing-photos', 'listing-photos', true, 5242880, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

-- 8. What this file changed, to check each listing by hand. Empty when nothing needed changing.
SELECT listing_id, listing_name, listing_address, field, old_value, new_value, changed_at
FROM public.listing_details_028_changes ORDER BY id;
