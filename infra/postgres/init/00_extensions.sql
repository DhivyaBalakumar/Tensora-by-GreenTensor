-- Enable required PostgreSQL extensions
-- This script runs once when the container is first initialized.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- Confirm extensions are loaded
DO $$
BEGIN
  RAISE NOTICE 'Extensions loaded: uuid-ossp, pgcrypto, vector (pgvector)';
END;
$$;
