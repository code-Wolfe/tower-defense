// the ring: everyone sends to the next alive player in seat order, wrapping around
// players = list in seat order, each with { userId, alive }
// used by the lobby (to show who you send to) and the game (to deliver sends)

// direction +1 = the player after you, -1 = the player before you
// returns null if nobody else is alive
function nextAlive(players, userId, direction = 1) {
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

module.exports = { nextAlive };
