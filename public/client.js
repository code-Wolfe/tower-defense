// browser side - connects to the websocket server
// connect() gets called from auth.js once we're logged in

// use whatever host the page came from so it works on localhost, the VMs,
// or the cloud server. wss if the page is https
const protocol = location.protocol === "https:" ? "wss:" : "ws:";

const statusEl = document.getElementById("status");
const logEl = document.getElementById("log");

let ws = null;
let authed = false; // true once the server sends auth_ok

function log(text) {
  const li = document.createElement("li");
  li.textContent = text;
  logEl.prepend(li);
}

function send(msg) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return log("not connected");
  // server kicks us if we send anything before auth is done
  if (!authed && msg.type !== "auth") return log("still connecting, try again");
  // don't print the real token in the console
  console.log("SEND", msg.token ? { ...msg, token: "(hidden)" } : msg);
  ws.send(JSON.stringify(msg));
}

function connect() {
  if (ws) return; // already connected

  statusEl.textContent = "connecting...";
  authed = false;
  const socket = new WebSocket(`${protocol}//${location.host}`);
  ws = socket;

  // first thing we send is our token
  socket.addEventListener("open", () => {
    statusEl.textContent = "authenticating...";
    send({ type: "auth", token: getToken() });
  });

  socket.addEventListener("close", event => {
    // ignore old sockets (like after logging out and back in)
    if (ws !== socket) return;

    ws = null;
    authed = false;
    statusEl.classList.remove("online");

    resetLobbyUI();

    // 4001 = server rejected us, 4002 = logged out, 4003 = logged in somewhere else,
    // anything else = connection dropped
    if (event.code === 4001 || event.code === 4002) {
      // our session isn't valid anymore, so go back to the login form
      sessionStorage.removeItem(TOKEN_KEY);
      showUser(null);
      authMsg.textContent = event.code === 4001
        ? `session ended (${event.reason}), log in again`
        : "logged out";
    } else if (event.code === 4003) {
      statusEl.textContent = "disconnected";
      showOffline("You logged in from another tab or device."); // in lobby.js
    } else {
      statusEl.textContent = "disconnected";
      showOffline("The connection to the server dropped.");
    }
  });

  socket.addEventListener("message", event => {
    const msg = JSON.parse(event.data);
    console.log("RECV", msg);

    switch (msg.type) {
      case "auth_ok":
        authed = true;
        statusEl.textContent = "online";
        statusEl.classList.add("online");
        break;
      case "lobbies":
      case "lobby_state":
      case "game_started":
      case "game_state":
      case "game_lanes":
      case "game_summary":
      case "game_events":
      case "game_over":
        handleLobbyMessage(msg); // in lobby.js
        break;
      case "chat":
        log(`${msg.from}: ${msg.text}`);
        break;
      case "error":
        log(`error: ${msg.error}`);
        if (game) setHint(msg.error); // in lobby.js, shows under the lane during a game
        break;
    }
  });
}

function disconnect() {
  const old = ws;
  ws = null; // set first so the old socket's close handler gets ignored
  authed = false;
  if (old) old.close();
  statusEl.textContent = "not logged in";
  resetLobbyUI();
}

document.getElementById("chat-form").addEventListener("submit", event => {
  event.preventDefault();
  const input = document.getElementById("chat-input");
  if (!input.value) return;
  send({ type: "chat", text: input.value });
  input.value = "";
});
