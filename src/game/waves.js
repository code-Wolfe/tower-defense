// what spawns each round (on top of whatever got sent to you)
// gets bigger every round so the game eventually ends even if nobody sends

function waveFor(round) {
  const goblins = 3 + round;
  const orcs = Math.max(0, round - 2);
  const trolls = Math.floor(round / 5);

  return [
    ...Array(goblins).fill("goblin"),
    ...Array(orcs).fill("orc"),
    ...Array(trolls).fill("troll"),
  ];
}

module.exports = { waveFor };
