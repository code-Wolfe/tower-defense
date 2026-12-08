// sets up the tables from schema.sql
// the server also does this on startup, but you can run it by hand: npm run db:init
const fs = require("fs");
const path = require("path");
const pool = require("./index");

// safe to run every time (the sql uses IF NOT EXISTS)
async function applySchema() {
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await pool.query(sql);
}

// only when run directly (npm run db:init), not when the server requires it
if (require.main === module) {
  applySchema()
    .then(() => {
      console.log("Schema applied.");
      return pool.end();
    })
    .catch(err => {
      console.error("Failed to apply schema:", err.message || err.code);
      process.exit(1);
    });
}

module.exports = { applySchema };
