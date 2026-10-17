// server_v3.js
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

app.get("/", (req, res) => res.send("Emoji Party v3"));

function log(...args) {
  if (DEBUG) console.log(...args);
}

function makeGrid() {
  const grid = Array.from({ length: HEIGHT }, () =>
    Array(WIDTH).fill(" ")
  );

  for (const player of players.values())
    grid[player.y][player.x] = player.symbol;

  return grid.map(row => row.join(""));
}

function broadcast() {
  const msg = {
    type: "state",
    width: WIDTH,
    height: HEIGHT,
    grid: makeGrid()
  };

  log("SEND", msg);

  const data = JSON.stringify(msg);

  for (const ws of wss.clients)
    if (ws.readyState === WebSocket.OPEN)
      ws.send(data);
}

wss.on("connection", ws => {
  ws.id = String(nextId++);
  log("CONNECT", ws.id);

  ws.on("message", data => {
    const msg = JSON.parse(data);
    log("RECV", ws.id, msg);

    if (msg.type === "register") {
      players.set(ws.id, {
        name: msg.name,
        symbol: ws.id.slice(-1),
        x: Math.floor(WIDTH / 2),
        y: Math.floor(HEIGHT / 2)
      });

      const reply = {
        type: "welcome",
        id: ws.id
      };

      log("SEND", ws.id, reply);
      ws.send(JSON.stringify(reply));

      broadcast();
    }

    if (msg.type === "move") {
      const player = players.get(ws.id);
      if (!player) return;

      player.x = Math.max(
        0,
        Math.min(WIDTH - 1, player.x + msg.dx)
      );

      player.y = Math.max(
        0,
        Math.min(HEIGHT - 1, player.y + msg.dy)
      );

      broadcast();
    }
  });

  ws.on("close", () => {
    log("DISCONNECT", ws.id);

    players.delete(ws.id);
    broadcast();
  });
});

server.listen(3000, () =>
  console.log(
    `Emoji Party v3 listening on :3000${DEBUG ? " [debug]" : ""}`
  )
);
