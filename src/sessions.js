// session tokens stored in postgres (instead of cookies)
const crypto = require("crypto");
const db = require("./db");

const SESSION_DAYS = 7;

// we only store the hash of the token in the db, the client keeps the real one
function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// makes a new session for a user and returns the token to send to the client
async function createSession(userId) {
  // 32 random bytes = basically impossible to guess
  const token = crypto.randomBytes(32).toString("hex");

  // clean out old expired sessions while we're here
  await db.query("DELETE FROM sessions WHERE expires_at < now()");

  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [hashToken(token), userId, SESSION_DAYS]
  );
  return token;
}

// returns { id, username } if the token is valid, otherwise null
async function getUserFromToken(token) {
  if (typeof token !== "string" || !token) return null;

  const result = await db.query(
    `SELECT users.id, users.username
     FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`,
    [hashToken(token)]
  );
  return result.rows[0] || null;
}

async function deleteSession(token) {
  await db.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}

// gets the token out of the "Authorization: Bearer <token>" header
function tokenFromRequest(req) {
  const header = req.get("Authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
}

// express middleware, put this on routes that need you to be logged in
// sets req.user and req.token if the token is good
async function requireAuth(req, res, next) {
  try {
    const token = tokenFromRequest(req);
    const user = await getUserFromToken(token);
    if (!user) return res.status(401).json({ error: "not logged in" });

    req.user = user;
    req.token = token;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { createSession, getUserFromToken, deleteSession, requireAuth };
