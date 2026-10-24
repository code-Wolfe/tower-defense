// tests for towers + combat on a lane. run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { parseMap } = require("../src/game/map");
const { createMovement } = require("../src/game/movement");
const { createLane, placeTower, spawnMonster, stepLane, GameError } = require("../src/game/lane");
const { TOWERS } = require("../src/game/towers");
const { MONSTERS } = require("../src/game/monsters");

// straight lane so positions are easy: the path is the top row, x = 0..9
// a tower at (x, 1) is right under path tile (x, 0)
const STRAIGHT = [
  "S++++++++E",
  "..........",
];

function newLane(opts) {
  const map = parseMap(STRAIGHT);
  return createLane(map, createMovement(map), opts);
}

// monster that stands still at a spot, so only the towers matter
function parkedMonster(lane, kind, progress, hp) {
  const m = spawnMonster(lane, kind);
  m.speed = 0;
  m.progress = progress;
  if (hp !== undefined) m.hp = hp;
  return m;
}

// run the lane for some seconds in 0.1s ticks, return all the events
function run(lane, seconds) {
  const events = [];
  for (let i = 0; i < Math.round(seconds * 10); i++) events.push(...stepLane(lane, 0.1));
  return events;
}

const count = (events, type) => events.filter(e => e.type === type).length;

// --- placing towers ---

test("placing a tower costs gold", () => {
  const lane = newLane({ gold: 150 });
  placeTower(lane, "arrow", 2, 1);
  assert.strictEqual(lane.gold, 150 - TOWERS.arrow.cost);
  assert.strictEqual(lane.towers.length, 1);
});

test("can't build on the path", () => {
  const lane = newLane();
  assert.throws(() => placeTower(lane, "arrow", 3, 0), /can't build there/);
});

test("can't build on a tile that already has a tower", () => {
  const lane = newLane();
  placeTower(lane, "arrow", 2, 1);
  assert.throws(() => placeTower(lane, "arrow", 2, 1), /already a tower/);
});

test("can't build without enough gold", () => {
  const lane = newLane({ gold: 40 });
  assert.throws(() => placeTower(lane, "arrow", 2, 1), /not enough gold/);
  assert.strictEqual(lane.gold, 40); // didn't take anything
});

test("bad tower type or tile is rejected", () => {
  const lane = newLane();
  assert.throws(() => placeTower(lane, "laser", 2, 1), GameError);
  assert.throws(() => placeTower(lane, "arrow", 2.5, 1), /bad tile/);
  assert.throws(() => placeTower(lane, "arrow", "2", 1), /bad tile/);
});

test("unknown monster is rejected", () => {
  assert.throws(() => spawnMonster(newLane(), "dragon"), /unknown monster/);
});

// --- shooting ---

test("tower shoots a monster in range", () => {
  const lane = newLane();
  placeTower(lane, "arrow", 0, 1);
  const goblin = parkedMonster(lane, "goblin", 0); // at (0,0), 1 tile away
  stepLane(lane, 0.1);
  assert.strictEqual(goblin.hp, MONSTERS.goblin.hp - TOWERS.arrow.damage);
});

test("tower ignores monsters out of range", () => {
  const lane = newLane();
  placeTower(lane, "arrow", 9, 1);
  const goblin = parkedMonster(lane, "goblin", 0); // 9+ tiles away
  run(lane, 2);
  assert.strictEqual(goblin.hp, MONSTERS.goblin.hp);
});

test("fire rate: arrow (2/s) shoots 6 times in 3 seconds", () => {
  const lane = newLane();
  placeTower(lane, "arrow", 0, 1);
  parkedMonster(lane, "troll", 0, 10000); // won't die
  assert.strictEqual(count(run(lane, 3), "shot"), 6);
});

test("fire rate: cannon (0.5/s) shoots 2 times in 3 seconds", () => {
  const lane = newLane();
  placeTower(lane, "cannon", 0, 1);
  parkedMonster(lane, "troll", 0, 10000);
  assert.strictEqual(count(run(lane, 3), "shot"), 2);
});

test("tower shoots whoever is closest to the exit", () => {
  const lane = newLane();
  placeTower(lane, "arrow", 4, 1);
  const behind = parkedMonster(lane, "goblin", 3);
  const ahead = parkedMonster(lane, "goblin", 5);
  stepLane(lane, 0.1);
  assert.strictEqual(ahead.hp, MONSTERS.goblin.hp - TOWERS.arrow.damage);
  assert.strictEqual(behind.hp, MONSTERS.goblin.hp);
});

// --- kills + leaks ---

test("killing a monster removes it and pays its bounty", () => {
  const lane = newLane({ gold: 0 });
  lane.towers.push({ id: 99, type: "arrow", x: 0, y: 1, cooldown: 0 }); // free tower
  parkedMonster(lane, "goblin", 0, 5);
  const events = stepLane(lane, 0.1);
  assert.strictEqual(lane.monsters.length, 0);
  assert.strictEqual(lane.gold, MONSTERS.goblin.bounty);
  assert.strictEqual(count(events, "kill"), 1);
});

test("two towers hitting the same monster only pay out once", () => {
  const lane = newLane({ gold: 0 });
  lane.towers.push({ id: 98, type: "arrow", x: 0, y: 1, cooldown: 0 });
  lane.towers.push({ id: 99, type: "arrow", x: 1, y: 1, cooldown: 0 });
  parkedMonster(lane, "goblin", 0, 5);
  const events = stepLane(lane, 0.1);
  assert.strictEqual(lane.gold, MONSTERS.goblin.bounty);
  assert.strictEqual(count(events, "kill"), 1);
  assert.strictEqual(count(events, "shot"), 1); // second tower doesn't waste a shot
});

test("monster reaching the exit costs a life", () => {
  const lane = newLane({ lives: 20 });
  const goblin = spawnMonster(lane, "goblin");
  goblin.progress = 8.95; // almost at the exit (path is 9 long)
  const events = stepLane(lane, 0.1);
  assert.strictEqual(lane.lives, 19);
  assert.strictEqual(lane.monsters.length, 0);
  assert.strictEqual(count(events, "leak"), 1);
});

test("lives don't go below 0", () => {
  const lane = newLane({ lives: 1 });
  for (let i = 0; i < 3; i++) spawnMonster(lane, "goblin").progress = 8.99;
  stepLane(lane, 0.1);
  assert.strictEqual(lane.lives, 0);
});

test("full run: towers kill a goblin walking past", () => {
  const lane = newLane({ gold: 200 });
  placeTower(lane, "arrow", 3, 1);
  placeTower(lane, "arrow", 6, 1);
  spawnMonster(lane, "goblin");
  run(lane, 5);
  assert.strictEqual(lane.monsters.length, 0);
  assert.strictEqual(lane.lives, 20); // died before getting out
});
