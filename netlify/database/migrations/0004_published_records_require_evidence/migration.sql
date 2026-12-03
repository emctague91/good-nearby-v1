-- Good Nearby evidence-integrity guardrails (forward-only correction).
-- Do not edit migrations 0001-0003: they may already have been applied in a
-- connected Netlify database. This migration repairs the seeded Chicago DFA
-- source metadata and prevents future published records without source evidence.

-- The Chicago Park District's current DFA directory lists the 34 facilities
-- and explains the designated off-leash scope and systemwide operating rules.
-- It does not replace location-specific checks for temporary status,
-- size restrictions, closures, or surrounding park zones.
UPDATE places
SET
  source_url = 'https://www.chicagoparkdistrict.com/facilities/dog-friendly-areas',
  source_name = 'Chicago Park District — Dog Friendly Areas directory',
  last_verified_at = '2026-12-02T00:00:00Z'::timestamptz,
  source_notes = CASE
    WHEN COALESCE(source_notes, '') ILIKE '%shared official DFA directory%' THEN source_notes
    ELSE CONCAT_WS(
      ' ',
      NULLIF(source_notes, ''),
      'Shared official DFA directory confirms the designated DFA listing and systemwide rules; verify temporary status, site-specific restrictions, and adjacent park zones separately.'
    )
  END
WHERE category = 'DOG_AREA'
  AND id LIKE 'dfa-%'
  AND source_name = 'Chicago Park District 2026 Dog Friendly Areas directory';

-- Never leave a public record published when its source or verification date
-- is missing. This is intentionally a demotion-only cleanup: the migration
-- does not publish any additional record.
UPDATE places
SET published = FALSE
WHERE published = TRUE
  AND (NULLIF(BTRIM(source_url), '') IS NULL OR last_verified_at IS NULL);

UPDATE routes
SET published = FALSE
WHERE published = TRUE
  AND (NULLIF(BTRIM(source_url), '') IS NULL OR last_verified_at IS NULL);

UPDATE resources
SET published = FALSE
WHERE published = TRUE
  AND (NULLIF(BTRIM(source_url), '') IS NULL OR last_verified_at IS NULL);

UPDATE events
SET published = FALSE
WHERE published = TRUE
  AND (NULLIF(BTRIM(source_url), '') IS NULL OR last_verified_at IS NULL);

-- NOT VALID avoids a table-wide validation scan during migration while still
-- enforcing the rule for every new or subsequently updated row. Existing rows
-- were cleaned up above. The DO blocks make this file safe to re-run manually.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'places_published_requires_evidence'
      AND conrelid = 'places'::regclass
  ) THEN
    ALTER TABLE places
      ADD CONSTRAINT places_published_requires_evidence
      CHECK (
        NOT published OR (
          NULLIF(BTRIM(source_url), '') IS NOT NULL
          AND last_verified_at IS NOT NULL
        )
      ) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'routes_published_requires_evidence'
      AND conrelid = 'routes'::regclass
  ) THEN
    ALTER TABLE routes
      ADD CONSTRAINT routes_published_requires_evidence
      CHECK (
        NOT published OR (
          NULLIF(BTRIM(source_url), '') IS NOT NULL
          AND last_verified_at IS NOT NULL
        )
      ) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'resources_published_requires_evidence'
      AND conrelid = 'resources'::regclass
  ) THEN
    ALTER TABLE resources
      ADD CONSTRAINT resources_published_requires_evidence
      CHECK (
        NOT published OR (
          NULLIF(BTRIM(source_url), '') IS NOT NULL
          AND last_verified_at IS NOT NULL
        )
      ) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_published_requires_evidence'
      AND conrelid = 'events'::regclass
  ) THEN
    ALTER TABLE events
      ADD CONSTRAINT events_published_requires_evidence
      CHECK (
        NOT published OR (
          NULLIF(BTRIM(source_url), '') IS NOT NULL
          AND last_verified_at IS NOT NULL
        )
      ) NOT VALID;
  END IF;
END
$$;
