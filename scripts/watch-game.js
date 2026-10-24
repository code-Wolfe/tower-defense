// watch a whole match between 3 bots in the terminal, lanes side by side
// run with: node scripts/watch-game.js          (5x speed)
//           node scripts/watch-game.js --speed 20
const { createGame, buildTower, sendMonster, stepGame } = require("../src/game/game");
const { TOWERS } = require("../src/game/towers");
const { MONSTERS } = require("../src/game/monsters");

const speedArg = process.argv.indexOf("--speed");
const SPEED = speedArg !== -1 ? Number(process.argv[speedArg + 1]) : 5;
const DT = 0.1; // game time per tick, same as the real game loop

const players = [
  { userId: 1, username: "builder", seat: 1, alive: true },  // only builds towers
  { userId: 2, username: "spammer", seat: 2, alive: true },  // only sends goblins
  { userId: 3, username: "mixed", seat: 3, alive: true },    // builds, then sends trolls
];
const game = createGame(players);
const { map } = game;

const LETTERS = { goblin: "g", orc: "o", troll: "T" };
const TOWER_LETTERS = { arrow: "A", cannon: "C" };

// tower spots ranked by how much path is in range (best first)
const spots = [];
for (let y = 0; y < map.height; y++) {
  for (let x = 0; x < map.width; x++) {
    if (!map.isBuildable(x, y)) continue;
    const pathInRange = map.path.filter(p => Math.hypot(p.x - x, p.y - y) <= TOWERS.arrow.range).length;
    spots.push({ x, y, pathInRange });
  }
}
spots.sort((a, b) => b.pathInRange - a.pathInRange);

function tryBuild(userId, type) {
  const lane = game.lanes.get(userId).lane;
  const spot = spots.find(s => !lane.towers.some(t => t.x === s.x && t.y === s.y));
  if (!spot || lane.gold < TOWERS[type].cost) return false;
  buildTower(game, userId, type, spot.x, spot.y);
  return true;
}

function trySend(userId, kind) {
  if (game.lanes.get(userId).lane.gold < MONSTERS[kind].sendCost) return false;
  sendMonster(game, userId, kind);
  return true;
}

// what each bot does every tick
function botMoves() {
  for (const p of players) {
    if (!p.alive) continue;
    const lane = game.lanes.get(p.userId).lane;
    if (p.username === "builder") {
      tryBuild(p.userId, lane.towers.length % 3 === 2 ? "cannon" : "arrow");
    } else if (p.username === "spammer") {
      trySend(p.userId, "goblin");
    } else if (lane.towers.length < 5) {
      tryBuild(p.userId, "arrow");
    } else {
      trySend(p.userId, "troll") || tryBuild(p.userId, "cannon");
    }
  }
}

const log = [];

function drawLane(p) {
  const lane = game.lanes.get(p.userId).lane;
  const grid = map.rows.map(row => [...row].map(ch => (ch === "+" ? " " : ch)));
  for (const t of lane.towers) grid[t.y][t.x] = TOWER_LETTERS[t.type];
  for (const m of lane.monsters) {
    const { x, y } = lane.movement.positionOf(m);
    grid[Math.round(y)][Math.round(x)] = LETTERS[m.kind];
  }
  return grid.map(row => row.join(" "));
}

function draw() {
  const lanes = players.map(drawLane);
  const width = lanes[0][0].length;
  const pad = s => s.padEnd(width);

  console.clear();
  console.log(players.map(p => pad(`${p.seat}. ${p.username}${p.alive ? "" : " (OUT)"}`)).join("   "));
  for (let row = 0; row < map.height; row++) {
    console.log(lanes.map(l => l[row]).join("   "));
  }
  console.log(players.map(p => {
    const entry = game.lanes.get(p.userId);
    return pad(`lives ${entry.lane.lives}`);
  }).join("   "));
  console.log(players.map(p => {
    const entry = game.lanes.get(p.userId);
    return pad(`gold ${entry.lane.gold} +${entry.income}`);
  }).join("   "));

  console.log(`\nround ${game.round}   next round in ${game.clock.toFixed(1)}s   (ring: 1 -> 2 -> 3 -> 1)`);
  for (const line of log.slice(0, 6)) console.log(`  ${line}`);
}

const name = id => players.find(p => p.userId === id).username;

const timer = setInterval(() => {
  botMoves();
  for (const e of stepGame(game, DT)) {
    if (e.type === "round") log.unshift(`round ${e.round} started`);
    if (e.type === "delivered") log.unshift(`${name(e.from)} -> ${name(e.to)}: ${e.monsters.length} sent monsters`);
    if (e.type === "eliminated") log.unshift(`${name(e.userId)} is OUT`);
  }
  draw();

  if (game.status === "over") {
    clearInterval(timer);
    console.log(`\nGAME OVER after ${game.round} rounds, winner: ${game.winner ? name(game.winner) : "nobody"}`);
  }
}, 100 / SPEED);
