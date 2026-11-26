// main server file - run with npm start (or npm run dev)
const path = require("path");
const http = require("http");
const express = require("express");
const { setupWebSocket } = require("./websocket");
const db = require("./db");
const authRoutes = require("./routes/auth");

const PORT = process.env.PORT || 3000;

const app = express();

// NOTE for deploying behind nginx: every request would look like it comes from
// nginx, so login rate limiting would lump everyone together. turn this on there
// so req.ip is the real player's ip:
// app.set("trust proxy", 1);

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

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
