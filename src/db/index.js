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

// if the database drops a connection (restart, host closing idle ones) the pool
// emits an error. without this listener that crashes the whole server. the pool
// just makes a new connection next time, so logging it is enough
pool.on("error", err => {
  console.error("database connection dropped:", err.message);
});

module.exports = pool;
