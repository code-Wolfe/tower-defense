// lobby + ring logic. no websocket stuff in here so it can be unit tested
// everything lives in memory, lobbies go away when the server restarts

const MAX_PLAYERS = 16;
const MIN_PLAYERS = 2;

// thrown when someone tries to do something they're not allowed to
// websocket.js catches these and sends the message back to the client
class LobbyError extends Error {}

// makes a fresh set of lobbies. the server uses one, the tests make their own
function createLobbyManager() {
  const lobbies = new Map();    // lobbyId -> lobby
  const userLobby = new Map();  // userId -> lobbyId, so we know where everyone is
  let nextLobbyId = 1;

  function getLobby(lobbyId) {
    const lobby = lobbies.get(Number(lobbyId));
    if (!lobby) throw new LobbyError("lobby not found");
    return lobby;
  }

  // the lobby a user is in (as a player or spectator), or null
  function lobbyOf(userId) {
    const id = userLobby.get(userId);
    return id ? lobbies.get(id) : null;
  }

  function mustNotBeInLobby(user) {
    if (userLobby.has(user.id)) throw new LobbyError("you're already in a lobby");
  }

  function findPlayer(lobby, userId) {
    return lobby.players.find(p => p.userId === userId);
  }

  // seats are always 1..N with no gaps (only used before the game starts)
  function renumberSeats(lobby) {
    lobby.players.forEach((p, i) => { p.seat = i + 1; });
  }

  function addPlayer(lobby, user) {
    lobby.players.push({
      userId: user.id,
      username: user.username,
      seat: lobby.players.length + 1,
      ready: false,
      alive: true
    });
    userLobby.set(user.id, lobby.id);
  }

  function createLobby(user, name) {
    mustNotBeInLobby(user);

    name = String(name || "").trim().slice(0, 30) || `${user.username}'s lobby`;
    const lobby = {
      id: nextLobbyId++,
      name,
      hostId: user.id,
      status: "waiting", // "waiting" or "playing"
      players: [],
      spectators: []     // { userId, username }
    };
    lobbies.set(lobby.id, lobby);
    addPlayer(lobby, user);
    return lobby;
  }

  function joinLobby(user, lobbyId) {
    mustNotBeInLobby(user);
    const lobby = getLobby(lobbyId);

    if (lobby.status !== "waiting") throw new LobbyError("game already started, you can spectate");
    if (lobby.players.length >= MAX_PLAYERS) throw new LobbyError("lobby is full");

    addPlayer(lobby, user);
    return lobby;
  }

  // watch a lobby without a seat, works even if the game started
  function spectate(user, lobbyId) {
    mustNotBeInLobby(user);
    const lobby = getLobby(lobbyId);

    lobby.spectators.push({ userId: user.id, username: user.username });
    userLobby.set(user.id, lobby.id);
    return lobby;
  }

  // returns the lobby they left (or null), and whether it got deleted
  function leaveLobby(userId) {
    const lobby = lobbyOf(userId);
    if (!lobby) return { lobby: null, deleted: false };
    userLobby.delete(userId);

    // spectators can just go
    if (lobby.spectators.some(s => s.userId === userId)) {
      lobby.spectators = lobby.spectators.filter(s => s.userId !== userId);
      return { lobby, deleted: false };
    }

    if (lobby.status === "waiting") {
      // before the game: take them out and close the gap in the seats
      lobby.players = lobby.players.filter(p => p.userId !== userId);
      renumberSeats(lobby);
    } else {
      // during the game: seats are locked, so they stay in the list as dead
      // and the ring just skips them
      findPlayer(lobby, userId).alive = false;
      findPlayer(lobby, userId).left = true;
    }

    // delete the lobby once no players are left in it
    const remaining = lobby.players.filter(p => !p.left);
    if (remaining.length === 0) {
      for (const s of lobby.spectators) userLobby.delete(s.userId);
      lobbies.delete(lobby.id);
      return { lobby, deleted: true };
    }

    // host left, so the next player becomes host
    if (lobby.hostId === userId) lobby.hostId = remaining[0].userId;

    return { lobby, deleted: false };
  }

  function setReady(userId, ready) {
    const lobby = lobbyOf(userId);
    const player = lobby && findPlayer(lobby, userId);
    if (!player) throw new LobbyError("you're not a player in a lobby");
    if (lobby.status !== "waiting") throw new LobbyError("game already started");

    player.ready = !!ready;
    return lobby;
  }

  // host presses start, everyone else has to be ready
  function startGame(userId) {
    const lobby = lobbyOf(userId);
    if (!lobby) throw new LobbyError("you're not in a lobby");
    if (lobby.hostId !== userId) throw new LobbyError("only the host can start");
    if (lobby.status !== "waiting") throw new LobbyError("game already started");
    if (lobby.players.length < MIN_PLAYERS) throw new LobbyError(`need at least ${MIN_PLAYERS} players`);

    const notReady = lobby.players.filter(p => p.userId !== lobby.hostId && !p.ready);
    if (notReady.length) {
      throw new LobbyError(`not ready: ${notReady.map(p => p.username).join(", ")}`);
    }

    lobby.status = "playing";
    return lobby;
  }

  // for later when the game knocks someone out
  function eliminate(lobby, userId) {
    const player = findPlayer(lobby, userId);
    if (player) player.alive = false;
  }

  // --- the ring ---
  // players are always in seat order, so "after me" = the next alive player in
  // the list, wrapping around to the start. returns null if nobody else is alive

  function nextPlayer(lobby, userId) {
    return stepAround(lobby, userId, +1);
  }

  function prevPlayer(lobby, userId) {
    return stepAround(lobby, userId, -1);
  }

  function stepAround(lobby, userId, direction) {
    const players = lobby.players;
    const start = players.findIndex(p => p.userId === userId);
    if (start === -1) return null;

    const n = players.length;
    for (let step = 1; step < n; step++) {
      // wraps around both ways, the + n stops it going negative going backwards
      const i = (((start + step * direction) % n) + n) % n;
      if (players[i].alive) return players[i];
    }
    return null;
  }

  // who does this player's monster go to? the client never picks, we do
  function monsterTarget(userId) {
    const lobby = lobbyOf(userId);
    const player = lobby && findPlayer(lobby, userId);
    if (!player) throw new LobbyError("you're not a player in a lobby");
    if (lobby.status !== "playing") throw new LobbyError("game hasn't started");
    if (!player.alive) throw new LobbyError("you're out");

    const target = nextPlayer(lobby, userId);
    if (!target) throw new LobbyError("nobody left to send to");
    return { lobby, from: player, to: target };
  }

  // short version of every lobby, for the lobby browser
  function listLobbies() {
    return [...lobbies.values()].map(l => ({
      id: l.id,
      name: l.name,
      status: l.status,
      players: l.players.filter(p => !p.left).length,
      maxPlayers: MAX_PLAYERS,
      spectators: l.spectators.length
    }));
  }

  // everyone who should get updates about this lobby
  function membersOf(lobby) {
    return [
      ...lobby.players.filter(p => !p.left).map(p => p.userId),
      ...lobby.spectators.map(s => s.userId)
    ];
  }

  return {
    createLobby, joinLobby, spectate, leaveLobby, setReady, startGame, eliminate,
    nextPlayer, prevPlayer, monsterTarget, lobbyOf, getLobby, listLobbies, membersOf
  };
}

module.exports = { createLobbyManager, LobbyError, MAX_PLAYERS, MIN_PLAYERS };
