// tests for the lane map + monster movement. run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { LANE, parseMap } = require("../src/game/map");
const { createMovement } = require("../src/game/movement");

// tiny map so the numbers are easy to check by hand
// path: (0,0) -> (1,0) -> (2,0) -> (2,1), so it's 3 tiles long
const L_SHAPE = [
  "S++",
  "..E",
];

const close = (a, b) => Math.abs(a - b) < 1e-9;

// --- the map ---

test("small map: path goes S -> E in order", () => {
  const map = parseMap(L_SHAPE);
  assert.deepStrictEqual(map.path, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }]);
  assert.deepStrictEqual(map.exit, { x: 2, y: 1 });
});

test("real lane: path starts at S, ends at E", () => {
  const map = parseMap(LANE);
  assert.strictEqual(LANE[map.spawn.y][map.spawn.x], "S");
  assert.strictEqual(LANE[map.exit.y][map.exit.x], "E");
});

test("real lane: every step is to a touching tile (no jumps)", () => {
  const { path } = parseMap(LANE);
  for (let i = 1; i < path.length; i++) {
    const dist = Math.abs(path[i].x - path[i - 1].x) + Math.abs(path[i].y - path[i - 1].y);
    assert.strictEqual(dist, 1, `jump between step ${i - 1} and ${i}`);
  }
});

test("real lane: path uses every + tile", () => {
  const { path } = parseMap(LANE);
  const plusTiles = LANE.join("").split("").filter(ch => ch === "+").length;
  assert.strictEqual(path.length, plusTiles + 2); // + S and E
});

test("can only build on ground, not the path or off the map", () => {
  const map = parseMap(L_SHAPE);
  assert.strictEqual(map.isBuildable(0, 1), true);   // ground
  assert.strictEqual(map.isBuildable(1, 0), false);  // path
  assert.strictEqual(map.isBuildable(0, 0), false);  // spawn
  assert.strictEqual(map.isBuildable(2, 1), false);  // exit
  assert.strictEqual(map.isBuildable(5, 5), false);  // off the map
  assert.strictEqual(map.isBuildable(-1, 0), false);
});

test("broken maps get caught", () => {
  assert.throws(() => parseMap(["S.+", "..E"]), /dead ends/);       // gap
  assert.throws(() => parseMap(["S++", "++E"]), /forks/);           // two ways to go
  assert.throws(() => parseMap(["..+", "..E"]), /no S/);
  assert.throws(() => parseMap(["S++", "E"]), /same width/);
});

// --- movement ---

test("monster starts at the spawn", () => {
  const m = createMovement(parseMap(L_SHAPE));
  assert.deepStrictEqual(m.positionOf({ speed: 1 }), { x: 0, y: 0 });
});

test("speed 2 for 0.5s = 1 tile", () => {
  const m = createMovement(parseMap(L_SHAPE));
  const goblin = { speed: 2 };
  m.advance(goblin, 0.5);
  assert.deepStrictEqual(m.positionOf(goblin), { x: 1, y: 0 });
});

test("halfway between tiles gives a halfway position", () => {
  const m = createMovement(parseMap(L_SHAPE));
  const goblin = { speed: 1 };
  m.advance(goblin, 2.5); // 2.5 tiles: halfway from (2,0) down to (2,1)
  const pos = m.positionOf(goblin);
  assert.ok(close(pos.x, 2) && close(pos.y, 0.5), JSON.stringify(pos));
});

test("lots of small ticks = one big tick", () => {
  const m = createMovement(parseMap(LANE));
  const a = { speed: 1.5 }, b = { speed: 1.5 };
  for (let i = 0; i < 40; i++) m.advance(a, 0.1);
  m.advance(b, 4);
  assert.ok(close(a.progress, b.progress));
});

test("advance returns true only when it reaches the exit", () => {
  const m = createMovement(parseMap(L_SHAPE)); // 3 tiles long
  const goblin = { speed: 1 };
  assert.strictEqual(m.advance(goblin, 2), false);
  assert.strictEqual(m.advance(goblin, 2), true);
  assert.deepStrictEqual(m.positionOf(goblin), { x: 2, y: 1 }); // stops at E, doesn't overshoot
});

test("distanceToExit counts down to 0", () => {
  const m = createMovement(parseMap(L_SHAPE));
  const goblin = { speed: 1 };
  assert.strictEqual(m.distanceToExit(goblin), 3);
  m.advance(goblin, 1);
  assert.strictEqual(m.distanceToExit(goblin), 2);
  m.advance(goblin, 10);
  assert.strictEqual(m.distanceToExit(goblin), 0);
});

test("faster monster ends up closer to the exit", () => {
  const m = createMovement(parseMap(LANE));
  const slow = { speed: 1 }, fast = { speed: 3 };
  m.advance(slow, 2);
  m.advance(fast, 2);
  assert.ok(m.distanceToExit(fast) < m.distanceToExit(slow));
});

test("real lane: monster walks every tile of the path in order", () => {
  const map = parseMap(LANE);
  const m = createMovement(map);
  const goblin = { speed: 1 };
  for (let i = 0; i < map.path.length; i++) {
    assert.deepStrictEqual(m.positionOf(goblin), map.path[i], `step ${i}`);
    m.advance(goblin, 1);
  }
});
