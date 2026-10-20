-- db tables
-- IF NOT EXISTS so it's fine to run this again

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      VARCHAR(20) NOT NULL UNIQUE,
  -- bcrypt hash, not the actual password
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  -- sha256 of the token, so if the db leaks the tokens still can't be used
  token_hash TEXT PRIMARY KEY,
  -- deleting a user deletes their sessions too
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
