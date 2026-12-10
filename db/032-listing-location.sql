-- db/032-listing-location.sql
-- Where a listing is, kept when the realtor picks its address from the address search on the listing
-- form (lib/places.js, components/maps). Six columns on listings, every one nullable with no default:
--   listings.city          the city or town of the picked address, 120 characters at most as written
--                          by the application.
--   listings.province      the province or territory of the picked address as its two letter code
--                          (ON, BC, ...). The province a listing's report dates read in (lib/dates.js
--                          listingProvince); a listing with none reads in its realtor's, as before.
--   listings.postal_code   the postal code as it is written, "M5J 0B5".
--   listings.latitude      the point on the map, in degrees: -90 to 90.
--   listings.longitude     the point on the map, in degrees: -180 to 180.
--   listings.place_id      the Google place id of the picked address.
-- listings.address is not touched: it stays the street line it always was, and listings.unit the unit.
-- A listing whose address was typed by hand has none of the six and shows no map. The application
-- writes the six together or clears them together (lib/realtorWrites.js locationWrite).
-- No existing row is changed: nothing is filled in for a listing that is already there.
-- Run once in the Supabase SQL editor, after db/031-tenant-accounts.sql.
-- IDEMPOTENT: each column is added only if it is missing (ADD COLUMN IF NOT EXISTS), and each of the
-- two range checks is added only when no constraint of its name is on the table. Every constraint
-- already on public.listings is left exactly as it is (db/schema-reference.sql lists them:
-- listings_pkey, listings_profile_id_fkey, listings_rented_link_id_fkey, listings_status_check,
-- listings_allows_smoking_check, listings_parking_included_check, listings_allows_pets_check,
-- listings_property_type_check, listings_pets_note_check, listings_rent_share_cap_check,
-- listings_dens_check, listings_description_check, listings_parking_details_check and
-- listings_square_feet_check), and no policy, index, trigger or grant is touched. A second run
-- changes nothing. Where public.listings is not there the file says so and does nothing.
-- The application tolerates this file not having run: the address search still fills the street
-- line, nothing about the place is stored, and no map is shown anywhere.

DO $$
BEGIN
  IF to_regclass('public.listings') IS NULL THEN
    RAISE NOTICE 'db/032: public.listings is not there yet. Run the schema first, then this file again.';
    RETURN;
  END IF;

  -- 1. The columns. Nullable with no default: no existing row is rewritten.
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS city text;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS province text;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS postal_code text;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS latitude double precision;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS longitude double precision;
  ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS place_id text;
  COMMENT ON COLUMN public.listings.city IS 'The city or town of the address the realtor picked. Null: the address was typed by hand.';
  COMMENT ON COLUMN public.listings.province IS 'The province or territory of the picked address, as its two letter code. Null: none, and the listing reads in its realtor''s province.';
  COMMENT ON COLUMN public.listings.postal_code IS 'The postal code of the picked address, as it is written (M5J 0B5).';
  COMMENT ON COLUMN public.listings.latitude IS 'The point on the map, degrees north: -90 to 90. Null: no map for this listing.';
  COMMENT ON COLUMN public.listings.longitude IS 'The point on the map, degrees east: -180 to 180. Null: no map for this listing.';
  COMMENT ON COLUMN public.listings.place_id IS 'The Google place id of the picked address.';

  -- 2. The range of the point, each check added only when no constraint of its name is on the table.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_latitude_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_latitude_check CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_longitude_check' AND conrelid = 'public.listings'::regclass) THEN
    ALTER TABLE public.listings ADD CONSTRAINT listings_longitude_check CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
  END IF;
END $$;
