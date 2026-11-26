// runs the live games: one loop for all of them, 10 ticks a second
// decides who gets what message. players get their own lane in detail,
// everyone gets a summary, spectators (and knocked out players) pick a lane to watch
const { createGame, buildTower, sendMonster, stepGame } = require("./game/game");
const { laneSnapshot, compactLane, towersOf, gameSummary } = require("./game/snapshot");
const { GameError } = require("./game/lane");
const { TOWERS } = require("./game/towers");
const { MONSTERS } = require("./game/monsters");

const TICK_MS = 100;
const DT = TICK_MS / 1000;
const STATE_EVERY = 2;    // lane details every 2 ticks = 5 times a second
const SUMMARY_EVERY = 10; // scoreboard once a second (and right away on big events)
const MINI_EVERY = 5;     // everyone else's lanes (small version) twice a second

// events about one lane only go to whoever's looking at that lane
const LANE_EVENTS = ["shot", "kill", "leak"];

// lets the bot test use short rounds: ROUND_SECONDS=2 START_LIVES=3 npm start
function optionsFromEnv() {
  const opts = {};
  if (process.env.ROUND_SECONDS) opts.roundSeconds = Number(process.env.ROUND_SECONDS);
  if (process.env.START_LIVES) opts.startLives = Number(process.env.START_LIVES);
  if (process.env.START_GOLD) opts.startGold = Number(process.env.START_GOLD);
  return opts;
}

