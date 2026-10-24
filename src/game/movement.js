// how monsters move. FIXED PATH version: monsters walk the map's path tile by tile
// nothing else in the game reads the path directly, it only uses these 3 functions,
// so this file can be swapped for a pathfinding version later

function createMovement(map) {
  const path = map.path;
  const pathLength = path.length - 1; // distance from S to E in tiles

  // a monster's spot = "progress" = how many tiles along the path it is (can be 2.5 etc)

  // move it forward. returns true if it made it to the exit
  function advance(monster, dt) {
    monster.progress = (monster.progress || 0) + monster.speed * dt;
    if (monster.progress >= pathLength) {
      monster.progress = pathLength;
      return true;
    }
    return false;
  }

  // where it is on the grid. between tiles it's partway, like x = 3.5
  function positionOf(monster) {
    const p = Math.min(monster.progress || 0, pathLength);
    const i = Math.floor(p);
    const t = p - i; // how far between tile i and tile i+1
    const a = path[i];
    const b = path[Math.min(i + 1, pathLength)];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  // how far it still has to go. towers shoot whoever is closest to getting out
  function distanceToExit(monster) {
    return pathLength - Math.min(monster.progress || 0, pathLength);
  }

  return { advance, positionOf, distanceToExit, pathLength };
}

module.exports = { createMovement };
