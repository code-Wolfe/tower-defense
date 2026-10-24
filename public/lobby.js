// lobby browser + lobby room + placeholder game screen
// the page only redraws when the server pushes a new state, buttons just send messages

const browserEl = document.getElementById("lobby-browser");
const roomEl = document.getElementById("lobby-room");
const gamePanel = document.getElementById("game-panel");
const gameLog = document.getElementById("game-log");

let currentLobby = null; // what the server last told us
let me = null;           // our part of lobby_state (userId, sendsTo, receivesFrom)

// makes an element with text, so we never put user text in as html
function el(tag, text) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(text, onClick) {
  const b = el("button", text);
  b.addEventListener("click", onClick);
  return b;
}

function gameLogLine(text) {
  gameLog.prepend(el("li", text));
}

// client.js calls this for every lobby-related message
function handleLobbyMessage(msg) {
  switch (msg.type) {
    case "lobbies":
      renderLobbyList(msg.lobbies);
      break;
    case "lobby_state":
      if (!currentLobby || !msg.lobby || msg.lobby.id !== currentLobby.id) gameLog.replaceChildren();
      currentLobby = msg.lobby;
      me = msg.you || null;
      renderRoom();
      break;
    case "incoming":
      gameLogLine(`incoming ${msg.kind} from ${msg.from} (seat ${msg.fromSeat})`);
      break;
    case "sent":
      gameLogLine(`you sent a ${msg.kind} to ${msg.to} (seat ${msg.toSeat})`);
      break;
    case "monster_sent":
      gameLogLine(`${msg.from} sent a ${msg.kind} to ${msg.to}`);
      break;
  }
}

function renderLobbyList(lobbies) {
  // the server only sends us the list when we're not in a lobby, so show the browser
  if (!currentLobby) {
    browserEl.hidden = false;
    roomEl.hidden = true;
  }

  const list = document.getElementById("lobby-list");
  list.replaceChildren();

  if (lobbies.length === 0) {
    list.append(el("li", "no lobbies yet, make one"));
  }

  for (const l of lobbies) {
    const li = el("li", `${l.name} - ${l.players}/${l.maxPlayers} players, ${l.status} `);
    if (l.status === "waiting" && l.players < l.maxPlayers) {
      li.append(button("Join", () => send({ type: "lobby_join", lobbyId: l.id })));
    }
    li.append(button("Spectate", () => send({ type: "lobby_spectate", lobbyId: l.id })));
    list.append(li);
  }
}

function renderRoom() {
  // not in a lobby -> show the browser instead
  if (!currentLobby) {
    roomEl.hidden = true;
    browserEl.hidden = false;
    return;
  }
  browserEl.hidden = true;
  roomEl.hidden = false;

  const lobby = currentLobby;
  const myPlayer = lobby.players.find(p => p.userId === me.userId && !p.left);
  const isHost = lobby.hostId === me.userId;
  const playing = lobby.status === "playing";

  document.getElementById("room-name").textContent = lobby.name;
  document.getElementById("room-status").textContent =
    `${playing ? "game in progress" : "waiting for players"}` +
    (myPlayer ? `, you are seat ${myPlayer.seat}` : ", you are spectating");

  // seats
  const seatList = document.getElementById("seat-list");
  seatList.replaceChildren();
  for (const p of lobby.players) {
    let text = p.username;
    if (p.userId === lobby.hostId) text += " (host)";
    if (p.userId === me.userId) text += " (you)";
    if (playing) text += p.alive ? "" : p.left ? " - left" : " - out";
    else text += p.ready ? " - ready" : "";
    seatList.append(el("li", text));
  }

  const specs = lobby.spectators.map(s => s.username);
  document.getElementById("spectator-list").textContent =
    specs.length ? `spectating: ${specs.join(", ")}` : "";

  // buttons only show when they make sense (the server checks again anyway)
  const readyBtn = document.getElementById("ready-btn");
  readyBtn.hidden = playing || !myPlayer || isHost;
  if (myPlayer) readyBtn.textContent = myPlayer.ready ? "Not ready" : "Ready";

  document.getElementById("start-btn").hidden = playing || !isHost;

  // game panel
  gamePanel.hidden = !playing;
  const ringInfo = document.getElementById("ring-info");
  const monsterButtons = document.getElementById("monster-buttons");
  if (!myPlayer) {
    ringInfo.textContent = "you're spectating, every monster sent shows up below";
    monsterButtons.hidden = true;
  } else if (!myPlayer.alive) {
    ringInfo.textContent = "you're out";
    monsterButtons.hidden = true;
  } else {
    const to = me.sendsTo, from = me.receivesFrom;
    ringInfo.textContent =
      `you send to: ${to ? `${to.username} (seat ${to.seat})` : "nobody"}  |  ` +
      `you get from: ${from ? `${from.username} (seat ${from.seat})` : "nobody"}`;
    monsterButtons.hidden = false;
  }
}

// logged out / disconnected -> hide all of it
function resetLobbyUI() {
  currentLobby = null;
  me = null;
  browserEl.hidden = true;
  roomEl.hidden = true;
  gameLog.replaceChildren();
}

document.getElementById("create-form").addEventListener("submit", event => {
  event.preventDefault();
  const input = document.getElementById("lobby-name");
  send({ type: "lobby_create", name: input.value });
  input.value = "";
});

document.getElementById("ready-btn").addEventListener("click", () => {
  const myPlayer = currentLobby.players.find(p => p.userId === me.userId);
  send({ type: "lobby_ready", ready: !myPlayer.ready });
});

document.getElementById("start-btn").addEventListener("click", () => {
  send({ type: "lobby_start" });
});

document.getElementById("leave-btn").addEventListener("click", () => {
  send({ type: "lobby_leave" });
});

for (const b of document.querySelectorAll("#monster-buttons button")) {
  b.addEventListener("click", () => send({ type: "send_monster", kind: b.dataset.kind }));
}
