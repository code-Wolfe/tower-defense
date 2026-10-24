// a whole match: every player's lane, the round clock, income, sends, the winner
// no networking or timers in here either, the game loop calls stepGame() every tick
//
// every round (roundSeconds):
//   - everyone alive gets their income
//   - everyone's next wave spawns, plus whatever the player before them sent
// sends can happen anytime, they wait and get delivered at the next round

const { parseMap, LANE } = require("./map");
const { createMovement } = require("./movement");
const { createLane, placeTower, queueMonsters, stepLane, GameError } = require("./lane");
const { MONSTERS } = require("./monsters");
const { waveFor } = require("./waves");
const { nextAlive } = require("./ring");
const { SETTINGS } = require("./settings");

// players = the lobby's player list in seat order ({ userId, username, seat, alive })
// we use the same objects so "alive" stays in sync with the lobby
function createGame(players, options = {}) {
  const settings = { ...SETTINGS, ...options };
  const map = parseMap(options.map || LANE);
  const movement = createMovement(map); // same layout for everyone, so one is enough

  const lanes = new Map();
  for (const p of players) {
    lanes.set(p.userId, {
      lane: createLane(map, movement, {
        gold: settings.startGold,
        lives: settings.startLives,
        spawnGap: settings.spawnGap,
      }),
      income: settings.startIncome,
      outgoing: [], // monsters this player sent, delivered next round
    });
  }

  return {
    settings,
    map,
    players,
    lanes,
    round: 0,
    // first wave comes after one round, so people get time to build
    clock: settings.roundSeconds,
    status: "playing", // "playing" or "over"
    winner: null,
  };
}

function getLane(game, userId) {
  const entry = game.lanes.get(userId);
  const player = game.players.find(p => p.userId === userId);
  if (!entry || !player) throw new GameError("you're not in this game");
  if (game.status !== "playing") throw new GameError("game is over");
  if (!player.alive) throw new GameError("you're out");
  return entry;
}

function buildTower(game, userId, type, x, y) {
  return placeTower(getLane(game, userId).lane, type, x, y);
}

// costs gold now, raises your income now, monsters show up next round
function sendMonster(game, userId, kind) {
  const entry = getLane(game, userId);
  const stats = MONSTERS[kind];
  if (!stats) throw new GameError(`unknown monster: ${kind}`);
  if (entry.lane.gold < stats.sendCost) throw new GameError(`not enough gold (need ${stats.sendCost})`);

  entry.lane.gold -= stats.sendCost;
  entry.income += stats.income;
  entry.outgoing.push(kind);
}

// runs one tick of the whole game, returns what happened
function stepGame(game, dt) {
  if (game.status !== "playing") return [];
  const events = [];

  // round clock
  game.clock -= dt;
  if (game.clock <= 1e-9) {
    startRound(game, events);
    game.clock += game.settings.roundSeconds;
  }

  // every alive lane runs
  for (const p of alivePlayers(game)) {
    for (const e of stepLane(game.lanes.get(p.userId).lane, dt)) {
      events.push({ ...e, userId: p.userId });
    }
  }

  // anyone out of lives is out
  for (const p of alivePlayers(game)) {
    if (game.lanes.get(p.userId).lane.lives <= 0) eliminate(game, p, events);
  }

  checkForWinner(game, events);
  return events;
}

function startRound(game, events) {
  game.round++;
  const alive = alivePlayers(game);

  for (const p of alive) {
    const entry = game.lanes.get(p.userId);
    entry.lane.gold += entry.income;
    queueMonsters(entry.lane, waveFor(game.round));
  }

  // deliver sends. the target is whoever is next in the ring RIGHT NOW, so if
  // the person you were sending to died, it goes to the next one instead
  for (const p of alive) {
    const entry = game.lanes.get(p.userId);
    if (!entry.outgoing.length) continue;

    const target = nextAlive(game.players, p.userId);
    if (target) {
      queueMonsters(game.lanes.get(target.userId).lane, entry.outgoing);
      events.push({ type: "delivered", from: p.userId, to: target.userId, monsters: entry.outgoing });
    }
    entry.outgoing = [];
  }

  events.push({ type: "round", round: game.round });
}

function eliminate(game, player, events) {
  player.alive = false;
  game.lanes.get(player.userId).outgoing = [];
  events.push({ type: "eliminated", userId: player.userId });
}

function checkForWinner(game, events) {
  const alive = alivePlayers(game);
  if (alive.length > 1) return;

  game.status = "over";
  // if the last two died on the same tick there's no winner
  game.winner = alive[0] ? alive[0].userId : null;
  events.push({ type: "game_over", winner: game.winner });
}

// players can also stop being alive by leaving the lobby, the lobby sets alive = false
function alivePlayers(game) {
  return game.players.filter(p => p.alive);
}

module.exports = { createGame, buildTower, sendMonster, stepGame };
