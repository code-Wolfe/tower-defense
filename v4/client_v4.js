const WebSocket = require("ws");
const readline = require("readline");

const DEBUG = process.argv.includes("--debug");
const NAME = process.argv[2]?.startsWith("--")
  ? "player"
  : process.argv[2] || "player";

const ws = new WebSocket("ws://localhost:3000");

readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);

function send(msg) {
  if (DEBUG) console.log("SEND", msg);
  ws.send(JSON.stringify(msg));
}

function draw(state) {
  const grid = Array.from({ length: state.height }, () =>
    Array(state.width).fill(" ")
  );

  for (const p of Object.values(state.players))
    grid[p.y][p.x] = p.symbol;

  process.stdout.write("\x1b[2J\x1b[H");
  console.log(grid.map(row => row.join("")).join("\n"));
}

ws.on("open", () =>
  send({ type: "register", name: NAME })
);

ws.on("message", data => {
  const msg = JSON.parse(data);

  if (DEBUG)
    console.log("RECV", msg);
  else if (msg.type === "state")
    draw(msg);
});

process.stdin.on("keypress", (_, key) => {
  if (key.name === "q" || (key.ctrl && key.name === "c"))
    process.exit();

  const moves = {
    w: [0, -1],
    s: [0,  1],
    a: [-1, 0],
    d: [1,  0]
  };

  if (moves[key.name]) {
    const [dx, dy] = moves[key.name];
    send({ type: "move", dx, dy });
  }
});