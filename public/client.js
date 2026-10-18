// public/client.js
// Runs in the browser. Opens a WebSocket to the server that served this page.

// Build the WebSocket URL from the page's own address, so this works on
// localhost, a VM IP, or a cloud domain without changes.
// https pages must use wss:// (WebSocket over TLS); http pages use ws://.
const protocol = location.protocol === "https:" ? "wss:" : "ws:";
const ws = new WebSocket(`${protocol}//${location.host}`);

const statusEl = document.getElementById("status");
const logEl = document.getElementById("log");

function log(text) {
  const li = document.createElement("li");
  li.textContent = text;
  logEl.prepend(li);
}

function send(msg) {
  console.log("SEND", msg);
  ws.send(JSON.stringify(msg));
}

ws.addEventListener("open", () => {
  statusEl.textContent = "connected";
});

ws.addEventListener("close", () => {
  statusEl.textContent = "disconnected";
});

ws.addEventListener("message", event => {
  const msg = JSON.parse(event.data);
  console.log("RECV", msg);

  switch (msg.type) {
    case "welcome":
      log(`Server says welcome, you are client ${msg.id}`);
      break;
    case "pong":
      log(`pong (server time ${new Date(msg.time).toLocaleTimeString()})`);
      break;
    case "chat":
      log(`client ${msg.from}: ${msg.text}`);
      break;
    case "error":
      log(`error: ${msg.error}`);
      break;
  }
});

document.getElementById("ping").addEventListener("click", () => {
  send({ type: "ping" });
});

document.getElementById("chat-form").addEventListener("submit", event => {
  event.preventDefault();
  const input = document.getElementById("chat-input");
  if (!input.value) return;
  send({ type: "chat", text: input.value });
  input.value = "";
});
