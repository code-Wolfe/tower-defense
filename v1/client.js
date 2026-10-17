// client.js

const WebSocket = require("ws");

const ws = new WebSocket("ws://localhost:3000");

ws.on("open", () => {
  ws.send(JSON.stringify({
    type: "register",
    name: "alice"
  }));

  ws.send(JSON.stringify({
    type: "position",
    x: 100,
    y: 200
  }));
});

ws.on("message", (data) => {
  console.log(JSON.parse(data));
});
