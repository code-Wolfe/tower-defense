// counts failures per key (like "ip:username") inside a time window
// used to slow down password guessing on login
// now() is passed in so the tests can fake the clock

function createRateLimiter({ max, windowMs, now = Date.now }) {
  const failures = new Map(); // key -> list of times it failed

  // only keep failures that are still inside the window
  function recent(key) {
    const cutoff = now() - windowMs;
    const list = (failures.get(key) || []).filter(t => t > cutoff);
    if (list.length) failures.set(key, list);
    else failures.delete(key);
    return list;
  }

  // is this key blocked right now? if so, how long until it isn't
  function check(key) {
    const list = recent(key);
    if (list.length < max) return { blocked: false, retryAfterMs: 0 };
    // unblocked once the oldest failure falls out of the window
    return { blocked: true, retryAfterMs: list[0] + windowMs - now() };
  }

  function fail(key) {
    const list = recent(key);
    list.push(now());
    failures.set(key, list);
  }

  // successful login clears it
  function reset(key) {
    failures.delete(key);
  }

  return { check, fail, reset };
}

module.exports = { createRateLimiter };
