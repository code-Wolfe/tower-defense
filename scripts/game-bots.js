// fake players that play a real game over websockets
// needs a server with short rounds so it finishes quickly:
//   ROUND_SECONDS=2 START_LIVES=3 npm start
//   node scripts/game-bots.js [http://localhost:3000]
const { createBots } = require("./bot-helpers");

const { waveFor } = require("../src/game/waves");

const BASE = process.argv[2] || "http://localhost:3000";
const { check, account, connect, waitFor, gets, finish } = createBots(BASE);

const state = (bot, test = () => true) => waitFor(bot, m => m.type === "game_state" && test(m), 3000);
const error = (bot, re) => gets(bot, m => m.type === "error" && re.test(m.error));
const event = (bot, test, ms = 3000) => waitFor(bot, m => m.type === "game_events" && m.events.some(test), ms)
  .then(m => m.events.find(test));

async function main() {
  const [a, b, c, d] = await Promise.all(["alice", "bob", "carol", "dave"].map(account));
  const alice = await connect(a), bob = await connect(b), carol = await connect(c), dave = await connect(d);

  // --- get a game going ---
  alice.send({ type: "lobby_create", name: "game test" });
  const { lobby } = await waitFor(alice, m => m.type === "lobby_state" && m.lobby);
  for (const bot of [bob, carol]) bot.send({ type: "lobby_join", lobbyId: lobby.id });
  await waitFor(alice, m => m.type === "lobby_state" && m.lobby && m.lobby.players.length === 3);
  for (const bot of [bob, carol]) bot.send({ type: "lobby_ready", ready: true });
  await waitFor(alice, m => m.type === "lobby_state" && m.lobby && m.lobby.players.every(p => p.ready || p.seat === 1));
  // the game can be over in ~12s, so try sending the instant someone is knocked out
  for (const [bot, acct] of [[alice, a], [bob, b], [carol, c]]) {
    bot.ws.on("message", data => {
      const msg = JSON.parse(data);
      if (msg.type !== "game_events" || bot.triedAfterOut) return;
      if (msg.events.some(e => e.type === "eliminated" && e.userId === acct.id)) {
        bot.triedAfterOut = true;
        bot.send({ type: "send_monster", kind: "goblin" });
      }
    });
  }

  alice.send({ type: "lobby_start" });

  const intros = await Promise.all([alice, bob, carol].map(bot => waitFor(bot, m => m.type === "game_started")));
  check("all 3 players get game_started with the map", intros.every(m => Array.isArray(m.map) && m.map.length > 0));
  check("server is using short rounds for this test", intros[0].roundSeconds <= 5,
    `roundSeconds = ${intros[0].roundSeconds}, start the server with ROUND_SECONDS=2 START_LIVES=3`);

  // find a ground tile and a path tile from the map we got
  const rows = intros[0].map;
  const tileOf = ch => {
    for (let y = 0; y < rows.length; y++) {
      const x = rows[y].indexOf(ch);
      if (x !== -1) return { x, y };
    }
  };
  const ground = tileOf("."), path = tileOf("+");

  // ground tiles ranked by how much path is within arrow range (best first)
  const spots = [];
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== ".") return;
    let pathNearby = 0;
    rows.forEach((r, py) => [...r].forEach((pc, px) => {
      if ("+SE".includes(pc) && Math.hypot(px - x, py - y) <= 2.5) pathNearby++;
    }));
    spots.push({ x, y, pathNearby });
  }));
  spots.sort((p, q) => q.pathNearby - p.pathNearby);
  const best = spots.filter(t => t.x !== ground.x || t.y !== ground.y).slice(0, 2);

  // --- building ---
  const start = await state(alice, m => m.userId === a.id);
  // alice defends properly so bob (no towers) is the first one knocked out, on his own
  alice.send({ type: "build_tower", tower: "arrow", x: best[0].x, y: best[0].y });
  const built = await state(alice, m => m.towers && m.towers.length === 1);
  check("alice builds an arrow tower, gold goes down by 50", built.gold === start.gold - 50, `${start.gold} -> ${built.gold}`);

  alice.send({ type: "build_tower", tower: "arrow", ...path });
  check("can't build on the path", await error(alice, /can't build there/));

  alice.send({ type: "build_tower", tower: "arrow", x: best[0].x, y: best[0].y });
  check("can't build on a tile that's taken", await error(alice, /already a tower/));
  alice.send({ type: "build_tower", tower: "arrow", x: best[1].x, y: best[1].y });
  const built2 = await state(alice, m => m.towers && m.towers.length === 2);

  carol.send({ type: "build_tower", tower: "cannon", ...ground });
  carol.send({ type: "build_tower", tower: "cannon", x: ground.x + 2, y: ground.y });
  check("can't build without enough gold", await error(carol, /not enough gold/));

  // --- sending ---
  alice.send({ type: "send_monster", kind: "goblin" });
  const afterSend = await state(alice, m => m.outgoing === 1);
  check("sending costs gold and raises income", afterSend.gold === built2.gold - 10 && afterSend.income === 11,
    `gold ${afterSend.gold}, income ${afterSend.income}`);

  const delivered = await event(bob, e => e.type === "delivered");
  check("at the next round alice's goblin is delivered to bob (next seat)",
    delivered.from === a.id && delivered.to === b.id, JSON.stringify(delivered));

  // bob has no towers so nothing in his lane dies, it should be the wave + alice's goblin
  const bobLane = await state(bob, m => m.round === 1);
  const total = m => m.queued + m.monsters.length;
  check("bob's lane got wave 1 + alice's goblin", total(bobLane) === waveFor(1).length + 1,
    `bob has ${total(bobLane)}, wave 1 is ${waveFor(1).length}`);

  // --- who sees what ---
  check("bob only ever gets his own lane in detail",
    bob.all.filter(m => m.type === "game_state").every(m => m.userId === b.id));
  check("alice only ever gets her own lane in detail",
    alice.all.filter(m => m.type === "game_state").every(m => m.userId === a.id));

  const minis = await waitFor(alice, m => m.type === "game_lanes" && m.lanes.length > 0);
  const miniIds = minis.lanes.map(l => l.userId).sort();
  check("alice gets mini-lanes for bob + carol (not her own)",
    JSON.stringify(miniIds) === JSON.stringify([b.id, c.id].sort()), JSON.stringify(miniIds));
  check("bob's mini-lane of alice shows her towers",
    bob.all.some(m => m.type === "game_lanes" &&
      m.lanes.some(l => l.userId === a.id && l.towers && l.towers.length >= 1)));

  const summary = await waitFor(alice, m => m.type === "game_summary");
  check("summary has all 3 players and the ring", summary.players.length === 3 &&
    summary.players.find(p => p.userId === a.id).sendsTo === b.id);

  alice.send({ type: "watch_lane", userId: c.id });
  check("players can't watch other lanes", await error(alice, /only see your own lane/));

  // --- spectator ---
  dave.send({ type: "lobby_spectate", lobbyId: lobby.id });
  check("spectator joining mid-game gets the map", await gets(dave, m => m.type === "game_started", 3000));
  check("spectator starts out watching someone's lane", await gets(dave, m => m.type === "game_state", 3000));

  dave.send({ type: "watch_lane", userId: c.id });
  check("spectator can switch to watching carol", await gets(dave, m => m.type === "game_state" && m.userId === c.id, 3000));

  dave.send({ type: "send_monster", kind: "goblin" });
  check("spectator can't send monsters", await error(dave, /not in this game/));

  // --- someone gets knocked out ---
  const out = await event(alice, e => e.type === "eliminated", 45000).catch(() => null);
  check("someone runs out of lives and gets knocked out", !!out);
  if (out) {
    const loser = [alice, bob, carol].find(bot => bot.triedAfterOut);
    check("knocked out player can't send anymore", loser && await error(loser, /you're out/),
      loser ? "" : "nobody tried");
  }

  // --- game over ---
  const over = await waitFor(alice, m => m.type === "game_over", 60000).catch(() => null);
  check("game ends with game_over", !!over);
  if (over) console.log(`      (winner: ${over.winner ? over.winner.username : "nobody"} after ${over.rounds} rounds)`);
  check("spectator gets game_over too", await gets(dave, m => m.type === "game_over", 3000));

  // has to be the lobby_state from after game_over, not the old ones from before the game
  await gets(alice, m => false, 300); // give it a moment to arrive
  const overAt = alice.all.findIndex(m => m.type === "game_over");
  const back = alice.all.slice(overAt).find(m => m.type === "lobby_state" && m.lobby && m.lobby.status === "waiting");
  check("lobby goes back to waiting, everyone back in and unready",
    back && back.lobby.players.length === 3 && back.lobby.players.every(p => p.alive && !p.ready));

  alice.send({ type: "send_monster", kind: "goblin" });
  check("after the game, sending says no game", await error(alice, /not in a game/));

  finish([alice, bob, carol, dave]);
}

main().catch(err => {
  console.error("bot test crashed:", err);
  process.exit(1);
});
