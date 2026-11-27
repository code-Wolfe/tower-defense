// lobby browser, lobby room, the game screen and the game over popup
// the page only redraws when the server pushes a new state, buttons just send messages

const screens = {
  browser: document.getElementById("lobby-browser"),
  room: document.getElementById("lobby-room"),
  game: document.getElementById("game-panel"),
  offline: document.getElementById("screen-offline"),
};
const chatCard = document.getElementById("chat-card");
const gameLog = document.getElementById("game-log");
const $ = id => document.getElementById(id);

let currentLobby = null; // what the server last told us
let me = null;           // our part of lobby_state (userId, sendsTo, receivesFrom)
let game = null;         // { map, summary, lane, towerTypes, monsterTypes } while a game is going
let lastResult = "";     // "alice won after 6 rounds", shown in the room after a game
const minis = new Map(); // userId -> { card, tag, meta, view } for everyone else's small lane

// the big canvas for your lane (game-view.js)
const laneView = createLaneView($("lane-canvas"), {
  onBuild(type, x, y, whyNot) {
    // the view already knows if it's obviously not allowed, no need to ask the server
    if (whyNot) return setHint(whyNot);
    send({ type: "build_tower", tower: type, x, y });
  },
});

// --- little helpers ---

function setHint(text) {
  $("build-hint").textContent = text;
}

// makes an element with text, so we never put user text in as html
function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}

function button(text, onClick, className) {
  const b = el("button", text, className);
  b.addEventListener("click", onClick);
  return b;
}

function gameLogLine(text) {
  gameLog.prepend(el("li", text));
  while (gameLog.children.length > 40) gameLog.lastChild.remove();
}

const nameOf = userId => {
  const p = game && game.summary.players.find(p => p.userId === userId);
  return p ? (p.userId === me.userId ? "you" : p.username) : "?";
};

const myPlayerInGame = () => game && game.summary.players.find(p => p.userId === me.userId);
const amPlaying = () => !!(myPlayerInGame() && myPlayerInGame().alive);

// only one screen at a time (null = none, like when logged out)
function showScreen(name) {
  for (const [key, section] of Object.entries(screens)) section.hidden = key !== name;
  chatCard.hidden = !name || name === "offline";
  chatCard.classList.toggle("narrow", name === "browser"); // full width next to the room/game
}

// client.js calls this when the connection drops
function showOffline(reason) {
  resetLobbyUI();
  $("offline-reason").textContent = reason;
  showScreen("offline");
}

// --- messages from the server ---

// client.js calls this for every lobby/game message
function handleLobbyMessage(msg) {
  switch (msg.type) {
    case "lobbies":
      if (!currentLobby) showScreen("browser");
      renderLobbyList(msg.lobbies);
      break;

    case "lobby_state":
      if (!currentLobby || !msg.lobby || msg.lobby.id !== currentLobby.id) gameLog.replaceChildren();
      currentLobby = msg.lobby;
      me = msg.you || null;
      render();
      break;

    case "game_started":
      game = {
        map: msg.map, summary: msg, lane: null, roundSeconds: msg.roundSeconds,
        towerTypes: msg.towerTypes, monsterTypes: msg.monsterTypes,
      };
      laneView.setMap(msg.map, msg.towerTypes);
      buildButtons();
      buildMinis();
      lastResult = "";
      gameLog.replaceChildren();
      gameLogLine(`game started, first wave in ${msg.roundSeconds}s. build some towers!`);
      render();
      break;

    case "game_state":
      if (!game) return;
      if (game.lane && game.lane.userId !== msg.userId) laneView.resetLane(); // switched lanes
      laneView.setState(msg);
      game.lane = msg;
      renderHud();
      break;

    case "game_lanes":
      if (!game) return;
      for (const lane of msg.lanes) {
        const mini = minis.get(lane.userId);
        if (mini) mini.view.setMiniState(lane);
      }
      break;

    case "game_summary":
      if (!game) return;
      game.summary = msg;
      renderGameScreen();
      break;

    case "game_events":
      if (!game) return;
      laneView.addEvents(msg.events);
      for (const e of msg.events) logEvent(e);
      break;

    case "game_over":
      showGameOver(msg);
      game = null;
      render();
      break;
  }
}

