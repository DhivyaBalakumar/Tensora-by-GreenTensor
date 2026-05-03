-- Migration 002: Institutions and licenses
-- Institutions must exist before students (FK dependency)

CREATE TABLE institutions (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                        TEXT NOT NULL,
  saml_metadata               TEXT,                        -- SAML 2.0 IdP metadata XML
  carbon_leaderboard_enabled  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_institutions_name ON institutions (name);

-- Licenses are created before being linked to institutions
CREATE TABLE licenses (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id  UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  seat_count      INTEGER NOT NULL CHECK (seat_count > 0),
  seats_used      INTEGER NOT NULL DEFAULT 0 CHECK (seats_used >= 0),
  stripe_sub_id   TEXT UNIQUE,
  status          TEXT NOT NULL CHECK (status IN ('active', 'expired')),
  started_at      TIMESTAMPTZ NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT seats_used_lte_seat_count CHECK (seats_used <= seat_count)
);

CREATE INDEX idx_licenses_institution_id ON licenses (institution_id);
CREATE INDEX idx_licenses_status ON licenses (status);
