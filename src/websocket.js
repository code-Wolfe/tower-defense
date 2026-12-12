// websocket setup, based on the v4 class example
const WebSocket = require("ws");
const { getUserFromToken } = require("./sessions");
const { createLobbyManager, LobbyError } = require("./lobbies");
const { createGameRunner } = require("./gameRunner");
const { GameError } = require("./game/lane");

// how long a new socket has to send its auth message
const AUTH_TIMEOUT_MS = 5000;

// heartbeat: ping everyone this often, drop anyone who didn't answer the last ping
// (dead laptop, wifi gone). also keeps idle connections alive behind proxies
const HEARTBEAT_MS = Number(process.env.HEARTBEAT_SECONDS || 30) * 1000;

// close codes 4000-4999 are free for apps to use
const CLOSE_UNAUTHORIZED = 4001;
const CLOSE_LOGGED_OUT = 4002;
const CLOSE_REPLACED = 4003;

let wss = null;
let nextId = 1;

// userId -> their socket. one socket per user, the newest one wins
const sockets = new Map();

// all the lobbies (the server owns this state, clients just get copies)
const lobbies = createLobbyManager();

// runs the games that have started (see gameRunner.js)
const games = createGameRunner({ lobbies, sendToUser, onLobbyChanged: lobbyChanged });

function setupWebSocket(server) {
  // attach to the http server so it's all on port 3000
  // (browser sends an http upgrade request and ws handles it)
  // maxPayload = biggest message we accept, so nobody can send something huge
  wss = new WebSocket.Server({ server, maxPayload: 4 * 1024 });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        console.log(`HEARTBEAT socket ${ws.id} didn't answer, dropping it`);
        ws.terminate(); // triggers the normal close handler (leaves lobby etc)
        continue;
      }
      ws.isAlive = false;
      ws.ping(); // browsers answer pings automatically
    }
  }, HEARTBEAT_MS);
  wss.on("close", () => clearInterval(heartbeat));

  wss.on("connection", (ws, req) => {
    ws.id = nextId++;
    ws.user = null; // set once they send a valid auth message
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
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
      try {
        handleMessage(ws, msg);
      } catch (err) {
        // LobbyError/GameError = they broke a rule, just tell them. anything else is our bug
        if (err instanceof LobbyError || err instanceof GameError) {
          return send(ws, { type: "error", error: err.message });
        }
        console.error("message handler crashed:", err);
        send(ws, { type: "error", error: "server error" });
      }
    });

    // without this, a bad message (like one over maxPayload) crashes the whole server
    ws.on("error", err => {
      console.log(`ERROR socket ${ws.id}: ${err.message}`);
    });

    ws.on("close", () => {
      clearTimeout(ws.authTimer);
      console.log(`DISCONNECT socket ${ws.id}${ws.user ? ` (${ws.user.username})` : ""}`);

      // only clean up if this was their current socket. if they connected again
      // somewhere else, the new socket keeps their lobby seat
      if (ws.user && sockets.get(ws.user.id) === ws) {
        sockets.delete(ws.user.id);
        leaveLobby(ws.user.id);
      }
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

  // same account connected somewhere else? newest one wins, kick the old one
  const old = sockets.get(user.id);
  sockets.set(user.id, ws);
  if (old) old.close(CLOSE_REPLACED, "connected somewhere else");

  console.log(`AUTH socket ${ws.id} is ${user.username}`);
  send(ws, { type: "auth_ok", user });

  // tell them where they are: back in their lobby, or the lobby browser
  const lobby = lobbies.lobbyOf(user.id);
  if (lobby) {
    sendLobbyState(lobby, user.id);
    games.rejoin(user.id); // if a game is going, send them back into it
  } else {
    send(ws, { type: "lobbies", lobbies: lobbies.listLobbies() });
  }
}

// messages from logged in users
function handleMessage(ws, msg) {
  const user = ws.user;

  switch (msg.type) {
    case "ping":
      // just reply to whoever sent it
      send(ws, { type: "pong", time: Date.now() });
      break;

    case "chat":
      chat(user, msg.text);
      break;

    case "lobby_create":
      lobbyChanged(lobbies.createLobby(user, msg.name));
      break;

    case "lobby_join":
      lobbyChanged(lobbies.joinLobby(user, msg.lobbyId));
      break;

    case "lobby_spectate":
      lobbyChanged(lobbies.spectate(user, msg.lobbyId));
      games.rejoin(user.id); // game already going? start showing it
      break;

    case "lobby_leave":
      leaveLobby(user.id);
      break;

    case "lobby_ready":
      lobbyChanged(lobbies.setReady(user.id, msg.ready));
      break;

    case "lobby_start": {
      const lobby = lobbies.startGame(user.id);
      games.startGame(lobby);
      lobbyChanged(lobby);
      break;
    }

    // --- in game ---

    case "build_tower":
      games.build(user, msg.tower, msg.x, msg.y);
      break;

    case "send_monster":
      games.send(user, msg.kind);
      break;

    case "watch_lane":
      games.watch(user, msg.userId);
      break;

    default:
      send(ws, { type: "error", error: `unknown type: ${msg.type}` });
  }
}

// chat only goes to people in your lobby, or everyone in the lobby browser
function chat(user, text) {
  text = String(text ?? "").trim().slice(0, 200);
  if (!text) return; // ignore empty messages
  const lobby = lobbies.lobbyOf(user.id);
  const to = lobby ? lobbies.membersOf(lobby) : usersNotInLobby();
  const msg = { type: "chat", from: user.username, text };
  for (const userId of to) sendToUser(userId, msg);
}

function leaveLobby(userId) {
  const { lobby, deleted } = lobbies.leaveLobby(userId);
  if (!lobby) return;

  // tell them they're out of it
  sendToUser(userId, { type: "lobby_state", lobby: null });

  if (deleted) {
    // spectators of a deleted lobby got kicked out too
    for (const s of lobby.spectators) sendToUser(s.userId, { type: "lobby_state", lobby: null });
    pushLobbyList();
  } else {
    lobbyChanged(lobby);
  }
}

// --- pushing updates ---

// call this after anything changes in a lobby
function lobbyChanged(lobby) {
  for (const userId of lobbies.membersOf(lobby)) sendLobbyState(lobby, userId);
  pushLobbyList();
}

// each member gets their own copy, with who they send to / get from
function sendLobbyState(lobby, userId) {
  const next = lobbies.nextPlayer(lobby, userId);
  const prev = lobbies.prevPlayer(lobby, userId);
  sendToUser(userId, {
    type: "lobby_state",
    lobby,
    you: {
      userId,
      sendsTo: next ? { username: next.username, seat: next.seat } : null,
      receivesFrom: prev ? { username: prev.username, seat: prev.seat } : null
    }
  });
}

// everyone in the lobby browser gets the updated list
function pushLobbyList() {
  const msg = { type: "lobbies", lobbies: lobbies.listLobbies() };
  for (const userId of usersNotInLobby()) sendToUser(userId, msg);
}

function usersNotInLobby() {
  return [...sockets.keys()].filter(userId => !lobbies.lobbyOf(userId));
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

// send to a user by id (if they're connected)
function sendToUser(userId, msg) {
  const ws = sockets.get(userId);
  if (ws) send(ws, msg);
}

module.exports = { setupWebSocket, closeSocketsForToken };
