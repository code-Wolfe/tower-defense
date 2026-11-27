// turns the game into the small messages we send to clients
// a player only gets their OWN lane in detail, everyone else is just a summary
const { nextAlive } = require("./ring");

// 2 decimal places is plenty for drawing and keeps the messages small
const r2 = n => Math.round(n * 100) / 100;

// one lane in detail (the moving stuff only, towers are sent separately)
function laneSnapshot(game, userId) {
  const entry = game.lanes.get(userId);
  const { lane } = entry;
  return {
    userId,
    gold: lane.gold,
    income: entry.income,
    lives: lane.lives,
    queued: lane.queue.length,      // monsters still waiting at the spawn
    outgoing: entry.outgoing.length, // monsters you sent that go out next round
    monsters: lane.monsters.map(m => {
      const { x, y } = lane.movement.positionOf(m);
      return { id: m.id, kind: m.kind, hp: m.hp, maxHp: m.maxHp, x: r2(x), y: r2(y) };
    }),
  };
}

// tiny version of a lane for the mini-lanes (other players' lanes while you play)
// just what's needed to draw it small: kind + position, 1 decimal is plenty
const r1 = n => Math.round(n * 10) / 10;
function compactLane(game, userId) {
  const { lane } = game.lanes.get(userId);
  return {
    userId,
    monsters: lane.monsters.map(m => {
      const { x, y } = lane.movement.positionOf(m);
      return [m.id, m.kind, r1(x), r1(y)]; // id so the page can glide it between updates
    }),
  };
}

// towers only change when someone builds, so these get sent only when they change
function towersOf(game, userId) {
  return game.lanes.get(userId).lane.towers.map(({ id, type, x, y }) => ({ id, type, x, y }));
}

// everyone's numbers, for the scoreboard
function gameSummary(game) {
  return {
    round: game.round,
    clock: r2(game.clock), // seconds until the next round
    players: game.players.map(p => {
      const entry = game.lanes.get(p.userId);
      const next = p.alive ? nextAlive(game.players, p.userId) : null;
      return {
        userId: p.userId,
        username: p.username,
        seat: p.seat,
        alive: p.alive,
        left: !!p.left,
        lives: entry.lane.lives,
        gold: entry.lane.gold,
        income: entry.income,
        sendsTo: next ? next.userId : null,
      };
    }),
  };
}

module.exports = { laneSnapshot, compactLane, towersOf, gameSummary };