// turn game events into readable lines (shots/kills are too spammy to list)
function logEvent(e) {
  if (e.type === "round") gameLogLine(`round ${e.round} started`);
  if (e.type === "delivered") gameLogLine(`${nameOf(e.from)} sent ${e.monsters.join(", ")} to ${nameOf(e.to)}`);
  if (e.type === "eliminated") gameLogLine(`${nameOf(e.userId)} ${e.userId === me.userId ? "are" : "is"} out!`);
  if (e.type === "leak") {
    const whose = e.userId === me.userId ? "your lane" : `${nameOf(e.userId)}'s lane`;
    gameLogLine(`a ${e.kind} got through ${whose}`);
  }
}

// --- which screen ---

function render() {
  if (!currentLobby) return showScreen("browser");
  if (currentLobby.status === "playing" && game) {
    showScreen("game");
    renderGameScreen();
  } else {
    showScreen("room");
    renderRoom();
  }
}

// --- lobby browser ---

function renderLobbyList(lobbies) {
  const list = $("lobby-list");
  list.replaceChildren();

  if (lobbies.length === 0) {
    list.append(el("li", "No lobbies yet. Start one above.", "muted"));
  }

  for (const l of lobbies) {
    const li = el("li");
    li.append(el("span", l.name, "name"));
    li.append(el("span", l.status === "waiting" ? "open" : "playing", `chip ${l.status === "waiting" ? "go" : "hot"}`));
    li.append(el("span", `${l.players}/${l.maxPlayers}`, "muted small"));
    if (l.status === "waiting" && l.players < l.maxPlayers) {
      li.append(button("Join", () => send({ type: "lobby_join", lobbyId: l.id }), "primary"));
    }
    li.append(button("Watch", () => send({ type: "lobby_spectate", lobbyId: l.id })));
    list.append(li);
  }
}

// --- lobby room ---

function renderRoom() {
  const lobby = currentLobby;
  const myPlayer = lobby.players.find(p => p.userId === me.userId && !p.left);
  const isHost = lobby.hostId === me.userId;
  const playing = lobby.status === "playing";

  $("room-name").textContent = lobby.name;
  const status = $("room-status");
  status.textContent = playing ? "game in progress" : `${lobby.players.length}/16 players`;
  status.className = `chip${playing ? " hot" : ""}`;

  $("last-result").hidden = !lastResult;
  $("last-result").textContent = lastResult;

  // who you'll be sending to, so the ring makes sense before the game starts
  const preview = $("ring-preview");
  if (!myPlayer) preview.textContent = "You're watching this lobby.";
  else if (lobby.players.length < 2 || !me.sendsTo) preview.textContent = "Waiting for at least one more player...";
  else preview.textContent = `You'll send monsters to ${me.sendsTo.username}, and ${me.receivesFrom.username} sends to you.`;

  // seats
  const seats = $("seat-list");
  seats.replaceChildren();
  for (const p of lobby.players) {
    const li = el("li", undefined, `seat${p.userId === me.userId ? " me" : ""}`);
    li.append(el("span", String(p.seat), "num"));
    li.append(el("span", p.username, "who"));
    const tags = el("div", undefined, "row");
    if (p.userId === lobby.hostId) tags.append(el("span", "host", "chip sun"));
    else if (!playing) tags.append(el("span", p.ready ? "ready" : "not ready", p.ready ? "chip go" : "chip"));
    if (p.userId === me.userId) tags.append(el("span", "you", "chip"));
    li.append(tags);
    seats.append(li);
  }

  const specs = lobby.spectators.map(s => s.username);
  $("spectator-list").textContent = specs.length ? `Watching: ${specs.join(", ")}` : "";

  // buttons only show when they make sense (the server checks again anyway)
  const readyBtn = $("ready-btn");
  readyBtn.hidden = playing || !myPlayer || isHost;
  if (myPlayer) {
    readyBtn.textContent = myPlayer.ready ? "Not ready" : "Ready";
    readyBtn.className = myPlayer.ready ? "big" : "go big";
  }

  const startBtn = $("start-btn");
  startBtn.hidden = playing || !isHost;
  const waitingOn = lobby.players.filter(p => p.userId !== lobby.hostId && !p.ready);
  startBtn.disabled = lobby.players.length < 2 || waitingOn.length > 0;
  startBtn.title = lobby.players.length < 2 ? "need at least 2 players"
    : waitingOn.length ? `waiting on ${waitingOn.map(p => p.username).join(", ")}` : "";
}

