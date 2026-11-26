// checks the heartbeat + login rate limiting against a real server
// needs a fast heartbeat so it doesn't take forever:
//   HEARTBEAT_SECONDS=1 npm start
//   node scripts/safety-bots.js [http://localhost:3000]
// note: each run adds 5 failed logins from your ip (limit is 50 per 15 min)
const WebSocket = require("ws");
const { createBots } = require("./bot-helpers");

const BASE = process.argv[2] || "http://localhost:3000";
const { check, account, connect, wait, finish } = createBots(BASE);

// a client that never answers pings, like a laptop that went to sleep
function deadClient(token) {
  return new Promise(resolve => {
    const ws = new WebSocket(BASE.replace(/^http/, "ws"), { autoPong: false });
    const bot = { ws, closed: null };
    ws.on("close", code => { bot.closed = code; });
    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "auth", token }));
      resolve(bot);
    });
  });
}

async function login(username, password) {
  const res = await fetch(`${BASE}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  return { status: res.status, retryAfter: res.headers.get("retry-after"), body: await res.json() };
}

async function main() {
  // --- heartbeat ---
  const [a, b] = await Promise.all(["alive", "asleep"].map(account));
  const alive = await connect(a);
  const asleep = await deadClient(b.token);

  await wait(3500); // ~3 heartbeats at 1s
  check("normal client is still connected after a few heartbeats", alive.closed === null, `closed: ${alive.closed}`);
  check("client that ignores pings gets dropped", asleep.closed !== null, "still open, is HEARTBEAT_SECONDS=1 set?");

  // --- rate limiting ---
  const victim = await account("victim");
  const results = [];
  for (let i = 0; i < 5; i++) results.push(await login(victim.username, "wrong-password"));
  check("5 wrong passwords get 'wrong username or password'", results.every(r => r.status === 401));

  const sixth = await login(victim.username, "password123"); // the RIGHT password
  check("6th try is blocked, even with the right password", sixth.status === 429, `status ${sixth.status}`);
  check("blocked response says how long to wait", /try again in \d+ minute/.test(sixth.body.error) && Number(sixth.retryAfter) > 0,
    JSON.stringify(sixth.body));

  const other = await account("bystander");
  check("other accounts can still log in", !!other.token);

  const fine = await account("fine");
  await login(fine.username, "oops-typo");
  const after = await login(fine.username, "password123");
  check("one typo then the right password works fine", after.status === 200 && !!after.body.token);

  finish([alive]);
}

main().catch(err => {
  console.error("bot test crashed:", err);
  process.exit(1);
});
