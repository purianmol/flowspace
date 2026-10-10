# Flowspace

A collaborative, real-time project board — a mini Linear/Trello. Multiple people
work on the same board at once: create lists, add cards, drag cards between lists,
and **every change appears instantly for everyone** viewing the board (no refresh),
powered by Socket.io rather than polling. Every action is recorded in a live
**activity history**, and simultaneous edits to the same card are reconciled with
**optimistic concurrency control**.

**Stack:** MongoDB · Express · React (Vite) · Node.js · Socket.io · JWT auth · Tailwind CSS

---

## Highlights

- **Auth & permissions** — JWT (bcrypt-hashed passwords); board **owner** vs **member** roles, with owner-managed membership (invite by email/name search, promote co-owners, remove).
- **Live presence** — every connected collaborator appears on the board header (green dot = online now), driven by Socket.io.
- **Boards / lists / cards** — full CRUD with drag-and-drop, backed by fractional-position ordering (O(1) reorders).
- **Real-time sync** — one person moves a card, everyone sees it instantly. "Commit then broadcast": the DB stays the single source of truth.
- **Activity history** — a durable, live feed of who did what and when, per board.
- **Conflict resolution** — optimistic edits with a version check; concurrent edits surface a merge prompt instead of silently clobbering.
- **Editorial UI** — a warm "paper" theme (Fraunces serif + Inter), colored columns, index-card styling.

**Tests:** 55 passing across auth, boards/RBAC, lists/cards, conflicts, activity,
cookie sessions, validation, and pagination (`npm test`).

### Production hardening

| Concern | Approach |
|---------|----------|
| **Auth storage** | JWT in an **httpOnly cookie** — not readable by page JS (XSS-safe). `SameSite=Lax` for same-origin deploys, `SameSite=None; Secure` for the Vercel → Render split. Bearer header still accepted for API/test clients. |
| **Brute force** | `express-rate-limit` on `/auth/login` and `/auth/register` (per-IP window; disabled under test). |
| **Input validation** | **Zod** schemas validate/normalize every mutating request body before it reaches a controller; failures return `400`. |
| **Pagination** | Boards use `limit`/`offset`; the activity feed uses **cursor pagination** (`_id`-based) with `nextCursor`. |
| **Atomic deletes** | Board deletion cascades lists/cards/activity inside a **MongoDB transaction**, with a sequential fallback on single-node deployments. |
| **Horizontal scaling** | Socket.io uses a **Redis pub/sub adapter** when `REDIS_URL` is set, so `board:<id>` rooms broadcast across instances. |
| **Reconnect resync** | On socket reconnect, the client re-joins the room **and re-fetches board + history**, so events missed while offline are recovered (not silently dropped). |
| **CORS** | Locked to `CLIENT_ORIGIN` with `credentials: true` (required for the cookie); Socket.io uses the same allow-list. |

**Out of scope** (would matter for a real deployment, intentionally omitted here):
password reset / account recovery, email verification, and refresh-token rotation.

---

## Quick start

Requires **Node ≥ 20**. No database install needed for local dev.

```bash
git clone <repo> && cd flowspace
npm install
npm run dev:server     # API  → http://localhost:4000
npm run dev:client     # web  → http://localhost:5173   (separate terminal)
```

