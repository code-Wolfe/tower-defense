// tests for the lobby + ring rules. run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { createLobbyManager, LobbyError, MAX_PLAYERS } = require("../src/lobbies");

// fake users, the real ones come from the db
const user = (id, username = `user${id}`) => ({ id, username });

// makes a lobby with n players already joined (user 1 is the host)
function lobbyWith(n) {
  const m = createLobbyManager();
  const lobby = m.createLobby(user(1), "test");
  for (let i = 2; i <= n; i++) m.joinLobby(user(i), lobby.id);
  return { m, lobby };
}

// start a game with everyone ready
function startedLobby(n) {
  const { m, lobby } = lobbyWith(n);
  for (let i = 2; i <= n; i++) m.setReady(i, true);
  m.startGame(1);
  return { m, lobby };
}

const seats = lobby => lobby.players.map(p => `${p.seat}:${p.username}`);

// --- creating + joining ---

test("creator is the host in seat 1", () => {
  const { lobby } = lobbyWith(1);
  assert.strictEqual(lobby.hostId, 1);
  assert.deepStrictEqual(seats(lobby), ["1:user1"]);
});

test("players get seats in join order", () => {
  const { lobby } = lobbyWith(3);
  assert.deepStrictEqual(seats(lobby), ["1:user1", "2:user2", "3:user3"]);
});

test("lobby gets a default name", () => {
  const m = createLobbyManager();
  assert.strictEqual(m.createLobby(user(1, "max"), "").name, "max's lobby");
});

test("can't be in two lobbies", () => {
  const { m } = lobbyWith(2);
  const other = m.createLobby(user(9), "other");
  assert.throws(() => m.joinLobby(user(2), other.id), LobbyError);
  assert.throws(() => m.createLobby(user(2), "again"), LobbyError);
});

test(`lobby is capped at ${MAX_PLAYERS}`, () => {
  const { m, lobby } = lobbyWith(MAX_PLAYERS);
  assert.throws(() => m.joinLobby(user(99), lobby.id), /full/);
});

test("joining a missing lobby fails", () => {
  const m = createLobbyManager();
  assert.throws(() => m.joinLobby(user(1), 123), /not found/);
});

// --- leaving ---

test("leaving before the game renumbers seats", () => {
  const { m, lobby } = lobbyWith(4);
  m.leaveLobby(2);
  assert.deepStrictEqual(seats(lobby), ["1:user1", "2:user3", "3:user4"]);
});

test("host leaving passes host to the next player", () => {
  const { m, lobby } = lobbyWith(3);
  m.leaveLobby(1);
  assert.strictEqual(lobby.hostId, 2);
});

test("last player leaving deletes the lobby", () => {
  const { m, lobby } = lobbyWith(1);
  assert.strictEqual(m.leaveLobby(1).deleted, true);
  assert.throws(() => m.getLobby(lobby.id), /not found/);
  assert.deepStrictEqual(m.listLobbies(), []);
});

test("after leaving you can join something else", () => {
  const { m, lobby } = lobbyWith(2);
  m.leaveLobby(2);
  m.joinLobby(user(2), lobby.id);
  assert.strictEqual(m.lobbyOf(2), lobby);
});

// --- ready + start ---

test("can't start unless everyone else is ready", () => {
  const { m } = lobbyWith(3);
  m.setReady(2, true);
  assert.throws(() => m.startGame(1), /not ready: user3/);
});

test("only the host can start", () => {
  const { m } = lobbyWith(2);
  m.setReady(2, true);
  assert.throws(() => m.startGame(2), /only the host/);
});

test("need at least 2 players to start", () => {
  const { m } = lobbyWith(1);
  assert.throws(() => m.startGame(1), /at least 2/);
});

test("host starts when everyone is ready", () => {
  const { lobby } = startedLobby(3);
  assert.strictEqual(lobby.status, "playing");
});

test("can't join after the game starts, but can spectate", () => {
  const { m, lobby } = startedLobby(2);
  assert.throws(() => m.joinLobby(user(9), lobby.id), /already started/);
  m.spectate(user(9), lobby.id);
  assert.deepStrictEqual(m.membersOf(lobby).sort(), [1, 2, 9]);
});

