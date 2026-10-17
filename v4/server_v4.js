// server_v4.js
const express = require("express");
const http = require("http");
const WebSocket = require("ws");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const DEBUG = process.argv.includes("--debug");
const WIDTH = 32;
const HEIGHT = 32;

const players = new Map();
let nextId = 1;

app.get("/", (req, res) => res.send("Emoji Party v4"));

function state() {
  return {
    type: "state",
    width: WIDTH,
    height: HEIGHT,
    players: Object.fromEntries(players)
  };
}

function drawGrid() {
  const grid = Array.from({ length: HEIGHT }, () =>
    Array(WIDTH).fill(".")
  );

  for (const p of players.values())
    grid[p.y][p.x] = p.symbol;

  console.log(grid.map(row => row.join("")).join("\n"));
}

function broadcast() {
  const msg = state();

  if (DEBUG) {
    console.log(`SEND state players=${players.size}`);
    drawGrid();
  }

  const data = JSON.stringify(msg);

  for (const ws of wss.clients)
    if (ws.readyState === WebSocket.OPEN)
      ws.send(data);
}

wss.on("connection", ws => {
  ws.id = String(nextId++);
  if (DEBUG) console.log(`CONNECT ${ws.id}`);

  ws.on("message", data => {
    const msg = JSON.parse(data);

    if (DEBUG) console.log("RECV", ws.id, msg);

    if (msg.type === "register") {
      players.set(ws.id, {
        name: msg.name,
        symbol: Number(ws.id).toString(36).toUpperCase(),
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
      const p = players.get(ws.id);
      if (!p) return;

      p.x = Math.max(0, Math.min(WIDTH - 1, p.x + msg.dx));
      p.y = Math.max(0, Math.min(HEIGHT - 1, p.y + msg.dy));

      broadcast();
    }
  });

  ws.on("close", () => {
    if (DEBUG) console.log(`DISCONNECT ${ws.id}`);

    players.delete(ws.id);
    broadcast();
  });
});

server.listen(3000, () =>
  console.log("Emoji Party v4 listening on :3000")
);