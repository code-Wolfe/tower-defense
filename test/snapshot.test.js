// tests for the messages we send to clients. run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { createGame, buildTower, sendMonster, stepGame } = require("../src/game/game");
const { laneSnapshot, towersOf, gameSummary } = require("../src/game/snapshot");

function players(n) {
  return Array.from({ length: n }, (_, i) => ({ userId: i + 1, username: `p${i + 1}`, seat: i + 1, alive: true }));
}

function gameWithMonsters() {
  const game = createGame(players(3), { roundSeconds: 1 });
  for (let i = 0; i < 25; i++) stepGame(game, 0.1); // round 1 starts, monsters walk out
  return game;
}

test("lane snapshot has your numbers and your monsters", () => {
  const game = gameWithMonsters();
  const snap = laneSnapshot(game, 2);
  assert.strictEqual(snap.userId, 2);
  assert.strictEqual(snap.gold, game.lanes.get(2).lane.gold);
  assert.strictEqual(snap.lives, game.lanes.get(2).lane.lives);
  assert.ok(snap.monsters.length > 0);
  assert.strictEqual(snap.monsters.length, game.lanes.get(2).lane.monsters.length);
});

test("monster positions are rounded to 2 decimals", () => {
  const snap = laneSnapshot(gameWithMonsters(), 1);
  for (const m of snap.monsters) {
    assert.strictEqual(m.x, Math.round(m.x * 100) / 100);
    assert.strictEqual(m.y, Math.round(m.y * 100) / 100);
  }
});

test("lane snapshot doesn't include towers or anything internal", () => {
  const game = gameWithMonsters();
  buildTower(game, 1, "arrow", 0, 0);
  const snap = laneSnapshot(game, 1);
  assert.strictEqual(snap.towers, undefined);
  assert.strictEqual(snap.monsters[0].progress, undefined);
  assert.strictEqual(snap.map, undefined);
});

test("towers come separately", () => {
  const game = gameWithMonsters();
  buildTower(game, 1, "arrow", 0, 0);
  assert.deepStrictEqual(towersOf(game, 1), [{ id: game.lanes.get(1).lane.towers[0].id, type: "arrow", x: 0, y: 0 }]);
  assert.deepStrictEqual(towersOf(game, 2), []);
});

test("snapshot shows sends waiting to go out", () => {
  const game = createGame(players(2));
  sendMonster(game, 1, "goblin");
  assert.strictEqual(laneSnapshot(game, 1).outgoing, 1);
});

test("summary has everyone, with who they send to", () => {
  const summary = gameSummary(createGame(players(3)));
  assert.strictEqual(summary.players.length, 3);
  assert.deepStrictEqual(summary.players.map(p => p.sendsTo), [2, 3, 1]);
});

test("summary skips dead players in the ring", () => {
  const game = createGame(players(3));
  game.lanes.get(2).lane.lives = 0;
  stepGame(game, 0.1);
  const summary = gameSummary(game);
  assert.strictEqual(summary.players[0].sendsTo, 3);
  assert.strictEqual(summary.players[1].alive, false);
  assert.strictEqual(summary.players[1].sendsTo, null);
});

test("own lane is much smaller than sending every lane", () => {
  const game = createGame(players(16), { roundSeconds: 1 });
  for (let i = 0; i < 40; i++) stepGame(game, 0.1);
  const own = JSON.stringify(laneSnapshot(game, 1)).length;
  const all = JSON.stringify(game.players.map(p => laneSnapshot(game, p.userId))).length;
  assert.ok(own * 10 < all, `own ${own} vs all ${all}`);
});

// --- mini-lanes ---
const { compactLane } = require("../src/game/snapshot");

test("compact lane is just id + kind + position for each monster", () => {
  const game = gameWithMonsters();
  const mini = compactLane(game, 1);
  assert.strictEqual(mini.userId, 1);
  assert.strictEqual(mini.monsters.length, game.lanes.get(1).lane.monsters.length);
  const [id, kind, x, y] = mini.monsters[0];
  assert.strictEqual(typeof id, "number");
  assert.strictEqual(typeof kind, "string");
  assert.strictEqual(x, Math.round(x * 10) / 10);
  assert.strictEqual(y, Math.round(y * 10) / 10);
});

test("compact lane is well under half the size of the full lane", () => {
  const game = createGame(players(16), { roundSeconds: 1 });
  for (let i = 0; i < 40; i++) stepGame(game, 0.1);
  const mini = JSON.stringify(compactLane(game, 1)).length;
  const full = JSON.stringify(laneSnapshot(game, 1)).length;
  assert.ok(mini < full * 0.4, `mini ${mini} vs full ${full}`);
});
