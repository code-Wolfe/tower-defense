// register + login routes
const express = require("express");
const bcrypt = require("bcrypt");
const db = require("../db");
const { createSession, deleteSession, requireAuth } = require("../sessions");
const { closeSocketsForToken } = require("../websocket");

const router = express.Router();

// how many rounds bcrypt does, higher = slower = harder to brute force
const SALT_ROUNDS = 10;

// letters, numbers, underscore, 3-20 chars
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

function checkInput(username, password) {
  if (typeof username !== "string" || typeof password !== "string") {
    return "username and password are required";
  }
  if (!USERNAME_RE.test(username)) {
    return "username must be 3-20 letters, numbers, or _";
  }
  // bcrypt only uses the first 72 bytes so cap it
  if (password.length < 8 || password.length > 72) {
    return "password must be 8-72 characters";
  }
  return null;
}

router.post("/register", async (req, res) => {
  // lowercase so "Max" and "max" count as the same name
  const username = String(req.body?.username || "").trim().toLowerCase();
  const password = req.body?.password;

  const error = checkInput(username, password);
  if (error) return res.status(400).json({ error });

  try {
    const hash = await bcrypt.hash(password, SALT_ROUNDS);
    const result = await db.query(
      "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username",
      [username, hash]
    );
    res.status(201).json({ user: result.rows[0] });
  } catch (err) {
    // 23505 = postgres unique violation, the name is already taken
    if (err.code === "23505") {
      return res.status(409).json({ error: "username already taken" });
    }
    console.error("register failed:", err);
    res.status(500).json({ error: "server error" });
  }
});

router.post("/login", async (req, res) => {
  const username = String(req.body?.username || "").trim().toLowerCase();
  const password = req.body?.password;

  if (!username || typeof password !== "string") {
    return res.status(400).json({ error: "username and password are required" });
  }

  try {
    const result = await db.query(
      "SELECT id, username, password_hash FROM users WHERE username = $1",
      [username]
    );
    const user = result.rows[0];

    // same error for wrong name and wrong password so you can't guess which names exist
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "wrong username or password" });
    }

    const token = await createSession(user.id);
    res.json({ token, user: { id: user.id, username: user.username } });
  } catch (err) {
    console.error("login failed:", err);
    res.status(500).json({ error: "server error" });
  }
});

// who am i? used by the page on load to check if the saved token still works
router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post("/logout", requireAuth, async (req, res) => {
  await deleteSession(req.token);
  // also close any websocket using that token
  closeSocketsForToken(req.token);
  res.json({ ok: true });
});

module.exports = router;