Open **http://localhost:5173** and sign up — your account persists across
restarts (see [Database](#database) below).

### Database

- **Zero-setup dev mode (default):** with no `MONGO_URI`, the server runs a local
  MongoDB backed by `mongodb-memory-server`, pointed at an **on-disk path**
  (`.data/db`) with a fixed database name — so **your accounts and boards persist
  across restarts**. Delete `.data/` to reset.
- **Bring your own:** copy `.env.example` → `.env` and set `MONGO_URI`
  (MongoDB Atlas free tier or a local `mongod`) plus `JWT_SECRET`. Required in
  production.

Health check: `curl http://localhost:4000/health` → `{"status":"ok"}`

### Tests

```bash
npm test        # server suite, runs against an in-memory MongoDB
```

---

## How it works

### Real-time sync — "commit then broadcast"

Sockets carry *notifications of committed changes*, never the writes themselves.
The REST layer stays the single source of truth:

1. A socket authenticates on the handshake with the **same JWT** as the REST API.
2. Opening a board joins the room `board:<id>` — only after the server re-checks membership.
3. After any successful mutation, the controller emits to that room
   (`card:created`, `card:updated`, `card:deleted`, `list:*`, `activity:created`).
4. Clients apply events **idempotently by id**, so every viewer — including the
   originator — converges on server state with no double-applies.

```mermaid
sequenceDiagram
    actor A as User A
    actor B as User B
    participant API as Express API
    participant DB as MongoDB
    participant Room as Socket.io room

    A->>API: PATCH /cards/:id (move)
    API->>DB: write (commit)
    DB-->>API: ok
    API-->>A: 200 + updated card
    API->>Room: emit card:updated
    Room-->>A: card:updated
    Room-->>B: card:updated
    Note over A,B: both converge on server state — no refresh
```

### Optimistic UI + conflict resolution

Card edits apply **optimistically** (instant, then reconciled with the server;
rolled back if the request fails). Concurrent edits are caught with
optimistic concurrency control:

- Every card carries a `version` that increments on each edit.
- A content edit sends the version the client last saw. If the card changed in
  the meantime, the server rejects with **HTTP 409** and returns the current card.
- The client shows a **merge prompt** (their version vs. yours): *keep theirs*, or
  *overwrite* (which re-applies the edit on top of the now-current version).
- Card *moves* skip the version check — they're last-writer-wins, the right
  semantics for reordering.

### Ordering

Lists and cards use a **float `position`**. Moving an item sets its position to
the midpoint of its new neighbors — an O(1) write that never re-indexes siblings.

### Activity history

Every list/card mutation and member change appends an `Activity` (actor, type,
human-readable text, timestamp) and broadcasts it live to the board room. The
client shows it in a slide-in **History** panel that updates in real time.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser — React SPA (Vite)"]
        UI["Pages & components<br/>drag-and-drop · History panel"]
        Axios["axios — REST<br/>httpOnly cookie"]
        WS["socket.io-client"]
        UI --> Axios
        UI --> WS
    end

    subgraph Server["Node.js server (Express)"]
        REST["REST API<br/>rateLimit · Zod · requireAuth · RBAC"]
        Ctrl["Controllers"]
        IO["Socket.io<br/>JWT handshake · board rooms"]
        REST --> Ctrl
        Ctrl -->|emit change| IO
    end

    DB[("MongoDB<br/>User · Board · List · Card · Activity")]
    Redis[("Redis — optional<br/>pub/sub adapter")]

    Axios -->|JSON over HTTP| REST
    WS <-->|WebSocket| IO
    Ctrl -->|"read / write — source of truth"| DB
    IO -.->|multi-instance fan-out| Redis
    IO -->|broadcast to room| WS
```

The write path is the single source of truth: a REST mutation commits to MongoDB,
**then** the controller emits a change event to the board's Socket.io room, and
every connected client reconciles. Redis is only needed to fan those broadcasts
out across multiple server instances.

```
flowspace/                 npm workspaces monorepo (ESM)
├─ server/                    Express + Mongoose + Socket.io + JWT
│  └─ src/
│     ├─ models/              User, Board, List, Card, Activity
│     ├─ controllers/         auth, board, list, card
│     ├─ middleware/          requireAuth, board/resource access (RBAC)
│     ├─ sockets/             JWT-authed handshake + board rooms
│     └─ utils/               token, positions, emit, activity
└─ client/                    React + Vite + Tailwind v4 + @dnd-kit + socket.io-client
   └─ src/
      ├─ pages/               Login, Register, BoardsList, BoardView
      ├─ components/          board, list, card, modals, ActivityPanel
      ├─ context/             AuthContext
      └─ api/ · socket.js     axios (withCredentials) + shared socket
```

### Data model

| Model | Fields |
|-------|--------|
| **User** | name, email (unique), passwordHash (bcrypt) |
| **Board** | title, owner, `members: [{ user, role: owner\|member }]` |
| **List** | board, title, `position` (float) |
| **Card** | board, list, title, description, `position`, `version`, createdBy |
| **Activity** | board, actor, actorName, type, text, createdAt |

Cards reference their board directly, so a whole board loads in one indexed query
and the socket room is simply `board:<id>`.

### Auth & permissions

JWT bearer tokens. `requireAuth` verifies the token and loads the user. Board
routes authorize against membership: an **owner** can rename/delete the board and
manage members; a **member** can edit lists and cards.

---

## API

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST   | `/api/auth/register`              | —         | Create an account, returns a JWT |
| POST   | `/api/auth/login`                 | —         | Log in, sets session cookie |
| POST   | `/api/auth/logout`                | —         | Clear the session cookie |
| GET    | `/api/auth/me`                    | JWT       | Current user |
| GET    | `/api/boards?limit&offset`        | member    | Boards the caller belongs to (paginated) |
| POST   | `/api/boards`                     | JWT       | Create a board (creator = owner) |
| GET    | `/api/boards/:id`                 | member    | Board hydrated with its lists + cards |
| GET    | `/api/boards/:id/activity?cursor&limit` | member | Activity feed (newest first, cursor-paginated) |
| PATCH  | `/api/boards/:id`                 | **owner** | Rename the board |
| DELETE | `/api/boards/:id`                 | **owner** | Delete board — cascades lists, cards, activity, and kicks viewers |
| POST   | `/api/boards/:id/members`         | **owner** | Add a member by email |
| PATCH  | `/api/boards/:id/members/:userId` | **owner** | Promote/demote a member (owner ↔ member) |
| DELETE | `/api/boards/:id/members/:userId` | **owner** | Remove a member |
| GET    | `/api/users/search?q=`            | JWT       | Find users to invite (name/email search) |
| POST   | `/api/boards/:id/lists`           | member    | Add a list |
| PATCH  | `/api/lists/:id`                  | member    | Rename / reorder a list |
| DELETE | `/api/lists/:id`                  | member    | Delete a list (cascades its cards) |
| POST   | `/api/lists/:id/cards`            | member    | Add a card |
| PATCH  | `/api/cards/:id`                  | member    | Edit / move / reorder a card |
| DELETE | `/api/cards/:id`                  | member    | Delete a card |
| GET    | `/health`                         | —         | Liveness check |

**Reordering:** `PATCH` a list/card with either an explicit `position` (float) or
`before`/`after` neighbor positions — the server places the item at their midpoint.
**Move a card across lists:** include the target `list` id.
**Edit safely:** include the `version` you last saw; a stale version returns `409`.

---

## Deploy (Vercel + Render + MongoDB Atlas)

The React client is hosted on **Vercel** and the Express/Socket.io API on
**Render**. They run on different origins, so:

- the client sends REST and WebSocket traffic to the Render service using
  `VITE_API_URL`;
- the server allows that origin in CORS via `CLIENT_ORIGIN`;
- the auth cookie automatically switches to `SameSite=None; Secure` when
  `CLIENT_ORIGIN` is set in production, so it is sent cross-site.

### 1. MongoDB Atlas (database)

Create a free M0 cluster, add a database user, allow network access from
anywhere (`0.0.0.0/0`), and copy the connection string. Append the database name
(e.g. `.../flowspace`). Keep it handy for both hosts.

### 2. Render (API + Socket.io)

1. In Render, create a new **Blueprint** and connect this repository. It reads
   [`render.yaml`](render.yaml) and provisions a Node web service
   (`npm install` → `npm start --workspace server`) with a `/health` check.
2. In the service's **Environment**, set:
   - `MONGO_URI` — your Atlas connection string.
   - `CLIENT_ORIGIN` — the Vercel app origin (step 3), e.g.
     `https://<your-app>.vercel.app` (no trailing slash). Use your custom domain
     instead if you add one.
   - `JWT_SECRET` — generated automatically by the blueprint; override it if
     you prefer your own long random value.
   - `NODE_ENV=production` — preset by the blueprint.
3. Deploy and note the Render service URL — the Vercel app needs it next.

### 3. Vercel (React client)

1. Create a new Vercel project and import this repository.
2. Set **Root Directory** to `client` (the Vite app lives there). Vercel detects
   Vite automatically; if asked, use build command `npm run build` and output
   directory `dist`. The committed `client/vercel.json` supplies the SPA
   fallback so client-side routes like `/board/:id` work on refresh.
3. Add an environment variable:
   - `VITE_API_URL` = `https://<your-render-service>.onrender.com/api`
     (include `/api`; the socket origin is derived from it).
4. Deploy. Open the Vercel URL, sign up, and create a board — REST, cookies, and
   live Socket.io updates all route to Render.

### Environment variable reference

| Host | Variable | Purpose |
|------|----------|---------|
| Render | `MONGO_URI` | MongoDB Atlas connection string (required in production) |
| Render | `JWT_SECRET` | Signs auth tokens (required in production) |
| Render | `CLIENT_ORIGIN` | Vercel origin allowed by CORS/Socket.io; enables cross-site cookies |
| Render | `REDIS_URL` | Optional Socket.io Redis adapter for multiple instances |
| Render | `COOKIE_SAMESITE` | Optional override (`lax`/`none`); auto-selected from `CLIENT_ORIGIN` |
| Vercel | `VITE_API_URL` | Render API base URL, including `/api` |

No `.env` file is committed or needed for production — secrets and URLs are set
in the Render and Vercel dashboards. Locally, `.env` is gitignored; copy the
example files when you want to override defaults.

### Can I reuse existing free tiers?

Yes. If you already use the free plans for another app, you can host this one on
the same accounts, with a few limits to keep in mind:

- **MongoDB Atlas:** an M0 cluster allows one free cluster *per project*, so
  either create a new project (with its own free M0) or reuse your existing
  cluster with a **separate database name** (e.g. `flowspace`) and a dedicated
  database user. The M0 limits (512 MB, 100 ops/sec, shared RAM) are shared with
  any other databases on that cluster.
- **Render:** the 750 free instance hours per month are shared by all free web
  services in a workspace. One always-on service uses almost all of them
  (~730 h/month), so a second free service that never sleeps can exhaust the
  allowance. Free services sleep after 15 minutes idle, and sleeping uses no
  hours — low-traffic apps usually fit, but consider upgrading if both need to
  stay awake.
- **Vercel:** the Hobby plan supports multiple projects, so reusing your account
  is fine.

### Local development

Keep `VITE_API_URL` unset (or empty in `client/.env`) so Vite proxies `/api` and
`/socket.io` to `localhost:4000`. Copy `.env.example` → `.env` at the repo root
to configure the server. Run `npm run dev:server` and `npm run dev:client` in
separate terminals.

> Prefer a single origin? You can still host everything from Render: build the
> client in the service (`npm install --include=dev && npm run build --workspace
> client`) and leave `CLIENT_ORIGIN` unset so `SameSite=Lax` applies. The server
> serves `client/dist` automatically when that build exists.

## Roadmap

- [x] Auth (JWT) + owner/member RBAC
- [x] Boards / lists / cards CRUD + drag-and-drop
- [x] Real-time sync (Socket.io)
- [x] Optimistic UI + conflict resolution
- [x] Persistent local database + activity history
- [x] Hardening — httpOnly-cookie auth, rate limiting, Zod validation, pagination, transactional deletes, Redis scaling
- [x] Deploy config — Vercel client + Render API blueprint + MongoDB Atlas
- [x] Member management UI — invite (search), promote co-owners, remove (API + panel)
- [ ] Password reset / email verification (out of scope — see above)

---

## License

Released under the [MIT License](LICENSE).
