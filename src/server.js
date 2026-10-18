// src/server.js
// Entry point for the Tower Defense server.
const path = require("path");
const http = require("http");
const express = require("express");
const { setupWebSocket } = require("./websocket");

const PORT = process.env.PORT || 3000;

const app = express();

// Serve everything in /public (index.html, client JS, CSS) to the browser.
app.use(express.static(path.join(__dirname, "..", "public")));

// A simple endpoint to confirm the server is alive.
app.get("/api/health", (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// We create the HTTP server ourselves (instead of app.listen) so the
// WebSocket server can attach to this same server and port.
const server = http.createServer(app);
setupWebSocket(server);

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
