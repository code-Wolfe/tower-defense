// monster stats. placeholder numbers, tweak these to balance the game
// hp = health, speed = tiles per second, bounty = gold you get for killing it

const MONSTERS = {
  goblin: { hp: 30, speed: 3, bounty: 3 },
  orc: { hp: 80, speed: 2, bounty: 6 },
  troll: { hp: 250, speed: 1, bounty: 15 },
};

module.exports = { MONSTERS };
