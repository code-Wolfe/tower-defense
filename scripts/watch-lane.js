// shows one lane in the terminal: monsters walking, towers shooting
// like drawGrid in the v3/v4 examples. run with: node scripts/watch-lane.js
const { LANE, parseMap } = require("../src/game/map");
const { createMovement } = require("../src/game/movement");
const { createLane, placeTower, spawnMonster, stepLane } = require("../src/game/lane");

const map = parseMap(LANE);
const lane = createLane(map, createMovement(map), { gold: 400 });

const TICK_MS = 100; // 10 updates a second, same as the real game loop will be

const LETTERS = { goblin: "g", orc: "o", troll: "T" };
const TOWER_LETTERS = { arrow: "A", cannon: "C" };

// some towers along the path (try moving them around)
placeTower(lane, "arrow", 2, 2);
placeTower(lane, "arrow", 6, 0);
placeTower(lane, "cannon", 4, 5);
placeTower(lane, "arrow", 6, 8);

// who spawns when (in seconds)
const schedule = [
  { at: 0, kind: "goblin" },
  { at: 1, kind: "goblin" },
  { at: 2, kind: "orc" },
  { at: 3, kind: "troll" },
  { at: 4, kind: "goblin" },
  { at: 4.5, kind: "goblin" },
  { at: 5, kind: "goblin" },
  { at: 6, kind: "orc" },
];

let time = 0;
let kills = 0;
let leaks = 0;
const recent = []; // last few things that happened

function draw(shotAt) {
  // start from the map, path drawn as spaces so the monsters stand out
  const grid = map.rows.map(row => [...row].map(ch => (ch === "+" ? " " : ch)));

  for (const t of lane.towers) {
    // lowercase means it fired this tick
    const letter = TOWER_LETTERS[t.type];
    grid[t.y][t.x] = shotAt.has(t.id) ? letter.toLowerCase() : letter;
  }
  for (const m of lane.monsters) {
    const { x, y } = lane.movement.positionOf(m);
    grid[Math.round(y)][Math.round(x)] = LETTERS[m.kind];
  }

  console.clear();
  console.log(grid.map(row => row.join(" ")).join("\n"));
  console.log(`\ntime ${time.toFixed(1)}s   gold ${lane.gold}   lives ${lane.lives}   kills ${kills}   leaks ${leaks}`);
  for (const m of lane.monsters) {
    console.log(`  ${m.kind.padEnd(6)} hp ${String(m.hp).padStart(3)}/${m.maxHp}   ${lane.movement.distanceToExit(m).toFixed(1)} tiles left`);
  }
  console.log("");
  for (const line of recent) console.log(`  ${line}`);
}

const timer = setInterval(() => {
  const dt = TICK_MS / 1000;
  time += dt;

  while (schedule.length && schedule[0].at <= time) {
    spawnMonster(lane, schedule.shift().kind);
  }

  const events = stepLane(lane, dt);
  const shotAt = new Set();
  for (const e of events) {
    if (e.type === "shot") shotAt.add(e.tower);
    if (e.type === "kill") { kills++; recent.unshift(`${time.toFixed(1)}s killed: ${e.kind} (+${e.bounty} gold)`); }
    if (e.type === "leak") { leaks++; recent.unshift(`${time.toFixed(1)}s got through: ${e.kind} (-1 life)`); }
  }
  recent.length = Math.min(recent.length, 5);

  draw(shotAt);

  if (!schedule.length && !lane.monsters.length) {
    clearInterval(timer);
    console.log(`\ndone: ${kills} killed, ${leaks} got through`);
  }
}, TICK_MS);
