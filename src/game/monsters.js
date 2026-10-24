// monster stats. placeholder numbers, tweak these to balance the game
// hp = health, speed = tiles per second, bounty = gold you get for killing it
// lives = how many lives you lose if it gets through
// sendCost = gold to send one to the next player, income = how much your income
// goes up (every round) when you send one

const MONSTERS = {
  goblin: { hp: 30, speed: 3, bounty: 3, lives: 1, sendCost: 10, income: 1 },
  orc: { hp: 80, speed: 2, bounty: 6, lives: 2, sendCost: 25, income: 3 },
  troll: { hp: 250, speed: 1, bounty: 15, lives: 3, sendCost: 60, income: 8 },
};

module.exports = { MONSTERS };
