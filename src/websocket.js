// websocket setup, based on the v4 class example
const WebSocket = require("ws");
const { getUserFromToken } = require("./sessions");

// how long a new socket has to send its auth message
const AUTH_TIMEOUT_MS = 5000;

// close codes 4000-4999 are free for apps to use
const CLOSE_UNAUTHORIZED = 4001;
const CLOSE_LOGGED_OUT = 4002;

let wss = null;
let nextId = 1;

function setupWebSocket(server) {
  // attach to the http server so it's all on port 3000
  // (browser sends an http upgrade request and ws handles it)
  // maxPayload = biggest message we accept, so nobody can send something huge
  wss = new WebSocket.Server({ server, maxPayload: 4 * 1024 });

  wss.on("connection", (ws, req) => {
    ws.id = nextId++;
    ws.user = null; // set once they send a valid auth message
    console.log(`CONNECT socket ${ws.id} from ${req.socket.remoteAddress}`);

    // kick them if they don't auth in time
    ws.authTimer = setTimeout(() => {
      reject(ws, "auth timeout");
    }, AUTH_TIMEOUT_MS);

    ws.on("message", async data => {
      // v4 crashed on bad json, so catch it here
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return send(ws, { type: "error", error: "invalid JSON" });
      }

      // first message has to be auth, browsers can't send headers on a websocket
      if (!ws.user) {
        if (msg.type !== "auth") return reject(ws, "not logged in");
        return handleAuth(ws, msg.token);
      }

      console.log(`RECV ${ws.user.username}`, msg);
      handleMessage(ws, msg);
    });

    // without this, a bad message (like one over maxPayload) crashes the whole server
    ws.on("error", err => {
      console.log(`ERROR socket ${ws.id}: ${err.message}`);
    });

    ws.on("close", () => {
      clearTimeout(ws.authTimer);
      console.log(`DISCONNECT socket ${ws.id}${ws.user ? ` (${ws.user.username})` : ""}`);
    });
  });

  return wss;
}

async function handleAuth(ws, token) {
  // ignore a second auth while the first one is still being checked
  if (ws.authPending) return;
  ws.authPending = true;

  let user = null;
  try {
    user = await getUserFromToken(token);
  } catch (err) {
    console.error("auth lookup failed:", err);
  }
  if (!user) return reject(ws, "invalid or expired session");

  clearTimeout(ws.authTimer);
  ws.user = user;
  ws.token = token;
  console.log(`AUTH socket ${ws.id} is ${user.username}`);
  send(ws, { type: "auth_ok", user });
}

// messages from logged in users
function handleMessage(ws, msg) {
  switch (msg.type) {
    case "ping":
      // just reply to whoever sent it
      send(ws, { type: "pong", time: Date.now() });
      break;

    case "chat":
      // send to everyone
      broadcast({
        type: "chat",
        from: ws.user.username,
        text: String(msg.text).slice(0, 200)
      });
      break;

    default:
      send(ws, { type: "error", error: `unknown type: ${msg.type}` });
  }
}

// tell them why, then close
function reject(ws, reason) {
  console.log(`REJECT socket ${ws.id}: ${reason}`);
  send(ws, { type: "error", error: reason });
  ws.close(CLOSE_UNAUTHORIZED, reason);
}

// called on logout so that tab's socket can't keep going
function closeSocketsForToken(token) {
  if (!wss) return;
  for (const client of wss.clients) {
    if (client.token === token) client.close(CLOSE_LOGGED_OUT, "logged out");
  }
}

// send to one client
function send(ws, msg) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

// send to all logged in clients
function broadcast(msg) {
  for (const client of wss.clients) {
    if (client.user) send(client, msg);
  }
}

module.exports = { setupWebSocket, closeSocketsForToken };
