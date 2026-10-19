// postgres connection, other files require this to run queries
const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}

// pool reuses connections instead of connecting every time
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

module.exports = pool;
