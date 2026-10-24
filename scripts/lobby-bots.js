// fake players that test the lobby system over real websockets
// (the game itself is tested by scripts/game-bots.js)
// start the server first, then: node scripts/lobby-bots.js [http://localhost:3000]
// it registers new random users each run, so it's fine to run on the dev db
const { createBots } = require("./bot-helpers");

const BASE = process.argv[2] || "http://localhost:3000";
const { check, account, connect, waitFor, gets, wait, finish } = createBots(BASE);
const tag = Math.random().toString(36).slice(2, 6);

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
  check("dave sees the game start too (spectators get the map)",
    await gets(dave, m => m.type === "game_started" && Array.isArray(m.map)));

  // --- bad input ---
  alice.send({ type: "send_monster", kind: "dragon" });
  check("unknown monster kind is rejected", await gets(alice, m => m.type === "error" && /unknown monster/.test(m.error)));

  eve.send({ type: "send_monster", kind: "goblin" });
  check("eve (not in a lobby) can't send", await gets(eve, m => m.type === "error" && /not in a game/.test(m.error)));

  eve.send({ type: "lobby_join", lobbyId: 99999 });
  check("joining a lobby that doesn't exist is rejected", await gets(eve, m => m.type === "error" && /not found/.test(m.error)));

  // --- someone drops mid-game ---
  bob.ws.close();
  const afterBob = await waitFor(alice, m => lobbyState(m) && m.lobby.players.some(p => p.username === b.username && !p.alive));
  check("bob disconnects -> marked out, seats stay locked",
    afterBob.lobby.players.map(p => p.seat).join() === "1,2,3");
  check("alice now sends to carol", afterBob.you.sendsTo.username === c.username);

  // --- same account twice ---
  const alice2 = await connect(a);
  await wait(200);
  check("alice connecting again kicks the old socket (4003)", alice.closed === 4003, `closed: ${alice.closed}`);
  check("new socket is put straight back in her lobby",
    alice2.inbox.some(m => lobbyState(m) && m.lobby.id === lobbyId));

  check("and gets put back into the running game",
    await gets(alice2, m => m.type === "game_started"));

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

  finish([alice2, carol, dave, eve]);
}

main().catch(err => {
  console.error("bot test crashed:", err);
  process.exit(1);
});
