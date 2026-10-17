const WebSocket = require("ws");
const readline = require("readline");

const ws = new WebSocket("ws://localhost:3000");

readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);

ws.on("open", () => {
  send({ type: "register", name: "alice" });
});

ws.on("message", data => {
  console.log("RECV", data.toString());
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

function send(msg) {
  console.log("SEND", msg);
  ws.send(JSON.stringify(msg));
}
