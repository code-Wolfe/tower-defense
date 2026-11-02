// draws one lane on a canvas + handles clicking to build
// doesn't know about websockets, lobby.js gives it data and tells it what to do on a click

const TILE = 40; // pixels per tile (before scaling to fit the screen)
const MOVE_MS = 200; // the server sends positions every 200ms, so glide over that long
const SHOT_MS = 120; // how long a shot line stays on screen

const COLORS = {
  ground: "#6a994e",
  groundDark: "#5c8a43",
  path: "#d9c08c",
  spawn: "#bc4749",
  exit: "#386641",
  arrow: "#3a6ea5",
  cannon: "#3d3d3d",
  goblin: "#f4d35e",
  orc: "#ee964b",
  troll: "#7b2cbf",
  good: "rgba(255, 255, 255, 0.35)",
  bad: "rgba(220, 40, 40, 0.45)",
  range: "rgba(255, 255, 255, 0.18)",
  shot: "#fff3b0",
};

function createLaneView(canvas, { onBuild }) {
  const ctx = canvas.getContext("2d");

  let map = null;          // rows of text, same as the server's
  let towerTypes = {};     // stats from the server
  let towers = [];         // towers on the lane we're looking at
  let monsters = new Map(); // id -> { kind, hp, maxHp, fromX, fromY, toX, toY, t0 }
  let shots = [];          // { x1, y1, x2, y2, until }
  let gold = 0;
  let canBuild = false;    // false for spectators / knocked out players
  let selected = null;     // tower type we're placing, or null
  let hover = null;        // tile under the mouse

  function setMap(rows, types) {
    map = rows;
    towerTypes = types;
    towers = [];
    monsters = new Map();
    shots = [];
    // logical size, the css makes it fit the screen
    canvas.width = rows[0].length * TILE;
    canvas.height = rows.length * TILE;
  }

  // a new game_state from the server
  function setState(state) {
    gold = state.gold;
    if (state.towers) towers = state.towers;

    // each monster glides from where it's drawn now to its new spot
    const now = performance.now();
    const next = new Map();
    for (const m of state.monsters) {
      const old = monsters.get(m.id);
      const from = old ? currentPos(old, now) : { x: m.x, y: m.y };
      next.set(m.id, { ...m, fromX: from.x, fromY: from.y, toX: m.x, toY: m.y, t0: now });
    }
    monsters = next;
  }

  // switching to watching a different lane: forget the old one's stuff
  function resetLane() {
    towers = [];
    monsters = new Map();
    shots = [];
  }

  function addEvents(events) {
    const now = performance.now();
    for (const e of events) {
      if (e.type !== "shot") continue;
      const tower = towers.find(t => t.id === e.tower);
      const monster = monsters.get(e.monster);
      if (!tower || !monster) continue;
      const pos = currentPos(monster, now);
      shots.push({ x1: tower.x, y1: tower.y, x2: pos.x, y2: pos.y, until: now + SHOT_MS });
    }
  }

  function setCanBuild(value) {
    canBuild = value;
    if (!value) selected = null;
  }

  function select(type) {
    selected = canBuild && towerTypes[type] ? type : null;
  }

  // --- building rules (just for the green/red hint, the server checks for real) ---

  function whyNot(x, y) {
    if (!map || !selected) return "pick a tower first";
    if (!map[y] || map[y][x] !== ".") return "can't build on the path";
    if (towers.some(t => t.x === x && t.y === y)) return "there's already a tower there";
    if (gold < towerTypes[selected].cost) return `not enough gold (need ${towerTypes[selected].cost})`;
    return null;
  }

  // --- mouse ---

  function tileFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * canvas.width / TILE);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * canvas.height / TILE);
    return { x, y };
  }

  canvas.addEventListener("mousemove", event => { hover = tileFromEvent(event); });
  canvas.addEventListener("mouseleave", () => { hover = null; });

  canvas.addEventListener("click", event => {
    if (!selected || !canBuild) return;
    const { x, y } = tileFromEvent(event);
    onBuild(selected, x, y, whyNot(x, y));
  });

  // right click = stop placing
  canvas.addEventListener("contextmenu", event => {
    if (!selected) return;
    event.preventDefault();
    selected = null;
  });

  // --- drawing ---

  function currentPos(m, now) {
    const t = Math.min(1, (now - m.t0) / MOVE_MS);
    return { x: m.fromX + (m.toX - m.fromX) * t, y: m.fromY + (m.toY - m.fromY) * t };
  }

  // tile coords -> pixel center
  const px = n => n * TILE + TILE / 2;

  function drawTiles() {
    map.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === ".") ctx.fillStyle = (x + y) % 2 ? COLORS.ground : COLORS.groundDark;
      else if (ch === "S") ctx.fillStyle = COLORS.spawn;
      else if (ch === "E") ctx.fillStyle = COLORS.exit;
      else ctx.fillStyle = COLORS.path;
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }));

    ctx.fillStyle = "#fff";
    ctx.font = "bold 14px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    map.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === "S" || ch === "E") ctx.fillText(ch === "S" ? "IN" : "OUT", px(x), px(y));
    }));
  }

  function drawTower(t) {
    const cx = px(t.x), cy = px(t.y);
    ctx.fillStyle = COLORS[t.type] || "#000";
    if (t.type === "cannon") {
      ctx.beginPath();
      ctx.arc(cx, cy, TILE * 0.36, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(cx - TILE * 0.32, cy - TILE * 0.32, TILE * 0.64, TILE * 0.64);
    }
    ctx.fillStyle = "#fff";
    ctx.font = "bold 13px sans-serif";
    ctx.fillText(t.type[0].toUpperCase(), cx, cy + 1);
  }

  function drawMonster(m, now) {
    const pos = currentPos(m, now);
    const cx = px(pos.x), cy = px(pos.y);
    const r = m.kind === "troll" ? TILE * 0.34 : m.kind === "orc" ? TILE * 0.27 : TILE * 0.2;

    ctx.fillStyle = COLORS[m.kind] || "#fff";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // hp bar
    const w = TILE * 0.6;
    ctx.fillStyle = "#400";
    ctx.fillRect(cx - w / 2, cy - r - 7, w, 4);
    ctx.fillStyle = "#3c3";
    ctx.fillRect(cx - w / 2, cy - r - 7, w * Math.max(0, m.hp / m.maxHp), 4);
  }

  function drawHover() {
    if (!hover || !selected || !canBuild) return;
    const reason = whyNot(hover.x, hover.y);

    // range circle of the tower we'd place
    ctx.fillStyle = COLORS.range;
    ctx.beginPath();
    ctx.arc(px(hover.x), px(hover.y), towerTypes[selected].range * TILE, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = reason ? COLORS.bad : COLORS.good;
    ctx.fillRect(hover.x * TILE, hover.y * TILE, TILE, TILE);
  }

  function frame() {
    if (map) {
      const now = performance.now();
      drawTiles();
      for (const t of towers) drawTower(t);
      drawHover();
      for (const m of monsters.values()) drawMonster(m, now);

      shots = shots.filter(s => s.until > now);
      ctx.strokeStyle = COLORS.shot;
      ctx.lineWidth = 2;
      for (const s of shots) {
        ctx.beginPath();
        ctx.moveTo(px(s.x1), px(s.y1));
        ctx.lineTo(px(s.x2), px(s.y2));
        ctx.stroke();
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return { setMap, setState, resetLane, addEvents, setCanBuild, select, selected: () => selected };
}
