-- db tables
-- IF NOT EXISTS so it's fine to run this again

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      VARCHAR(20) NOT NULL UNIQUE,
  -- bcrypt hash, not the actual password
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
