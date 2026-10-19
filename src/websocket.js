// websocket setup, based on the v4 class example
const WebSocket = require("ws");

function setupWebSocket(server) {
  // attach to the http server so it's all on port 3000
  // (browser sends an http upgrade request and ws handles it)
  const wss = new WebSocket.Server({ server });

  let nextId = 1;

  wss.on("connection", (ws, req) => {
    ws.id = nextId++;
    console.log(`CONNECT client ${ws.id} from ${req.socket.remoteAddress}`);

    send(ws, { type: "welcome", id: ws.id });

    ws.on("message", data => {
      // v4 crashed on bad json, so catch it here
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return send(ws, { type: "error", error: "invalid JSON" });
      }

      console.log(`RECV client ${ws.id}`, msg);

      switch (msg.type) {
        case "ping":
          // just reply to whoever sent it
          send(ws, { type: "pong", time: Date.now() });
          break;

        case "chat":
          // send to everyone
          broadcast(wss, {
            type: "chat",
            from: ws.id,
            text: String(msg.text).slice(0, 200)
          });
          break;

        default:
          send(ws, { type: "error", error: `unknown type: ${msg.type}` });
      }
    });

    ws.on("close", () => {
      console.log(`DISCONNECT client ${ws.id}`);
    });
  });

  return wss;
}

// send to one client
function send(ws, msg) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

// send to all connected clients
function broadcast(wss, msg) {
  for (const client of wss.clients) send(client, msg);
}

module.exports = { setupWebSocket };