// --- game screen ---

function renderGameScreen() {
  if (!game || !currentLobby || currentLobby.status !== "playing") return;
  const playing = amPlaying();

  $("build-card").hidden = !playing;
  $("send-card").hidden = !playing;
  $("build-hint").hidden = !playing;
  $("game-leave-btn").textContent = playing ? "Leave game" : "Stop watching";
  laneView.setCanBuild(playing);

  const mine = myPlayerInGame();
  const target = playing && mine.sendsTo ? nameOf(mine.sendsTo) : null;
  $("send-target").textContent = target ? `goes to ${target} next round` : "";

  renderHud();
  renderMinis();
}

function renderHud() {
  if (!game || !game.lane) return;
  const lane = game.lane;

  $("hud-round").textContent = lane.round;
  $("hud-clock").textContent = Math.ceil(lane.clock);
  $("hud-timer").style.width = `${Math.max(0, Math.min(100, (1 - lane.clock / game.roundSeconds) * 100))}%`;
  $("hud-gold").textContent = lane.gold;
  $("hud-income").textContent = `+${lane.income}/round`;
  $("hud-lives").textContent = lane.lives;
  $("hud-monsters").textContent = lane.monsters.length + lane.queued;

  const mineLane = lane.userId === me.userId;
  $("lane-title").textContent = mineLane ? "Your lane" : `Watching ${nameOf(lane.userId)}`;
  $("ring-info").textContent = lane.outgoing ? `sending ${lane.outgoing} next round` : "";
}

// --- mini-lanes ---

function buildMinis() {
  const box = $("mini-lanes");
  box.replaceChildren();
  minis.clear();

  // players don't need a mini of their own lane, spectators see everyone
  const playing = amPlaying();
  for (const p of game.summary.players) {
    if (playing && p.userId === me.userId) continue;

    const card = el("div", undefined, "mini");
    const tag = el("span", "", "tag");
    tag.hidden = true;
    const canvas = el("canvas");
    const meta = el("div", "", "meta");
    card.append(tag, canvas, el("div", p.username, "who"), meta);
    card.addEventListener("click", () => {
      // viewers (spectators / knocked out) can click a lane to watch it big
      if (!amPlaying()) send({ type: "watch_lane", userId: p.userId });
    });
    box.append(card);

    const view = createLaneView(canvas, { mini: true });
    view.setMap(game.map);
    minis.set(p.userId, { card, tag, meta, view });
  }
  $("minis-section").hidden = minis.size === 0;
}

function renderMinis() {
  const playing = amPlaying();
  const mine = myPlayerInGame();
  const watching = game.lane && game.lane.userId;

  $("minis-hint").textContent = playing
    ? "red = you send to them, teal = they send to you"
    : "click a lane to watch it";

  for (const p of game.summary.players) {
    const mini = minis.get(p.userId);
    if (!mini) continue;

    const isTarget = playing && mine.sendsTo === p.userId;
    const isAttacker = playing && p.alive && p.sendsTo === me.userId;

    mini.card.className = "mini";
    if (isTarget) mini.card.classList.add("target");
    else if (isAttacker) mini.card.classList.add("attacker");
    if (!p.alive) mini.card.classList.add("out");
    if (!playing && p.alive) mini.card.classList.add("watchable");
    if (!playing && watching === p.userId) mini.card.classList.add("watching");

    mini.tag.hidden = !isTarget && !isAttacker;
    mini.tag.textContent = isTarget && isAttacker ? "head to head" : isTarget ? "your target" : "attacking you";

    mini.meta.replaceChildren(
      el("span", p.alive ? `${p.lives} lives` : p.left ? "left" : "out"),
      el("span", p.alive ? `+${p.income}` : ""),
    );
  }
}

