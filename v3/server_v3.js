const express = require("express");
const http = require("http");
const WebSocket = require("ws");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const WIDTH = 80;
const HEIGHT = 40;

const players = new Map();
let nextId = 1;

app.get("/", (req, res) => res.send("Emoji Party v3"));

function makeGrid() {
  const grid = Array.from({ length: HEIGHT }, () =>
    Array(WIDTH).fill(" ")
  );

  for (const player of players.values())
    grid[player.y][player.x] = player.symbol;

  return grid.map(row => row.join(""));
}

function broadcast() {
  const msg = JSON.stringify({
    type: "state",
    width: WIDTH,
    height: HEIGHT,
    grid: makeGrid()
  });

  for (const ws of wss.clients)
    if (ws.readyState === WebSocket.OPEN)
      ws.send(msg);
}

wss.on("connection", ws => {
  ws.id = String(nextId++);

  ws.on("message", data => {
    const msg = JSON.parse(data);

    if (msg.type === "register") {
      players.set(ws.id, {
        name: msg.name,
        symbol: ws.id.slice(-1),
        x: Math.floor(WIDTH / 2),
        y: Math.floor(HEIGHT / 2)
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

      player.x = Math.max(0,
        Math.min(WIDTH - 1, player.x + msg.dx));

      player.y = Math.max(0,
        Math.min(HEIGHT - 1, player.y + msg.dy));

      broadcast();
    }
  });

  ws.on("close", () => {
    players.delete(ws.id);
    broadcast();
  });
});

server.listen(3000, () =>
  console.log("Emoji Party v3 listening on :3000")
);
