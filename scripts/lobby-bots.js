// fake players that test the lobby + ring over real websockets
// start the server first, then: node scripts/lobby-bots.js [http://localhost:3000]
// it registers new random users each run, so it's fine to run on the dev db
const WebSocket = require("ws");

const BASE = process.argv[2] || "http://localhost:3000";
const WS_URL = BASE.replace(/^http/, "ws");
const tag = Math.random().toString(36).slice(2, 6);

let passed = 0;
let failed = 0;

function check(label, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? `  (${detail})` : ""}`);
}

async function api(path, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}/api/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  return res.json();
}

// registers + logs in, returns the token
async function account(name) {
  const username = `${name}_${tag}`;
  await api("register", { username, password: "password123" });
  const { token } = await api("login", { username, password: "password123" });
  return { username, token };
}

// opens an authed socket and saves every message it gets
function connect({ username, token }) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const bot = { username, ws, inbox: [], closed: null };

    ws.on("message", data => bot.inbox.push(JSON.parse(data)));
    ws.on("close", code => { bot.closed = code; });
    ws.on("error", reject);
    ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token })));

    bot.send = msg => ws.send(JSON.stringify(msg));
    waitFor(bot, m => m.type === "auth_ok").then(() => resolve(bot), reject);
  });
}

// waits until the bot has a message matching test(). messages can show up
// before we start waiting (while we're waiting on a different bot), so this
// checks everything in the inbox and removes the match so it isn't counted twice
function waitFor(bot, test, ms = 1500) {
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      const i = bot.inbox.findIndex(test);
      if (i !== -1) { clearInterval(timer); resolve(bot.inbox.splice(i, 1)[0]); }
    }, 10);
    setTimeout(() => { clearInterval(timer); reject(new Error("timed out")); }, ms);
  });
}

// true if a matching message shows up (instead of throwing)
const gets = (bot, test, ms) => waitFor(bot, test, ms).then(() => true, () => false);

const wait = ms => new Promise(r => setTimeout(r, ms));
const lobbyState = m => m.type === "lobby_state" && m.lobby;

async function main() {
  const [a, b, c, d, e] = await Promise.all(
    ["alice", "bob", "carol", "dave", "eve"].map(account)
  );
  const alice = await connect(a);
  const bob = await connect(b);
  const carol = await connect(c);
  const dave = await connect(d);
  const eve = await connect(e);
  check("5 bots logged in and authed", true);

  // --- lobby browser ---
  alice.send({ type: "lobby_create", name: `ring test ${tag}` });
  const created = await waitFor(alice, lobbyState);
  const lobbyId = created.lobby.id;
  check("alice creates a lobby and is host in seat 1",
    created.lobby.hostId === created.you.userId && created.lobby.players[0].seat === 1);

  check("bob's lobby browser gets the new lobby pushed",
    await gets(bob, m => m.type === "lobbies" && m.lobbies.some(l => l.id === lobbyId)));

  // --- joining ---
  bob.send({ type: "lobby_join", lobbyId });
  await waitFor(bob, lobbyState);
  carol.send({ type: "lobby_join", lobbyId });
  const three = await waitFor(alice, m => lobbyState(m) && m.lobby.players.length === 3);
  check("alice sees bob + carol join, seats 1-3",
    three.lobby.players.map(p => p.seat).join() === "1,2,3");

  // --- starting ---
  alice.send({ type: "lobby_start" });
  const notReady = await waitFor(alice, m => m.type === "error");
  check("can't start until everyone's ready", /not ready/.test(notReady.error), notReady.error);

  bob.send({ type: "lobby_start" });
  const notHost = await waitFor(bob, m => m.type === "error");
  check("bob can't start (not host)", /only the host/.test(notHost.error), notHost.error);

  bob.send({ type: "lobby_ready", ready: true });
  carol.send({ type: "lobby_ready", ready: true });
  await waitFor(alice, m => lobbyState(m) && m.lobby.players.every(p => p.ready || p.seat === 1));
  alice.send({ type: "lobby_start" });
  const started = await Promise.all([alice, bob, carol].map(bot =>
    waitFor(bot, m => lobbyState(m) && m.lobby.status === "playing")));
  check("game starts for all 3 players", started.length === 3);
  check("alice's state says she sends to bob, gets from carol",
    started[0].you.sendsTo.username === b.username && started[0].you.receivesFrom.username === c.username);

  // --- spectator ---
  dave.send({ type: "lobby_spectate", lobbyId });
  const spec = await waitFor(dave, lobbyState);
  check("dave can spectate a game in progress", spec.lobby.spectators.length === 1);

  eve.send({ type: "lobby_join", lobbyId });
  const lateJoin = await waitFor(eve, m => m.type === "error");
  check("eve can't join after start", /already started/.test(lateJoin.error), lateJoin.error);

  // --- the ring ---
  alice.send({ type: "send_monster", kind: "goblin" });
  check("alice -> goblin arrives at bob (next seat)",
    await gets(bob, m => m.type === "incoming" && m.from === a.username && m.kind === "goblin"));
  check("carol does NOT get alice's goblin",
    !(await gets(carol, m => m.type === "incoming", 300)));
  check("alice gets a receipt saying it went to bob",
    await gets(alice, m => m.type === "sent" && m.to === b.username, 300));
  check("dave (spectator) sees it",
    await gets(dave, m => m.type === "monster_sent" && m.from === a.username && m.to === b.username, 300));

  carol.send({ type: "send_monster", kind: "orc" });
  check("carol (last seat) -> orc wraps around to alice",
    await gets(alice, m => m.type === "incoming" && m.from === c.username));

  // --- bad input ---
  alice.send({ type: "send_monster", kind: "dragon" });
  check("unknown monster kind is rejected", await gets(alice, m => m.type === "error" && /unknown monster/.test(m.error)));

  eve.send({ type: "send_monster", kind: "goblin" });
  check("eve (not in a lobby) can't send", await gets(eve, m => m.type === "error" && /not a player/.test(m.error)));

  eve.send({ type: "lobby_join", lobbyId: 99999 });
  check("joining a lobby that doesn't exist is rejected", await gets(eve, m => m.type === "error" && /not found/.test(m.error)));

  // --- someone drops mid-game ---
  bob.ws.close();
  const afterBob = await waitFor(alice, m => lobbyState(m) && m.lobby.players.some(p => p.username === b.username && !p.alive));
  check("bob disconnects -> marked out, seats stay locked",
    afterBob.lobby.players.map(p => p.seat).join() === "1,2,3");
  check("alice now sends to carol", afterBob.you.sendsTo.username === c.username);

  alice.send({ type: "send_monster", kind: "troll" });
  check("alice -> troll skips bob and arrives at carol",
    await gets(carol, m => m.type === "incoming" && m.from === a.username && m.kind === "troll"));

  // --- same account twice ---
  const alice2 = await connect(a);
  await wait(200);
  check("alice connecting again kicks the old socket (4003)", alice.closed === 4003, `closed: ${alice.closed}`);
  check("new socket is put straight back in her lobby",
    alice2.inbox.some(m => lobbyState(m) && m.lobby.id === lobbyId));

  alice2.send({ type: "send_monster", kind: "goblin" });
  check("and can keep playing from the new socket",
    await gets(carol, m => m.type === "incoming" && m.from === a.username && m.kind === "goblin"));

  // --- leaving + cleanup ---
  carol.send({ type: "lobby_leave" });
  alice2.send({ type: "lobby_leave" });
  const gone = await waitFor(dave, m => m.type === "lobby_state" && m.lobby === null);
  check("everyone leaves -> lobby deleted, spectator is told", gone.lobby === null);
  check("lobby is gone from eve's browser",
    await gets(eve, m => m.type === "lobbies" && !m.lobbies.some(l => l.id === lobbyId)));

  // --- still alive? ---
  eve.send({ type: "ping" });
  check("server still running after all that", await gets(eve, m => m.type === "pong"));

  console.log(`\n${passed} passed, ${failed} failed`);
  for (const bot of [alice2, carol, dave, eve]) bot.ws.close();
  process.exit(failed ? 1 : 0);
}

main().catch(err => {
  console.error("bot test crashed:", err);
  process.exit(1);
});
