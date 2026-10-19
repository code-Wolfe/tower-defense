// sets up the tables from schema.sql
// run with: npm run db:init
const fs = require("fs");
const path = require("path");
const pool = require("./index");

async function main() {
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await pool.query(sql);
  console.log("Schema applied.");
  await pool.end();
}

main().catch(err => {
  console.error("Failed to apply schema:", err.message || err.code);
  process.exit(1);
});
