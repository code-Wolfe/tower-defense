// postgres connection, other files require this to run queries
const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}

// pool reuses connections instead of connecting every time
// DATABASE_SSL=1 for hosted databases that need an encrypted connection
// (rejectUnauthorized false because a lot of hosts use their own certificates)
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "1" ? { rejectUnauthorized: false } : false,
});

module.exports = pool;
