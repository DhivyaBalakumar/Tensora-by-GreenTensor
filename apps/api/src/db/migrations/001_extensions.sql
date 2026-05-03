-- Migration 001: Enable required PostgreSQL extensions
-- Requires PostgreSQL 15 with pgvector installed

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";
