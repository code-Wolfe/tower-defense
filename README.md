# Tower Defense (CSC 667 Term Project)

Max Cole

## Running it

Needs Node 22.9+ and PostgreSQL.

```bash
createdb tower_defense
npm install
cp .env.example .env
npm run db:init
npm run dev
```

Then open http://localhost:3000.

## Hosting

It's one Node server plus a Postgres database. No build step and no other services.

**Needs:** Node 22.9+ and PostgreSQL.

```bash
git clone <this repo>
cd <repo>
npm install
DATABASE_URL=postgres://user:pass@host/dbname npm start
```

The server creates its tables on startup, so you don't need to run `db:init` first. Settings can go in a `.env` file (see `.env.example`) or be set as environment variables:

| Setting | Needed? | What it does |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `PORT` | no | port to listen on (default 3000) |
| `TRUST_PROXY=1` | if behind nginx or a hosting platform | uses the real player IPs for login rate limiting |
| `DATABASE_SSL=1` | if the database requires SSL | encrypted database connection |

**Behind nginx:** the game uses WebSockets on the same port as the page, so the proxy has to pass the upgrade through:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 300s;
}
```

Over HTTPS, the page automatically connects with `wss://`.

**Notes:**
- Lobbies and games are kept in memory, so run a single instance, and restarting the server ends any games in progress.
- To check it's up: `GET /api/health` returns `{"ok":true,"db":true}`.

---

# Assignment Info

## Term Project 667/867 Internet Applications

For this project you will develop a distributed internet application. It can be a game, community portal, chat integration/interface, or other types of 

The requirements are relatively simple:

1. Must be full-stack app
2. Must traverse NAT (Network Address Translation)
3. Must allow for server push (SSE or WebSockets)
4. Must have multiple users with secure authentication
5. Must include a centralized state, managed by a central server
6. Must includea a specatator mode

Each Deliverable 2, 3, 4 will require a git tag with the milestone.

On presentation day (finals week), we will demo your project.

We will setup your server on a cloud instance, and others can play.

Each Milestone must have a write-up submitted to canvas and code push to Classroom 50 repo.

M1: Already completed. Setup two VMs, communicate between them.
M2: Distributed client/server setup, websocket communication, authentication and session handling.
M3: Stateful management of DB, users, game/app state
M4: Final polish, and presentation

Each deliverable should have:

1. Write-up using our template and explaining what you did, issues, reslutions, and use of AI
2. Code pushed to the Classroom 50 github repo you accecpted in this assignment
3. Tag with the milestone (when done with that milestone)

This repo will be used for M2, M3, and M4. If you work in groups, one of you needs to accept the assignment and then share their repo with the others. If you work together, be sure to list all group members in write-up and code. 

## M2 Rubric (100 Points)

| Category | Points | Description |
|---|---:|---|
| **Distributed Client/Server Architecture** | 20 | Application is divided into working client and server components that communicate across the network. |
| **WebSocket Communication** | 20 | Client and server establish and use WebSocket connections for bidirectional communication. |
| **Authentication** | 15 | Multiple users can securely authenticate with the application. |
| **Session Handling** | 15 | Authenticated user identity and session state are maintained correctly across interactions. |
| **Integration & Functionality** | 10 | Client, server, WebSocket communication, authentication, and sessions work together as an integrated application. |
| **Organization & Code Quality** | 5 | Code is logically organized, readable, and reasonably documented. |
| **Problem Solving & Documentation** | 10 | Write-up clearly describes implementation, problems encountered, resolutions, and use of AI. |
| **Repository & Milestone Tag** | 5 | Current code is pushed to the Classroom 50 repository and tagged for M2. |

**Total: 100 points**

*All team members receive the same grade. Teams are responsible for dividing the work equitably.*