test("leaving during the game keeps seats locked", () => {
  const { m, lobby } = startedLobby(4);
  m.leaveLobby(2);
  assert.deepStrictEqual(seats(lobby), ["1:user1", "2:user2", "3:user3", "4:user4"]);
  assert.strictEqual(lobby.players[1].alive, false);
});

// --- the ring ---

test("ring: everyone sends to the next seat, last wraps to first", () => {
  const { m, lobby } = startedLobby(4);
  assert.strictEqual(m.nextPlayer(lobby, 1).userId, 2);
  assert.strictEqual(m.nextPlayer(lobby, 2).userId, 3);
  assert.strictEqual(m.nextPlayer(lobby, 3).userId, 4);
  assert.strictEqual(m.nextPlayer(lobby, 4).userId, 1);
});

test("ring: you receive from the seat before you", () => {
  const { m, lobby } = startedLobby(4);
  assert.strictEqual(m.prevPlayer(lobby, 1).userId, 4);
  assert.strictEqual(m.prevPlayer(lobby, 3).userId, 2);
});

test("ring: eliminated players get skipped", () => {
  const { m, lobby } = startedLobby(4);
  m.eliminate(lobby, 3);
  assert.strictEqual(m.nextPlayer(lobby, 2).userId, 4); // 2 now sends to 4
  assert.strictEqual(m.prevPlayer(lobby, 4).userId, 2); // 4 now gets from 2
});

test("ring: skipping works across the wrap too", () => {
  const { m, lobby } = startedLobby(4);
  m.eliminate(lobby, 1);
  assert.strictEqual(m.nextPlayer(lobby, 4).userId, 2);
});

test("ring: players who left mid-game get skipped", () => {
  const { m, lobby } = startedLobby(3);
  m.leaveLobby(2);
  assert.strictEqual(m.nextPlayer(lobby, 1).userId, 3);
});

test("ring: 2 players just send to each other", () => {
  const { m, lobby } = startedLobby(2);
  assert.strictEqual(m.nextPlayer(lobby, 1).userId, 2);
  assert.strictEqual(m.nextPlayer(lobby, 2).userId, 1);
});

test("ring: last one alive has nobody to send to", () => {
  const { m, lobby } = startedLobby(3);
  m.eliminate(lobby, 2);
  m.eliminate(lobby, 3);
  assert.strictEqual(m.nextPlayer(lobby, 1), null);
});

test(`ring: works with a full ${MAX_PLAYERS} player lobby`, () => {
  const { m, lobby } = startedLobby(MAX_PLAYERS);
  assert.strictEqual(m.nextPlayer(lobby, MAX_PLAYERS).userId, 1);
  assert.strictEqual(m.nextPlayer(lobby, 8).userId, 9);
});

// --- lobby browser ---

test("lobby list shows player counts", () => {
  const { m } = lobbyWith(3);
  const [entry] = m.listLobbies();
  assert.strictEqual(entry.players, 3);
  assert.strictEqual(entry.status, "waiting");
});

// --- after a game ---

test("ending a game puts the lobby back to waiting, everyone unready + alive", () => {
  const { m, lobby } = startedLobby(3);
  m.eliminate(lobby, 2);
  m.endGame(lobby.id);
  assert.strictEqual(lobby.status, "waiting");
  assert.ok(lobby.players.every(p => p.alive && !p.ready));
});

test("ending a game drops people who left mid-game and renumbers", () => {
  const { m, lobby } = startedLobby(4);
  m.leaveLobby(2);
  m.endGame(lobby.id);
  assert.deepStrictEqual(seats(lobby), ["1:user1", "2:user3", "3:user4"]);
});

test("can start another game after one ends", () => {
  const { m, lobby } = startedLobby(2);
  m.endGame(lobby.id);
  m.setReady(2, true);
  m.startGame(1);
  assert.strictEqual(lobby.status, "playing");
});

test("ending a game for a deleted lobby does nothing", () => {
  const { m, lobby } = startedLobby(2);
  m.leaveLobby(1);
  m.leaveLobby(2);
  assert.strictEqual(m.endGame(lobby.id), null);
});
