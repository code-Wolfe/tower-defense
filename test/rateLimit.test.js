// tests for the login rate limiter. run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const { createRateLimiter } = require("../src/rateLimit");

// fake clock so we don't actually wait 15 minutes
function setup(max = 5, windowMs = 15 * 60 * 1000) {
  let time = 1_000_000;
  const limiter = createRateLimiter({ max, windowMs, now: () => time });
  return { limiter, advance: ms => { time += ms; } };
}

test("not blocked before hitting the limit", () => {
  const { limiter } = setup(5);
  for (let i = 0; i < 4; i++) limiter.fail("a");
  assert.strictEqual(limiter.check("a").blocked, false);
});

test("blocked once the limit is hit", () => {
  const { limiter } = setup(5);
  for (let i = 0; i < 5; i++) limiter.fail("a");
  assert.strictEqual(limiter.check("a").blocked, true);
});

test("other keys aren't affected", () => {
  const { limiter } = setup(5);
  for (let i = 0; i < 5; i++) limiter.fail("a");
  assert.strictEqual(limiter.check("b").blocked, false);
});

test("unblocked once the failures are older than the window", () => {
  const { limiter, advance } = setup(5, 60_000);
  for (let i = 0; i < 5; i++) limiter.fail("a");
  advance(59_000);
  assert.strictEqual(limiter.check("a").blocked, true);
  advance(2_000);
  assert.strictEqual(limiter.check("a").blocked, false);
});

test("tells you how long to wait", () => {
  const { limiter, advance } = setup(2, 60_000);
  limiter.fail("a");
  advance(10_000);
  limiter.fail("a");
  // oldest failure was 10s ago, so 50s until it drops out
  assert.strictEqual(limiter.check("a").retryAfterMs, 50_000);
});

test("failures spread out over time don't add up", () => {
  const { limiter, advance } = setup(3, 60_000);
  for (let i = 0; i < 10; i++) {
    limiter.fail("a");
    advance(30_000); // only ~2 are ever inside the window
  }
  assert.strictEqual(limiter.check("a").blocked, false);
});

test("reset clears it (successful login)", () => {
  const { limiter } = setup(5);
  for (let i = 0; i < 5; i++) limiter.fail("a");
  limiter.reset("a");
  assert.strictEqual(limiter.check("a").blocked, false);
});
