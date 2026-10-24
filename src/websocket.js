// websocket setup, based on the v4 class example
const WebSocket = require("ws");
const { getUserFromToken } = require("./sessions");
const { createLobbyManager, LobbyError } = require("./lobbies");
const { MONSTERS } = require("./game/monsters");

// how long a new socket has to send its auth message
const AUTH_TIMEOUT_MS = 5000;

// close codes 4000-4999 are free for apps to use
const CLOSE_UNAUTHORIZED = 4001;
const CLOSE_LOGGED_OUT = 4002;
const CLOSE_REPLACED = 4003;

const MONSTER_KINDS = Object.keys(MONSTERS);

let wss = null;
let nextId = 1;

// userId -> their socket. one socket per user, the newest one wins
const sockets = new Map();

// all the lobbies (the server owns this state, clients just get copies)
const lobbies = createLobbyManager();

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
      try {
        handleMessage(ws, msg);
      } catch (err) {
        // LobbyError = they broke a rule, just tell them. anything else is our bug
        if (err instanceof LobbyError) return send(ws, { type: "error", error: err.message });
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
  if (lobby) sendLobbyState(lobby, user.id);
  else send(ws, { type: "lobbies", lobbies: lobbies.listLobbies() });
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
      break;

    case "lobby_leave":
      leaveLobby(user.id);
      break;

    case "lobby_ready":
      lobbyChanged(lobbies.setReady(user.id, msg.ready));
      break;

    case "lobby_start":
      lobbyChanged(lobbies.startGame(user.id));
      break;

    case "send_monster":
      sendMonster(user, msg.kind);
      break;

    default:
      send(ws, { type: "error", error: `unknown type: ${msg.type}` });
  }
}

// chat only goes to people in your lobby, or everyone in the lobby browser
function chat(user, text) {
  const lobby = lobbies.lobbyOf(user.id);
  const to = lobby ? lobbies.membersOf(lobby) : usersNotInLobby();
  const msg = { type: "chat", from: user.username, text: String(text).slice(0, 200) };
  for (const userId of to) sendToUser(userId, msg);
}

function sendMonster(user, kind) {
  if (!MONSTER_KINDS.includes(kind)) {
    throw new LobbyError(`unknown monster, pick one of: ${MONSTER_KINDS.join(", ")}`);
  }

  // lobbies.js decides who it goes to (the next alive player in the ring)
  const { lobby, from, to } = lobbies.monsterTarget(user.id);
  console.log(`MONSTER ${from.username} (seat ${from.seat}) -> ${to.username} (seat ${to.seat}): ${kind}`);

  // only the target gets it
  sendToUser(to.userId, { type: "incoming", from: from.username, fromSeat: from.seat, kind });
  // sender gets a receipt
  sendToUser(from.userId, { type: "sent", to: to.username, toSeat: to.seat, kind });
  // spectators see everything
  for (const s of lobby.spectators) {
    sendToUser(s.userId, { type: "monster_sent", from: from.username, to: to.username, kind });
  }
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
