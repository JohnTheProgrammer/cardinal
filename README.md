# Cardinal

A card-game-agnostic, pure-functional rules engine hosting **Magic: The
Gathering**, **Hearthstone**, and **Grand Archive**, with a PixiJS browser
client and a WebSocket match server for online play. npm-workspaces monorepo:
`engine/` (rules), `protocol/` (wire types), `server/` (lobby + host),
`client/` (the app), `assets/` (art crops).

## Run locally

```bash
npm install                          # from the repo root — installs all workspaces

# Play in the browser against the AI (dev server, hot reload):
npm run dev   -w @cardinal/client    # → http://localhost:5173

# Production build + preview:
npm run build -w @cardinal/client    # typecheck + vite build → client/dist/
# NOTE: card art (assets/, gitignored) is baked into the build — fetch it first
# (node engine/scripts/fetch-mtg-art.mjs) or the app ships without images.
npm run preview -w @cardinal/client  # serve the build → http://localhost:4611
```

Useful client URL params: `?seed=<any>` (deterministic match), `?hotseat=1`
(two-seat local), `?fast=N` (speed animations). See `client/README.md`.

## Play online (two players)

The server hosts the lobby and the match over a WebSocket; it does **not** serve
the client (game traffic only). Serve the built app separately — Vite preview in
dev, Caddy on a VPS (see below):

```bash
npm run build   -w @cardinal/client            # build the client
npm start       -w @cardinal/server            # → ws://localhost:4620
npm run preview -w @cardinal/client            # → http://localhost:4611 (app; ws auto-derives)
```

Open the URL, click **Play online ▸**, then create/join a lobby (join-by-code
supported). Each seat sees only its own hand — full truth never crosses the
wire. Matches survive drops/refresh (auto reconnect + resume). To reach a friend
on another network, expose port 4620 via a tunnel — see
**[docs/RUN-REMOTE.md](docs/RUN-REMOTE.md)**.

### Consent takeback ("undo")

Casual online lobbies enable **takebacks** by default (a per-lobby toggle at
creation): either player may press **REQUEST TAKEBACK**, and the host rewinds to
before that player's last action **only if the opponent accepts**. The rewind is
a deterministic replay of the action log minus the tail; the resync flows through
the normal redacted seat feed. Untick the toggle for competitive tables.

## Deploy on a VPS (always-on)

Put it behind **Caddy** (auto-TLS) on a small VPS: Caddy serves the built client
from **`/srv/cardinal`** (not the repo — Caddy runs as the `caddy` user, and a
root under `/root/` 403s) and reverse-proxies the WebSocket to the Node server
(bound to localhost). The client auto-derives `wss://<your-domain>` same-origin,
so there is nothing to configure. Full walkthrough — exact Caddyfile, systemd
unit, ports, the raw-IP fallback, and VPS troubleshooting — in
**[docs/RUN-REMOTE.md § VPS (IONOS)](docs/RUN-REMOTE.md#vps-ionos--a-permanent-always-on-home)**.

```bash
cd ~/cardinal && git pull && npm install
npm run build -w @cardinal/client
sudo rsync -a --delete --chmod=Do+rx,Fo+r client/dist/ /srv/cardinal/
sudo systemctl restart cardinal          # only when server/ or engine/ code changed
```

## Tests

```bash
npm test -w @cardinal/engine                              # full engine rules suite (jest)
npx tsc --noEmit -w @cardinal/client                      # client typecheck
npm run test:headless -w @cardinal/client                 # fast in-process client e2e
npm run test:e2e      -w @cardinal/client                 # browser e2e (Playwright)
```

## Docs

- **[docs/RUN-REMOTE.md](docs/RUN-REMOTE.md)** — hosting a networked match (LAN, tunnel, VPS/Caddy).
- **[docs/DEFERRED-STRENGTHENING.md](docs/DEFERRED-STRENGTHENING.md)** — the deferred-work ledger.
- `engine/CLAUDE.md`, `client/CLAUDE.md` — architecture + agent guides.
- `engine/docs/spec.md`, `engine/docs/patterns.md` — the engine architecture and cross-DSL pattern catalog.
