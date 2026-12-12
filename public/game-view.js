// draws one lane on a canvas + handles clicking to build
// doesn't know about websockets, lobby.js gives it data and tells it what to do on a click
// mini: true = a small read-only version for other players' lanes

const SHOT_MS = 120; // how long a shot line stays on screen

// same palette as style.css
const COLORS = {
  ground: "#cfe3b4",
  groundDark: "#c3dba6",
  path: "#efd9a7",
  pathEdge: "#e2c88c",
  spawn: "#ff5a36",
  exit: "#13a39a",
  ink: "#1f1a2e",
  arrow: "#2f6fdb",
  cannon: "#1f1a2e",
  goblin: "#ffc43d",
  orc: "#ff8a3d",
  troll: "#7b2cbf",
  good: "rgba(255, 255, 255, 0.55)",
  bad: "rgba(214, 40, 57, 0.5)",
  range: "rgba(31, 26, 46, 0.12)",
  shot: "#ff5a36",
};

function createLaneView(canvas, { onBuild = () => {}, mini = false } = {}) {
  const ctx = canvas.getContext("2d");
  const TILE = mini ? 12 : 44;        // pixels per tile (css scales it to fit)
  const MOVE_MS = mini ? 500 : 200;   // glide over the time between server updates

  let map = null;          // rows of text, same as the server's
  let towerTypes = {};     // stats from the server
  let towers = [];         // towers on the lane we're looking at
  let monsters = new Map(); // id -> { kind, hp, maxHp, fromX, fromY, toX, toY, t0 }
  let shots = [];          // { x1, y1, x2, y2, until }
  let gold = 0;
  let canBuild = false;    // false for spectators / knocked out players
  let selected = null;     // tower type we're placing, or null
  let hover = null;        // tile under the mouse

  function setMap(rows, types = {}) {
    map = rows;
    towerTypes = types;
    resetLane();
    // logical size, the css makes it fit the screen
    canvas.width = rows[0].length * TILE;
    canvas.height = rows.length * TILE;
  }

  // each monster glides from where it's drawn now to its new spot
  function moveMonsters(list) {
    const now = performance.now();
    const next = new Map();
    for (const m of list) {
      const old = monsters.get(m.id);
      const from = old ? currentPos(old, now) : { x: m.x, y: m.y };
      next.set(m.id, { ...m, fromX: from.x, fromY: from.y, toX: m.x, toY: m.y, t0: now });
    }
    monsters = next;
  }

  // a new game_state from the server (your lane, full detail)
  function setState(state) {
    gold = state.gold;
    if (state.towers) towers = state.towers;
    moveMonsters(state.monsters);
  }

  // a lane from game_lanes (someone else's, small version)
  function setMiniState(lane) {
    if (lane.towers) towers = lane.towers;
    moveMonsters(lane.monsters.map(([id, kind, x, y]) => ({ id, kind, x, y })));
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

  // --- mouse (big view only) ---

  function tileFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * canvas.width / TILE);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * canvas.height / TILE);
    return { x, y };
  }

  if (!mini) {
    // pointer events = mouse, touch and pens
    canvas.addEventListener("pointermove", event => { hover = tileFromEvent(event); });
    canvas.addEventListener("pointerdown", event => { hover = tileFromEvent(event); });
    canvas.addEventListener("pointerleave", () => { hover = null; });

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
  }

  // --- drawing ---

  function currentPos(m, now) {
    const t = Math.min(1, (now - m.t0) / MOVE_MS);
    return { x: m.fromX + (m.toX - m.fromX) * t, y: m.fromY + (m.toY - m.fromY) * t };
  }

  // tile coords -> pixel center
  const px = n => n * TILE + TILE / 2;

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    // older browsers (like older iphones) don't have roundRect, square corners are fine there
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  function drawTiles() {
    map.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === ".") ctx.fillStyle = (x + y) % 2 ? COLORS.ground : COLORS.groundDark;
      else if (ch === "S") ctx.fillStyle = COLORS.spawn;
      else if (ch === "E") ctx.fillStyle = COLORS.exit;
      else ctx.fillStyle = COLORS.path;
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }));

    if (mini) return;

    // little dashes down the middle of the path so it reads as a road
    ctx.fillStyle = COLORS.pathEdge;
    map.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === "+") ctx.fillRect(px(x) - 2, px(y) - 2, 4, 4);
    }));

    ctx.fillStyle = "#fff";
    ctx.font = "800 13px 'Bricolage Grotesque', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    map.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === "S" || ch === "E") ctx.fillText(ch === "S" ? "IN" : "OUT", px(x), px(y));
    }));
  }

  function drawTower(t) {
    const cx = px(t.x), cy = px(t.y);
    const s = TILE * 0.7;
    ctx.fillStyle = COLORS[t.type] || COLORS.ink;
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = mini ? 1 : 2;

    if (t.type === "cannon") {
      ctx.beginPath();
      ctx.arc(cx, cy, s / 2, 0, Math.PI * 2);
    } else {
      roundRect(cx - s / 2, cy - s / 2, s, s, TILE * 0.15);
    }
    ctx.fill();
    ctx.stroke();

    if (mini) return;
    ctx.fillStyle = "#fff";
    ctx.font = "800 14px 'Bricolage Grotesque', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(t.type[0].toUpperCase(), cx, cy + 1);
  }

  function drawMonster(m, now) {
    const pos = currentPos(m, now);
    const cx = px(pos.x), cy = px(pos.y);
    const size = m.kind === "troll" ? 0.36 : m.kind === "orc" ? 0.29 : 0.22;
    const r = TILE * size;

    ctx.fillStyle = COLORS[m.kind] || "#fff";
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = mini ? 1 : 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (mini || m.maxHp === undefined) return;

    // hp bar
    const w = TILE * 0.62;
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(cx - w / 2 - 1, cy - r - 9, w + 2, 6);
    ctx.fillStyle = m.hp / m.maxHp > 0.35 ? COLORS.exit : COLORS.spawn;
    ctx.fillRect(cx - w / 2, cy - r - 8, w * Math.max(0, m.hp / m.maxHp), 4);
  }

  function drawHover() {
    if (mini || !hover || !selected || !canBuild) return;
    const reason = whyNot(hover.x, hover.y);

    // range circle of the tower we'd place
    ctx.fillStyle = COLORS.range;
    ctx.strokeStyle = COLORS.ink;
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px(hover.x), px(hover.y), towerTypes[selected].range * TILE, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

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
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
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

  return { setMap, setState, setMiniState, resetLane, addEvents, setCanBuild, select, selected: () => selected };
}
