// login/register/logout + keeping track of the session token

// sessionStorage is per tab, so each tab can be logged in as a different
// user (handy for testing multiplayer). survives refresh, cleared when the tab closes
const TOKEN_KEY = "token";

const authForm = document.getElementById("auth-form");
const userBox = document.getElementById("user-box");
const authMsg = document.getElementById("auth-msg");

function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

// fetch wrapper that adds the token header and parses the json
async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api/${path}`, { ...options, headers });
  const data = await res.json();
  return { ok: res.ok, status: res.status, data };
}

// swap between the login form and the "logged in as" box
// also connects/disconnects the websocket (functions are in client.js)
function showUser(user) {
  authForm.hidden = !!user;
  userBox.hidden = !user;
  document.getElementById("current-user").textContent = user ? user.username : "";

  if (user) connect();
  else disconnect();
}

async function submitAuth(path) {
  const username = document.getElementById("username").value;
  const password = document.getElementById("password").value;

  const { ok, data } = await api(path, {
    method: "POST",
    body: JSON.stringify({ username, password })
  });

  if (!ok) {
    authMsg.textContent = `error: ${data.error}`;
    return;
  }

  if (path === "register") {
    authMsg.textContent = `registered as ${data.user.username}, now log in`;
  } else {
    sessionStorage.setItem(TOKEN_KEY, data.token);
    authMsg.textContent = "";
    document.getElementById("password").value = "";
    showUser(data.user);
  }
}

async function logout() {
  await api("logout", { method: "POST" });
  sessionStorage.removeItem(TOKEN_KEY);
  showUser(null);
}

// on page load, check if we already have a working token
async function checkSession() {
  if (!getToken()) return showUser(null);

  const { ok, data } = await api("me");
  if (ok) {
    showUser(data.user);
  } else {
    // token expired or was logged out somewhere else
    sessionStorage.removeItem(TOKEN_KEY);
    showUser(null);
  }
}

// enter key / log in button submits the form
authForm.addEventListener("submit", event => {
  event.preventDefault();
  submitAuth("login");
});

document.getElementById("register-btn").addEventListener("click", () => {
  submitAuth("register");
});

document.getElementById("logout-btn").addEventListener("click", logout);

checkSession();