// --- tower + send buttons (made from the stats the server sent) ---

function buildButtons() {
  const picker = $("tower-picker");
  picker.replaceChildren();
  Object.entries(game.towerTypes).forEach(([type, t], i) => {
    const b = button("", () => pickTower(laneView.selected() === type ? null : type), "pick");
    b.dataset.type = type;
    const title = el("span", undefined, "title");
    title.append(el("span", type), el("span", String(i + 1), "key"));
    b.append(title, el("span", `${t.cost} gold`, "cost"), el("span", `range ${t.range}, ${t.damage} dmg, ${t.fireRate}/s`, "desc"));
    picker.append(b);
  });

  const sends = $("monster-buttons");
  sends.replaceChildren();
  for (const [kind, m] of Object.entries(game.monsterTypes)) {
    const b = button("", () => send({ type: "send_monster", kind }), "pick");
    b.append(el("span", kind, "title"), el("span", `${m.sendCost} gold`, "cost"),
      el("span", `+${m.income} income, ${m.hp} hp`, "desc"));
    b.title = `speed ${m.speed}, costs them ${m.lives} lives if it gets through`;
    sends.append(b);
  }
  pickTower(null);
}

// highlight the picked tower card
function pickTower(type) {
  laneView.select(type);
  const picked = laneView.selected();
  for (const b of document.querySelectorAll("#tower-picker .pick")) {
    b.classList.toggle("selected", b.dataset.type === picked);
  }
  setHint(picked
    ? `placing ${picked}: click a green tile. Esc or right click to stop`
    : "pick a tower (or press 1 / 2), then click a green tile next to the path");
}

// --- game over ---

function showGameOver(msg) {
  const won = msg.winner && msg.winner.userId === me.userId;
  lastResult = msg.winner
    ? `Last game: ${msg.winner.username} won after ${msg.rounds} rounds`
    : `Last game: nobody survived (${msg.rounds} rounds)`;
  gameLogLine(lastResult);

  $("go-winner").textContent = msg.winner ? (won ? "You win!" : `${msg.winner.username} wins`) : "Nobody wins";
  $("go-detail").textContent = won
    ? `You held the line for ${msg.rounds} rounds.`
    : `The game lasted ${msg.rounds} rounds.`;
  $("game-over").hidden = false;
}

$("go-close").addEventListener("click", () => { $("game-over").hidden = true; });

// logged out / disconnected -> hide all of it
function resetLobbyUI() {
  currentLobby = null;
  me = null;
  game = null;
  minis.clear();
  $("mini-lanes").replaceChildren();
  gameLog.replaceChildren();
  $("game-over").hidden = true;
  showScreen(null);
}

// --- buttons + keys ---

$("create-form").addEventListener("submit", event => {
  event.preventDefault();
  send({ type: "lobby_create", name: $("lobby-name").value });
  $("lobby-name").value = "";
});

$("ready-btn").addEventListener("click", () => {
  const myPlayer = currentLobby.players.find(p => p.userId === me.userId);
  send({ type: "lobby_ready", ready: !myPlayer.ready });
});

$("start-btn").addEventListener("click", () => send({ type: "lobby_start" }));
$("leave-btn").addEventListener("click", () => send({ type: "lobby_leave" }));

$("game-leave-btn").addEventListener("click", () => {
  if (amPlaying() && !confirm("Leave the game? You'll be counted as out.")) return;
  send({ type: "lobby_leave" });
});

// keyboard: 1/2/... picks a tower, Esc stops placing (not while typing in a box)
document.addEventListener("keydown", event => {
  if (!game || event.target.tagName === "INPUT") return;
  const types = Object.keys(game.towerTypes);
  const n = Number(event.key);
  if (n >= 1 && n <= types.length) pickTower(types[n - 1]);
  if (event.key === "Escape") pickTower(null);
});

// right click on the canvas cancels too, keep the cards in sync
$("lane-canvas").addEventListener("contextmenu", () => setTimeout(() => pickTower(laneView.selected()), 0));
