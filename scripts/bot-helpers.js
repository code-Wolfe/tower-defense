// shared stuff for the bot test scripts (lobby-bots.js, game-bots.js)
const WebSocket = require("ws");

function createBots(base) {
  const WS_URL = base.replace(/^http/, "ws");
  const tag = Math.random().toString(36).slice(2, 6);
  let passed = 0;
  let failed = 0;

  function check(label, ok, detail = "") {
    if (ok) passed++;
    else failed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? `  (${detail})` : ""}`);
  }

  async function api(path, body, token) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${base}/api/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
    return res.json();
  }

  // registers + logs in, returns the token (random tag so every run gets new users)
  async function account(name) {
    const username = `${name}_${tag}`;
    await api("register", { username, password: "password123" });
    const { token, user } = await api("login", { username, password: "password123" });
    return { username, token, id: user.id };
  }

  // opens an authed socket and saves every message it gets
  // inbox = not looked at yet, all = everything ever received
  function connect({ username, token }) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      const bot = { username, ws, inbox: [], all: [], closed: null };

      ws.on("message", data => {
        const msg = JSON.parse(data);
        bot.inbox.push(msg);
        bot.all.push(msg);
      });
      ws.on("close", code => { bot.closed = code; });
      ws.on("error", reject);
      ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token })));

      bot.send = msg => ws.send(JSON.stringify(msg));
      waitFor(bot, m => m.type === "auth_ok").then(() => resolve(bot), reject);
    });
  }

  // waits until the bot has a message matching test(). messages can show up
  // before we start waiting (while we're waiting on a different bot), so this
  // checks everything in the inbox and removes the match so it isn't counted twice
  function waitFor(bot, test, ms = 1500) {
    return new Promise((resolve, reject) => {
      const timer = setInterval(() => {
        const i = bot.inbox.findIndex(test);
        if (i !== -1) { clearInterval(timer); clearTimeout(timeout); resolve(bot.inbox.splice(i, 1)[0]); }
      }, 10);
      const timeout = setTimeout(() => { clearInterval(timer); reject(new Error("timed out")); }, ms);
    });
  }

  // true if a matching message shows up (instead of throwing)
  const gets = (bot, test, ms) => waitFor(bot, test, ms).then(() => true, () => false);

  const wait = ms => new Promise(r => setTimeout(r, ms));

  function finish(bots) {
    console.log(`\n${passed} passed, ${failed} failed`);
    for (const bot of bots) bot.ws.close();
    process.exit(failed ? 1 : 0);
  }

  return { check, api, account, connect, waitFor, gets, wait, finish };
}

module.exports = { createBots };
