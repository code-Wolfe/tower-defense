// login/register form

const authMsg = document.getElementById("auth-msg");

async function submitAuth(path) {
  const username = document.getElementById("username").value;
  const password = document.getElementById("password").value;

  const res = await fetch(`/api/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  const data = await res.json();

  if (res.ok) {
    authMsg.textContent = path === "register"
      ? `registered as ${data.user.username}, now log in`
      : `logged in as ${data.user.username}`;
  } else {
    authMsg.textContent = `error: ${data.error}`;
  }
}

// enter key / log in button submits the form
document.getElementById("auth-form").addEventListener("submit", event => {
  event.preventDefault();
  submitAuth("login");
});

document.getElementById("register-btn").addEventListener("click", () => {
  submitAuth("register");
});
