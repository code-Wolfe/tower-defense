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
  const msg = {
    type: "state",
    players: Object.fromEntries(players)
  };

  console.log("SEND", msg);

  const data = JSON.stringify(msg);

  for (const ws of wss.clients)
    if (ws.readyState === WebSocket.OPEN)
      ws.send(data);
}

wss.on("connection", ws => {
  ws.id = String(nextId++);

  ws.on("message", data => {
    const msg = JSON.parse(data);
    console.log("RECV", ws.id, msg);

    if (msg.type === "register") {
      players.set(ws.id, {
        name: msg.name,
        x: 20,
        y: 10
      });

      ws.send(JSON.stringify({
        type: "welcome",
        id: ws.id
      }));

      broadcast();
    }

    if (msg.type === "move") {
      const player = players.get(ws.id);
      if (!player) return;

      player.x += msg.dx;
      player.y += msg.dy;

      broadcast();
    }
  });

  ws.on("close", () => {
    players.delete(ws.id);
    broadcast();
  });
});

server.listen(3000, () =>
  console.log("HTTP/WS server listening on :3000")
);