// lobbies = the lobby manager, sendToUser(userId, msg), onLobbyChanged(lobby)
function createGameRunner({ lobbies, sendToUser, onLobbyChanged }) {
  const runs = new Map(); // lobbyId -> { lobby, game, ticks, watching, towerVersion, towersSent }
  let timer = null;

  function startGame(lobby) {
    const run = {
      lobby,
      game: createGame(lobby.players, optionsFromEnv()),
      ticks: 0,
      watching: new Map(),     // viewer userId -> the lane they're watching
      towerVersion: new Map(), // lane userId -> goes up every time they build
      towersSent: new Map(),   // "viewer:lane" -> the version they last got
    };
    runs.set(lobby.id, run);
    for (const userId of lobbies.membersOf(lobby)) sendIntro(run, userId);
    if (!timer) timer = setInterval(tick, TICK_MS);
  }

  // the game the user is in, or an error
  function runFor(userId) {
    const lobby = lobbies.lobbyOf(userId);
    const run = lobby && runs.get(lobby.id);
    if (!run) throw new GameError("you're not in a game");
    return run;
  }

  // --- player actions ---

  function build(user, tower, x, y) {
    const run = runFor(user.id);
    buildTower(run.game, user.id, tower, x, y);
    run.towerVersion.set(user.id, (run.towerVersion.get(user.id) || 0) + 1);
    sendLaneState(run, user.id); // show it right away
  }

  function send(user, kind) {
    const run = runFor(user.id);
    sendMonster(run.game, user.id, kind);
    sendLaneState(run, user.id); // gold + income changed
  }

  // spectators and knocked out players choose which lane they see in detail
  function watch(user, laneUserId) {
    const run = runFor(user.id);
    if (!isViewer(run, user.id)) throw new GameError("you're playing, you can only see your own lane");
    if (!run.game.lanes.has(laneUserId)) throw new GameError("no such player");

    run.watching.set(user.id, laneUserId);
    sendLaneState(run, laneUserId, user.id);
  }

  // someone reconnected (or started spectating) mid-game
  function rejoin(userId) {
    const lobby = lobbies.lobbyOf(userId);
    const run = lobby && runs.get(lobby.id);
    if (run) sendIntro(run, userId);
  }

  // --- the loop ---

  function tick() {
    for (const run of runs.values()) {
      const events = stepGame(run.game, DT);
      run.ticks++;

      routeEvents(run, events);

      // knocked out players start watching someone else
      const knockedOut = events.filter(e => e.type === "eliminated");
      for (const e of knockedOut) run.watching.set(e.userId, firstAlive(run));
      if (knockedOut.length) onLobbyChanged(run.lobby); // seats + "you send to" changed

      if (run.ticks % STATE_EVERY === 0) {
        for (const p of run.game.players) if (!p.left) sendLaneState(run, p.userId);
      }

      if (run.ticks % MINI_EVERY === 0) sendMiniLanes(run);

      const bigEvent = events.some(e => ["round", "delivered", "eliminated"].includes(e.type));
      if (bigEvent || run.ticks % SUMMARY_EVERY === 0) sendSummary(run);

      if (run.game.status === "over") finish(run);
    }

    // nothing running, stop the timer
    if (runs.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function finish(run) {
    const { game } = run;
    const winner = game.players.find(p => p.userId === game.winner);
    const msg = {
      type: "game_over",
      rounds: game.round,
      winner: winner ? { userId: winner.userId, username: winner.username } : null,
    };
    for (const userId of lobbies.membersOf(run.lobby)) sendToUser(userId, msg);

    console.log(`GAME OVER lobby ${run.lobby.id} after ${game.round} rounds, winner: ${winner ? winner.username : "nobody"}`);
    runs.delete(run.lobby.id);

    const lobby = lobbies.endGame(run.lobby.id);
    if (lobby) onLobbyChanged(lobby);
  }

  // --- who gets what ---

  // not playing anymore (spectator, knocked out) = watches someone else's lane
  function isViewer(run, userId) {
    const player = run.game.players.find(p => p.userId === userId);
    return !player || !player.alive;
  }

  function firstAlive(run) {
    const p = run.game.players.find(p => p.alive);
    return p ? p.userId : null;
  }

  // everyone looking at a lane: its owner (if still playing) + viewers watching it
  function viewersOfLane(run, laneUserId) {
    const members = new Set(lobbies.membersOf(run.lobby));
    const out = [];
    const owner = run.game.players.find(p => p.userId === laneUserId);
    if (owner && owner.alive && members.has(laneUserId)) out.push(laneUserId);
    for (const [viewer, lane] of run.watching) {
      if (lane === laneUserId && members.has(viewer) && isViewer(run, viewer)) out.push(viewer);
    }
    return out;
  }

  function sendLaneState(run, laneUserId, onlyTo) {
    const base = {
      type: "game_state",
      round: run.game.round,
      clock: Math.round(run.game.clock * 10) / 10, // seconds until the next round
      ...laneSnapshot(run.game, laneUserId),
    };
    const version = run.towerVersion.get(laneUserId) || 0;

    for (const to of onlyTo ? [onlyTo] : viewersOfLane(run, laneUserId)) {
      const msg = { ...base };
      // towers only when they changed since this person last got them
      const key = `${to}:${laneUserId}`;
      if (run.towersSent.get(key) !== version) {
        msg.towers = towersOf(run.game, laneUserId);
        run.towersSent.set(key, version);
      }
      sendToUser(to, msg);
    }
  }

  // the small version of every OTHER lane, so it doesn't feel single player
  function sendMiniLanes(run) {
    const lanes = run.game.players.filter(p => !p.left).map(p => ({
      ...compactLane(run.game, p.userId),
      version: run.towerVersion.get(p.userId) || 0,
    }));

    for (const to of lobbies.membersOf(run.lobby)) {
      const playing = !isViewer(run, to);
      const msg = { type: "game_lanes", lanes: [] };
      for (const { version, ...lane } of lanes) {
        if (playing && lane.userId === to) continue; // you already have your own in detail
        const entry = { ...lane };
        const key = `mini:${to}:${lane.userId}`;
        if (run.towersSent.get(key) !== version) {
          entry.towers = towersOf(run.game, lane.userId).map(({ type, x, y }) => ({ type, x, y }));
          run.towersSent.set(key, version);
        }
        msg.lanes.push(entry);
      }
      sendToUser(to, msg);
    }
  }

  function sendSummary(run) {
    const msg = { type: "game_summary", ...gameSummary(run.game) };
    for (const userId of lobbies.membersOf(run.lobby)) sendToUser(userId, msg);
  }

  // batch each tick's events per person so it's one message, not dozens
  function routeEvents(run, events) {
    if (!events.length) return;
    const everyone = lobbies.membersOf(run.lobby);
    const batches = new Map();
    const add = (userId, e) => {
      if (!batches.has(userId)) batches.set(userId, []);
      batches.get(userId).push(e);
    };

    for (const e of events) {
      const to = LANE_EVENTS.includes(e.type) ? viewersOfLane(run, e.userId) : everyone;
      for (const userId of to) add(userId, e);
    }
    for (const [userId, list] of batches) sendToUser(userId, { type: "game_events", events: list });
  }

  // the map + everything they need to start showing the game
  function sendIntro(run, userId) {
    // they might not have the towers anymore (new socket), so resend them
    for (const key of run.towersSent.keys()) {
      if (key.startsWith(`${userId}:`) || key.startsWith(`mini:${userId}:`)) run.towersSent.delete(key);
    }
    if (isViewer(run, userId) && !run.watching.has(userId)) run.watching.set(userId, firstAlive(run));

    sendToUser(userId, {
      type: "game_started",
      map: run.game.map.rows,
      roundSeconds: run.game.settings.roundSeconds,
      // stats so the page can show prices + ranges (the server still checks everything)
      towerTypes: TOWERS,
      monsterTypes: MONSTERS,
      ...gameSummary(run.game),
    });

    const lane = isViewer(run, userId) ? run.watching.get(userId) : userId;
    if (lane) sendLaneState(run, lane, userId);
  }

  // for tests, so the process can exit
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { startGame, build, send, watch, rejoin, stop };
}

module.exports = { createGameRunner };
