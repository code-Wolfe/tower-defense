// tests for a whole match: rounds, income, sends, eliminations, winning. run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { createGame, buildTower, sendMonster, stepGame } = require("../src/game/game");
const { MONSTERS } = require("../src/game/monsters");
const { TOWERS } = require("../src/game/towers");
const { waveFor } = require("../src/game/waves");
const { SETTINGS } = require("../src/game/settings");

// 10 second rounds so the tests are short
const OPTS = { roundSeconds: 10 };

// players like the lobby makes them, in seat order
function players(n) {
  return Array.from({ length: n }, (_, i) => ({ userId: i + 1, username: `p${i + 1}`, seat: i + 1, alive: true }));
}

function newGame(n) {
  return createGame(players(n), OPTS);
}

// run for some seconds in 0.1s ticks, return all the events
function run(game, seconds) {
  const events = [];
  for (let i = 0; i < Math.round(seconds * 10); i++) events.push(...stepGame(game, 0.1));
  return events;
}

const lane = (game, userId) => game.lanes.get(userId).lane;
// every monster headed down a lane, spawned or still waiting
const monstersIn = (game, userId) => lane(game, userId).queue.length + lane(game, userId).monsters.length;

// --- setup + rounds ---

test("everyone starts with the same gold, income and lives", () => {
  const game = newGame(3);
  for (const id of [1, 2, 3]) {
    assert.strictEqual(lane(game, id).gold, SETTINGS.startGold);
    assert.strictEqual(lane(game, id).lives, SETTINGS.startLives);
    assert.strictEqual(game.lanes.get(id).income, SETTINGS.startIncome);
  }
});

test("nothing spawns before the first round (time to build)", () => {
  const game = newGame(2);
  run(game, 9.9);
  assert.strictEqual(game.round, 0);
  assert.strictEqual(monstersIn(game, 1), 0);
});

test("first round pays income and sends in wave 1", () => {
  const game = newGame(2);
  const events = run(game, 10);
  assert.strictEqual(game.round, 1);
  assert.ok(events.some(e => e.type === "round" && e.round === 1));
  assert.strictEqual(lane(game, 1).gold, SETTINGS.startGold + SETTINGS.startIncome);
  assert.strictEqual(monstersIn(game, 1), waveFor(1).length);
});

test("a round happens every roundSeconds, ready or not", () => {
  const game = newGame(2);
  run(game, 30);
  assert.strictEqual(game.round, 3);
});

test("waves get bigger and tougher", () => {
  assert.ok(waveFor(10).length > waveFor(1).length);
  assert.ok(!waveFor(1).includes("troll"));
  assert.ok(waveFor(5).includes("troll"));
});

// --- towers ---

test("building a tower through the game costs gold", () => {
  const game = newGame(2);
  buildTower(game, 1, "arrow", 0, 0);
  assert.strictEqual(lane(game, 1).gold, SETTINGS.startGold - TOWERS.arrow.cost);
});

// --- sending ---

test("sending costs gold and raises your income", () => {
  const game = newGame(2);
  sendMonster(game, 1, "goblin");
  assert.strictEqual(lane(game, 1).gold, SETTINGS.startGold - MONSTERS.goblin.sendCost);
  assert.strictEqual(game.lanes.get(1).income, SETTINGS.startIncome + MONSTERS.goblin.income);
});

test("the extra income gets paid at the next round", () => {
  const game = newGame(2);
  sendMonster(game, 1, "goblin");
  run(game, 10);
  assert.strictEqual(lane(game, 1).gold,
    SETTINGS.startGold - MONSTERS.goblin.sendCost + SETTINGS.startIncome + MONSTERS.goblin.income);
});

test("can't send without enough gold, or an unknown monster", () => {
  const game = newGame(2);
  lane(game, 1).gold = 5;
  assert.throws(() => sendMonster(game, 1, "goblin"), /not enough gold/);
  assert.throws(() => sendMonster(game, 1, "dragon"), /unknown monster/);
  assert.throws(() => sendMonster(game, 99, "goblin"), /not in this game/);
});

test("sent monsters show up at the next round, only in the next player's lane", () => {
  const game = newGame(3);
  sendMonster(game, 1, "goblin");
  sendMonster(game, 1, "goblin");
  assert.strictEqual(monstersIn(game, 2), 0); // not delivered yet

  const events = run(game, 10);
  const wave = waveFor(1).length;
  assert.strictEqual(monstersIn(game, 2), wave + 2); // p2 got the wave + 2 goblins
  assert.strictEqual(monstersIn(game, 3), wave);     // p3 just got the wave
  assert.strictEqual(monstersIn(game, 1), wave);
  assert.ok(events.some(e => e.type === "delivered" && e.from === 1 && e.to === 2));
});

test("last seat's sends wrap around to seat 1", () => {
  const game = newGame(3);
  sendMonster(game, 3, "orc");
  run(game, 10);
  assert.strictEqual(monstersIn(game, 1), waveFor(1).length + 1);
});

test("if your target dies before the round, it goes to the next player instead", () => {
  const game = newGame(3);
  sendMonster(game, 1, "goblin");
  lane(game, 2).lives = 0;
  stepGame(game, 0.1); // p2 gets eliminated
  run(game, 10);
  assert.strictEqual(monstersIn(game, 3), waveFor(1).length + 1);
});

// --- elimination + winning ---

test("running out of lives knocks you out", () => {
  const game = newGame(3);
  lane(game, 2).lives = 0;
  const events = stepGame(game, 0.1);
  assert.ok(events.some(e => e.type === "eliminated" && e.userId === 2));
  assert.strictEqual(game.players[1].alive, false);
  assert.throws(() => sendMonster(game, 2, "goblin"), /you're out/);
  assert.throws(() => buildTower(game, 2, "arrow", 0, 0), /you're out/);
});

test("knocked out players' lanes stop and their sends are dropped", () => {
  const game = newGame(3);
  sendMonster(game, 2, "goblin");
  lane(game, 2).lives = 0;
  stepGame(game, 0.1);
  const events = run(game, 10);
  assert.ok(!events.some(e => e.type === "delivered" && e.from === 2));
  assert.strictEqual(monstersIn(game, 2), 0); // dead lanes don't get new waves
  assert.strictEqual(monstersIn(game, 3), waveFor(1).length);
});

test("last one standing wins", () => {
  const game = newGame(2);
  lane(game, 2).lives = 0;
  const events = stepGame(game, 0.1);
  assert.strictEqual(game.status, "over");
  assert.strictEqual(game.winner, 1);
  assert.ok(events.some(e => e.type === "game_over" && e.winner === 1));
  assert.deepStrictEqual(stepGame(game, 0.1), []); // nothing happens after
});

test("leaving the game counts as being out", () => {
  const game = newGame(2);
  game.players[0].alive = false; // what the lobby does when someone leaves
  stepGame(game, 0.1);
  assert.strictEqual(game.winner, 2);
});

test("if the last two die on the same tick, nobody wins", () => {
  const game = newGame(2);
  lane(game, 1).lives = 0;
  lane(game, 2).lives = 0;
  stepGame(game, 0.1);
  assert.strictEqual(game.status, "over");
  assert.strictEqual(game.winner, null);
});

test("with no towers, everyone eventually loses (the game ends)", () => {
  const game = newGame(3);
  run(game, 300);
  assert.strictEqual(game.status, "over");
});
