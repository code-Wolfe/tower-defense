// server.js
const express = require("express");
const http = require("http");
const WebSocket = require("ws");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const players = new Map();
let nextId = 1;

app.get("/", (req, res) => res.send("Emoji Party server"));

function broadcast() {
  const state = JSON.stringify({
    type: "state",
    players: Object.fromEntries(players)
  });

  for (const ws of wss.clients)
    if (ws.readyState === WebSocket.OPEN) ws.send(state);
}

wss.on("connection", ws => {
  ws.id = String(nextId++);

  ws.on("message", data => {
    const msg = JSON.parse(data);

    if (msg.type === "register") {
      players.set(ws.id, {
        name: msg.name,
        x: 400,
        y: 300
      });
      ws.send(JSON.stringify({ type: "welcome", id: ws.id }));
      broadcast();
    }

    if (msg.type === "position") {
      const player = players.get(ws.id);
      if (!player) return;

      player.x = msg.x;
      player.y = msg.y;
      broadcast();
    }
  });

  ws.on("close", () => {
    players.delete(ws.id);
    broadcast();
  });
});

server.listen(3000, () =>
  console.log("http/ws server listening on :3000")
);
