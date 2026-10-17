---
marp: true
paginate: true
style: |
  section {
    font-size: 18pt;
  }
---

<style>
.cols {
  display: flex;
  gap: 1.5rem;
  align-items: flex-start;
}
.col {
  flex: 1;
  min-width: 0;
}
</style>

# WebSockets

CSC 667/867 — Internet Applications

Persistent, bidirectional communication between clients and servers

---

# Why WebSockets?

HTTP request/response works well when the client asks and the server answers.

A multiplayer system needs both sides to speak whenever state changes.

```text
HTTP
client ─────request────▶ server
client ◀────response──── server

WebSocket
client ◀═══════════════▶ server
```

A WebSocket connection stays open.

---

# The WebSocket handshake

A WebSocket connection begins as HTTP.

```text
TCP connection
      ↓
HTTP Upgrade request
      ↓
101 Switching Protocols
      ↓
same connection continues as WebSocket
```

`ws://` is WebSocket over an unencrypted connection.

`wss://` is WebSocket over TLS.

---

# Our progression

| Version | New idea |
|---|---|
| v1 | Establish a WebSocket connection |
| v2 | Exchange structured messages |
| v3 | Server owns shared state |
| v4 | Broadcast state to multiple clients |

Each version changes one idea at a time.

---

# v1 — establish the connection

<div class="cols">
<div class="col">

### Server

```js
const WebSocket = require("ws");

const wss = new WebSocket.Server({ port: 3000 });

wss.on("connection", ws => {
  console.log("client connected");
});

``` 

</div>
<div class="col">

### Client

```js
const WebSocket = require("ws");

const ws = new WebSocket("ws://localhost:3000");

ws.on("open", () => {
  console.log("connected");
});
```

</div>
</div>

The connection itself is the first milestone.

---

# v1 — what happened?

```text
client                         server
  │                               │
  ├──── HTTP Upgrade request ────▶│
  │                               │
  │◀──── 101 Switching Protocols ─┤
  │                               │
  │◀════════ WebSocket ═════════▶│
  │                               │
```

After the handshake, either side may send a message at any time.

---

# v2 — define messages

The connection is only a transport.

Our application defines what messages mean.

```json
{ "type": "register", "name": "alice" }
```

```json
{ "type": "move", "dx": 1, "dy": 0 }
```

```json
{
  "type": "state",
  "players": {
    "1": { "x": 12, "y": 8 }
  }
}
```

This message vocabulary is our application protocol.

---

# v2 — message flow

```text
keypress
   ↓
client creates MOVE message
   ↓
WebSocket
   ↓
server receives message
   ↓
server changes state
   ↓
server sends STATE message
```

Debug mode makes the protocol visible:

```text
SEND { type: 'move', dx: 1, dy: 0 }
RECV { type: 'state', ... }
```

---

# v3 — the server owns shared state

The server maintains the authoritative world.

```js
const WIDTH = 32;
const HEIGHT = 32;

const players = new Map();

players.set(id, {
  name: "alice",
  x: 16,
  y: 16
});
```

The client sends movement intent.

The server decides the resulting location.

---

# v3 — render shared state

The server can render its own debug view:

```text
................................
................................
..............2.................
................................
..........1.....................
................................
................................
```

This is useful for debugging because the server view shows authoritative state.

The UI is still a separate concern.

---

# State is not presentation

Do not send a rendered grid when the clients can render it themselves.

Send state:

```json
{
  "type": "state",
  "width": 32,
  "height": 32,
  "players": {
    "1": { "x": 10, "y": 12, "symbol": "1" },
    "2": { "x": 18, "y": 7,  "symbol": "2" }
  }
}
```

Each client decides how to display that state.

---

# v4 — broadcast shared state

<div class="cols">
<div class="col">

### One player moves

```text
Client 1
   │
   │ MOVE
   ▼
 Server
```

</div>
<div class="col">

### Everyone receives state

```text
           Server
        ┌────┼────┐
        ▼    ▼    ▼
      C1    C2    C3
```

</div>
</div>

The server sends the same authoritative state to every connected client.

One player's movement becomes visible everywhere.

---

# v4 — broadcast

```js
function broadcast() {
  const data = JSON.stringify({
    type: "state",
    width: WIDTH,
    height: HEIGHT,
    players: Object.fromEntries(players)
  });

  for (const ws of wss.clients)
    if (ws.readyState === WebSocket.OPEN)
      ws.send(data);
}
```

`wss.clients` is the set of connected WebSocket clients.

---

# v4 — every client renders locally

```js
function draw(state) {
  const grid = Array.from(
    { length: state.height },
    () => Array(state.width).fill(" ")
  );

  for (const p of Object.values(state.players))
    grid[p.y][p.x] = p.symbol;

  console.clear();
  console.log(grid.map(row => row.join("")).join("\n"));
}
```

Same state.

Different clients may eventually provide completely different interfaces.

---

# Architecture after v4

```text
              authoritative state
                     Server
                 WebSocket hub
                 /     |     \
                /      |      \
               ▼       ▼       ▼
           Client 1 Client 2 Client 3
               │       │       │
               ▼       ▼       ▼
              UI      UI      UI
```

The server owns reality.

Clients send input and render server state.

---

# What WebSockets give us

- Persistent connection
- Bidirectional communication
- Low message overhead after the handshake
- Server push
- Native browser support
- Works through ordinary HTTP infrastructure
- `wss://` works through TLS and reverse proxies

WebSockets provide communication.

The application still defines the protocol and state model.

---

# Next step — take it onto the Internet

```text
student client
      │
      │ wss://
      ▼
public nginx
TLS termination
      │
      ▼
Node WebSocket server
```

Before opening the server publicly:

- identify clients
- authenticate connections
- validate every message
- reject invalid state changes

---

# References

- RFC 6455 — The WebSocket Protocol
- MDN Web Docs — WebSocket API
- `ws` — WebSocket client and server for Node.js
- Node.js HTTP documentation

