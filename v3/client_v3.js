const WebSocket = require("ws");
const readline = require("readline");

const DEBUG = process.argv.includes("--debug");
const NAME = process.argv
  .find(arg => !arg.startsWith("--") && arg !== process.argv[0] && arg !== process.argv[1])
  || "player";

const ws = new WebSocket("ws://localhost:3000");

readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);

function send(msg) {
  if (DEBUG) console.log("SEND", msg);
  ws.send(JSON.stringify(msg));
}

function draw(state) {
  process.stdout.write("\x1b[2J\x1b[H");
  console.log(state.grid.join("\n"));
}

ws.on("open", () => {
  send({ type: "register", name: NAME });
});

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
