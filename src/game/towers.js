// tower stats. placeholder numbers, tweak these to balance the game
// range = tiles, damage = per shot, fireRate = shots per second

const TOWERS = {
  arrow: { cost: 50, range: 2.5, damage: 10, fireRate: 2 },   // fast, weak
  cannon: { cost: 100, range: 2, damage: 40, fireRate: 0.5 }, // slow, strong
};

module.exports = { TOWERS };
