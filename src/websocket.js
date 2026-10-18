// src/websocket.js
// Sets up the WebSocket server and handles incoming connections/messages.
const WebSocket = require("ws");

function setupWebSocket(server) {
  // Attach to the existing HTTP server, so WebSockets share port 3000.
  // The browser connects with an HTTP "Upgrade" request, which ws handles.
  const wss = new WebSocket.Server({ server });

  let nextId = 1;

  wss.on("connection", (ws, req) => {
    ws.id = nextId++;
    console.log(`CONNECT client ${ws.id} from ${req.socket.remoteAddress}`);

    send(ws, { type: "welcome", id: ws.id });

    ws.on("message", data => {
      // Never trust client input: bad JSON should not crash the server.
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return send(ws, { type: "error", error: "invalid JSON" });
      }

      console.log(`RECV client ${ws.id}`, msg);

      switch (msg.type) {
        case "ping":
          // Reply only to the sender.
          send(ws, { type: "pong", time: Date.now() });
          break;

        case "chat":
          // Send to every connected client (server push).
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

// Send one message to one client.
function send(ws, msg) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

// Send one message to every connected client.
function broadcast(wss, msg) {
  for (const client of wss.clients) send(client, msg);
}

module.exports = { setupWebSocket };
