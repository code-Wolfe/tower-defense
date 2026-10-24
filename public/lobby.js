// lobby browser + lobby room + the game screen (text version for now)
// the page only redraws when the server pushes a new state, buttons just send messages

const browserEl = document.getElementById("lobby-browser");
const roomEl = document.getElementById("lobby-room");
const gamePanel = document.getElementById("game-panel");
const gameLog = document.getElementById("game-log");

let currentLobby = null; // what the server last told us
let me = null;           // our part of lobby_state (userId, sendsTo, receivesFrom)
let game = null;         // { map, summary, lane, towers } while a game is going
let lastResult = "";     // "alice won after 6 rounds", shown after the game ends

const LETTERS = { goblin: "g", orc: "o", troll: "T", arrow: "A", cannon: "C" };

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
  while (gameLog.children.length > 30) gameLog.lastChild.remove();
}

const nameOf = userId => {
  const p = game && game.summary.players.find(p => p.userId === userId);
  return p ? (p.userId === me.userId ? "you" : p.username) : "?";
};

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
    case "game_started":
      game = { map: msg.map, summary: msg, lane: null, towers: {} };
      lastResult = "";
      gameLog.replaceChildren();
      gameLogLine(`game started, first wave in ${msg.roundSeconds}s. build some towers!`);
      renderRoom();
      break;
    case "game_state":
      if (!game) return;
      if (msg.towers) game.towers[msg.userId] = msg.towers; // only sent when they change
      game.lane = msg;
      renderGame();
      break;
    case "game_summary":
      if (!game) return;
      game.summary = msg;
      renderGame();
      break;
    case "game_events":
      if (game) for (const e of msg.events) logEvent(e);
      break;
    case "game_over":
      lastResult = msg.winner
        ? `last game: ${msg.winner.username} won after ${msg.rounds} rounds`
        : `last game: nobody won (${msg.rounds} rounds)`;
      gameLogLine(lastResult);
      game = null;
      renderRoom();
      break;
  }
}

// turn game events into readable lines (shots/kills are too spammy to list)
function logEvent(e) {
  if (e.type === "round") gameLogLine(`round ${e.round} started`);
  if (e.type === "delivered") gameLogLine(`${nameOf(e.from)} sent ${e.monsters.join(", ")} to ${nameOf(e.to)}`);
  if (e.type === "eliminated") gameLogLine(`${nameOf(e.userId)} ${e.userId === me.userId ? "are" : "is"} out!`);
  if (e.type === "leak") gameLogLine(`a ${e.kind} got through ${nameOf(e.userId)}`);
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
    (myPlayer ? `, you are seat ${myPlayer.seat}` : ", you are spectating") +
    (!playing && lastResult ? ` (${lastResult})` : "");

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
  const playingNow = myPlayer && myPlayer.alive;
  document.getElementById("monster-buttons").hidden = !playingNow;
  document.getElementById("build-form").hidden = !playingNow;

  if (!myPlayer) {
    ringInfo.textContent = "you're spectating, pick a lane to watch under Players";
  } else if (!myPlayer.alive) {
    ringInfo.textContent = "you're out, but you can keep watching (pick a lane under Players)";
  } else {
    const to = me.sendsTo, from = me.receivesFrom;
    ringInfo.textContent =
      `you send to: ${to ? `${to.username} (seat ${to.seat})` : "nobody"}  |  ` +
      `you get from: ${from ? `${from.username} (seat ${from.seat})` : "nobody"}`;
  }
  renderGame();
}

function renderGame() {
  if (!game || !currentLobby || currentLobby.status !== "playing") return;
  const { lane, summary } = game;

  // stats line
  const stats = document.getElementById("game-stats");
  if (lane) {
    const whose = lane.userId === me.userId ? "your lane" : `watching ${nameOf(lane.userId)}'s lane`;
    stats.textContent =
      `round ${lane.round}, next in ${Math.ceil(lane.clock)}s  |  ${whose}: ` +
      `gold ${lane.gold} (+${lane.income}/round)  lives ${lane.lives}  ` +
      `monsters ${lane.monsters.length} (+${lane.queued} waiting)` +
      (lane.outgoing ? `  |  sending ${lane.outgoing} next round` : "");
  }

  // the lane as text, like the terminal watcher. path is spaces
  if (lane) {
    const grid = game.map.map(row => [...row].map(ch => (ch === "+" ? " " : ch)));
    for (const t of game.towers[lane.userId] || []) grid[t.y][t.x] = LETTERS[t.type];
    for (const m of lane.monsters) {
      const row = grid[Math.round(m.y)];
      if (row) row[Math.round(m.x)] = LETTERS[m.kind];
    }
    // column numbers on top + row numbers on the side so you know what x/y to type
    const header = "   " + game.map[0].split("").map((_, x) => x % 10).join(" ");
    const lines = grid.map((row, y) => String(y).padStart(2) + " " + row.join(" "));
    document.getElementById("lane-view").textContent = [header, ...lines].join("\n");
  }

  // scoreboard, with watch buttons if you're not playing
  const board = document.getElementById("scoreboard");
  board.replaceChildren();
  const iPlay = summary.players.some(p => p.userId === me.userId && p.alive);
  for (const p of summary.players) {
    const status = p.alive ? `${p.lives} lives, +${p.income}/round` : p.left ? "left" : "OUT";
    const li = el("li", `${p.seat}. ${p.username}${p.userId === me.userId ? " (you)" : ""} - ${status}` +
      (p.alive && p.sendsTo ? ` -> sends to ${nameOf(p.sendsTo)}` : "") + " ");
    if (!iPlay && p.alive) li.append(button("Watch", () => send({ type: "watch_lane", userId: p.userId })));
    board.append(li);
  }
}

// logged out / disconnected -> hide all of it
function resetLobbyUI() {
  currentLobby = null;
  me = null;
  browserEl.hidden = true;
  roomEl.hidden = true;
  gameLog.replaceChildren();
  game = null;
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

document.getElementById("build-form").addEventListener("submit", event => {
  event.preventDefault();
  send({
    type: "build_tower",
    tower: document.getElementById("build-type").value,
    x: Number(document.getElementById("build-x").value),
    y: Number(document.getElementById("build-y").value),
  });
});
