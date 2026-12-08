// main server file - run with npm start (or npm run dev)
const path = require("path");
const http = require("http");
const express = require("express");
const { setupWebSocket } = require("./websocket");
const db = require("./db");
const { applySchema } = require("./db/init");
const authRoutes = require("./routes/auth");

const PORT = process.env.PORT || 3000;

const app = express();

// TRUST_PROXY=1 when it's hosted behind nginx (or a hosting platform). otherwise
// every request looks like it comes from the proxy and the login rate limiting
// would lump all the players together
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

// serves the frontend files in public/
app.use(express.static(path.join(__dirname, "..", "public")));

// lets us read json request bodies (req.body)
app.use(express.json());

app.use("/api", authRoutes);

// quick check that the server + db are up
app.get("/api/health", async (req, res) => {
  try {
    const result = await db.query("SELECT now() AS time");
    res.json({ ok: true, db: true, time: result.rows[0].time });
  } catch (err) {
    res.status(500).json({ ok: false, db: false, error: err.message || err.code });
  }
});

// catches errors like bad json so we send json back instead of an html error page
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? "server error" : err.message });
});

// making the http server manually instead of app.listen so the websocket
// server can use the same port (same as the v4 example)
const server = http.createServer(app);
setupWebSocket(server);

// make sure the tables exist, then start listening
applySchema()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`Server listening on http://localhost:${PORT}`);
    });
  })
  .catch(err => {
    console.error("Couldn't set up the database:", err.message || err.code);
    console.error("Check DATABASE_URL (and DATABASE_SSL=1 if your host needs it)");
    process.exit(1);
  });
