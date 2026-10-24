// one player's lane: their towers, the monsters walking it, gold and lives
// no networking or timers in here, the game loop calls stepLane() every tick

const { MONSTERS } = require("./monsters");
const { TOWERS } = require("./towers");

// thrown when a player tries something that isn't allowed (like building on the path)
class GameError extends Error {}

function createLane(map, movement, { gold = 150, lives = 20, spawnGap = 0.5 } = {}) {
  return {
    map,
    movement,
    gold,
    lives,
    towers: [],   // { id, type, x, y, cooldown }
    monsters: [], // { id, kind, hp, maxHp, speed, bounty, progress }
    queue: [],    // monsters waiting to come out of the spawn, one every spawnGap seconds
    spawnGap,
    spawnCooldown: 0,
    spawnIdle: true,
    nextId: 1,
  };
}

function placeTower(lane, type, x, y) {
  const stats = TOWERS[type];
  if (!stats) throw new GameError(`unknown tower type: ${type}`);
  if (!Number.isInteger(x) || !Number.isInteger(y)) throw new GameError("bad tile");
  if (!lane.map.isBuildable(x, y)) throw new GameError("can't build there");
  if (lane.towers.some(t => t.x === x && t.y === y)) throw new GameError("there's already a tower there");
  if (lane.gold < stats.cost) throw new GameError(`not enough gold (need ${stats.cost})`);

  lane.gold -= stats.cost;
  const tower = { id: lane.nextId++, type, x, y, cooldown: 0, idle: true };
  lane.towers.push(tower);
  return tower;
}

function spawnMonster(lane, kind) {
  const stats = MONSTERS[kind];
  if (!stats) throw new GameError(`unknown monster: ${kind}`);

  const monster = { id: lane.nextId++, kind, hp: stats.hp, maxHp: stats.hp, ...stats, progress: 0 };
  lane.monsters.push(monster);
  return monster;
}

// add monsters to the spawn line (a wave, or stuff someone sent you)
function queueMonsters(lane, kinds) {
  for (const kind of kinds) {
    if (!MONSTERS[kind]) throw new GameError(`unknown monster: ${kind}`);
    lane.queue.push(kind);
  }
}

// runs one tick. returns what happened so the clients can show it
function stepLane(lane, dt) {
  const events = [];
  const { movement } = lane;

  // 1. let the next monster out of the spawn if it's time
  lane.spawnCooldown -= dt;
  if (lane.spawnCooldown <= 1e-9) {
    if (lane.queue.length) {
      spawnMonster(lane, lane.queue.shift());
      // keep the leftover bit of time (unless it was sitting idle) so the gap is
      // the same no matter how long a tick is
      lane.spawnCooldown = (lane.spawnIdle ? 0 : lane.spawnCooldown) + lane.spawnGap;
      lane.spawnIdle = false;
    } else {
      lane.spawnCooldown = 0;
      lane.spawnIdle = true;
    }
  }

  // 2. move everyone. anyone who reaches the exit costs lives (tougher ones cost more)
  lane.monsters = lane.monsters.filter(m => {
    if (!movement.advance(m, dt)) return true;
    lane.lives = Math.max(0, lane.lives - (m.lives || 1));
    events.push({ type: "leak", monster: m.id, kind: m.kind });
    return false;
  });

  // 3. towers shoot
  for (const tower of lane.towers) {
    tower.cooldown -= dt;
    // tiny number instead of 0 because 0.5 - 0.1 - 0.1 ... isn't exactly 0 in js
    if (tower.cooldown > 1e-9) continue;

    const target = pickTarget(lane, tower);
    if (!target) {
      tower.cooldown = 0; // ready to fire as soon as something walks in
      tower.idle = true;
      continue;
    }

    const stats = TOWERS[tower.type];
    target.hp -= stats.damage;
    // keep the leftover bit of time (unless it was sitting idle) so the fire rate
    // is the same no matter how long a tick is
    tower.cooldown = (tower.idle ? 0 : tower.cooldown) + 1 / stats.fireRate;
    tower.idle = false;
    events.push({ type: "shot", tower: tower.id, monster: target.id });

    // it died, pay out once and take it off the lane right away so other
    // towers don't waste shots on it
    if (target.hp <= 0) {
      lane.gold += target.bounty;
      lane.monsters = lane.monsters.filter(m => m !== target);
      events.push({ type: "kill", monster: target.id, kind: target.kind, bounty: target.bounty });
    }
  }

  return events;
}

// the monster in range that's closest to getting out
function pickTarget(lane, tower) {
  const range = TOWERS[tower.type].range;
  let best = null;

  for (const m of lane.monsters) {
    const pos = lane.movement.positionOf(m);
    const dist = Math.hypot(pos.x - tower.x, pos.y - tower.y);
    if (dist > range) continue;
    if (!best || lane.movement.distanceToExit(m) < lane.movement.distanceToExit(best)) best = m;
  }
  return best;
}

module.exports = { createLane, placeTower, spawnMonster, queueMonsters, stepLane, GameError };
