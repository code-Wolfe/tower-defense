// game settings. placeholder numbers, tweak these to balance the game

const SETTINGS = {
  roundSeconds: 30,   // every round: income gets paid + the next wave spawns
  startGold: 150,
  startIncome: 10,    // gold per round, goes up when you send monsters
  startLives: 20,
  spawnGap: 0.5,      // seconds between monsters coming out of the spawn
};

module.exports = { SETTINGS };
