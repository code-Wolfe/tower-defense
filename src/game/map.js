// the lane map. every player gets the same layout
// S = spawn, E = exit, + = path, . = ground you can build towers on
// x goes left to right, y goes top to bottom (row 0 is the top)

const LANE = [
  ".S.......",
  ".+++++++.",
  ".......+.",
  ".......+.",
  ".+++++++.",
  ".+.......",
  ".+.......",
  ".+++++++.",
  ".......+.",
  ".......+.",
  ".......+.",
  ".......E.",
];

// turns the text into a map object. throws if the path is broken
function parseMap(rows) {
  const height = rows.length;
  const width = rows[0].length;
  if (rows.some(r => r.length !== width)) throw new Error("map rows aren't all the same width");

  const tileAt = (x, y) => (rows[y] && rows[y][x]) || null;

  let spawn = null;
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === "S") spawn = { x, y };
    });
  });
  if (!spawn) throw new Error("map has no S");

  // walk from S along the + tiles until we hit E. each tile has to have exactly
  // one way forward, otherwise the path has a gap or a fork
  const path = [spawn];
  const seen = new Set([`${spawn.x},${spawn.y}`]);
  let current = spawn;

  while (tileAt(current.x, current.y) !== "E") {
    const options = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => ({ x: current.x + dx, y: current.y + dy }))
      .filter(p => !seen.has(`${p.x},${p.y}`) && ["+", "E"].includes(tileAt(p.x, p.y)));

    if (options.length === 0) throw new Error(`path dead ends at ${current.x},${current.y}`);
    if (options.length > 1) throw new Error(`path forks at ${current.x},${current.y}`);

    current = options[0];
    seen.add(`${current.x},${current.y}`);
    path.push(current);
  }

  return {
    width,
    height,
    rows,
    path,                 // list of tiles from S to E, in order
    spawn,
    exit: current,
    // towers can only go on ground tiles
    isBuildable: (x, y) => tileAt(x, y) === "."
  };
}

module.exports = { LANE, parseMap };
