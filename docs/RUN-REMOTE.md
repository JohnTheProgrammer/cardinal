# Hosting a remote Cardinal match (MTG)

The complete owner's guide to hosting a networked Magic match so a friend on
another network can join and play a full game. MTG is the wired-through online
path; the server can host Hearthstone and Grand Archive too, but the browser's
remote glue for those is still deferred, so the lobby steers online play to MTG.

This guide is honest about the split: **code** is done (lobby, ready, seat
stream, reconnect/resume, join-by-code); **infra** (a router port-forward or a
tunnel) is the part only you can set up for your network.

---

## TL;DR

```bash
# 1. one-time
npm install                       # from the repo root (installs all workspaces)

# 2. build the client
npm run build -w @cardinal/client

# 3. start the match server (WebSocket + /healthz ONLY — it never serves the app)
npm start -w @cardinal/server     # → ws://localhost:4620

# 4. serve the built client SEPARATELY and expose it to your friend:
#    • locally:  npm run preview -w @cardinal/client   (→ http://localhost:4611)
#    • on a VPS: Caddy file_server (see the VPS section) — one origin for app + ws
```

The match server is use-case agnostic: it speaks game traffic (WebSocket) and a
`/healthz` probe, nothing else — it has no knowledge of any client build. Serving
the static app is a separate job (Vite preview in dev, Caddy on a VPS). Both
players open the **client** URL, click **Play online ▸**, connect (the **Server**
field auto-fills the ws address), and browse for the lobby or paste a **join
code**.

---

## The pieces

| Piece | What it is | Command |
|------|-----------|---------|
| Client | The PixiJS app the players see | `npm run build -w @cardinal/client` → `client/dist/` |
| Server | WebSocket lobby + match host | `npm start -w @cardinal/server` |
| Transport | How the two machines reach the server | router port-forward **or** a tunnel |

The server speaks WebSocket + a `/healthz` probe **on one port** (default `4620`,
override with `PORT`/`HOST`). It does **not** serve the client — that is a
separate concern. Serve the built app yourself: `npm run preview -w @cardinal/client`
(→ `:4611`) in dev, or Caddy's `file_server` on a VPS. The in-app **Server** field
auto-derives the ws address from the page (see the wss note below); a Caddy front
door that also reverse-proxies the ws gives app + socket a **single origin**,
which is what makes the tunnel/VPS story simple.

Env vars: `PORT` (default 4620), `HOST` (default `localhost`; `0.0.0.0` to accept
LAN/tunnel traffic — `npm run start:lan` sets it), `RESUME_GRACE_MS` (how long a
dropped match is held open for reconnect, default 5 min).

---

## Same machine (fastest smoke test)

Two processes: the ws server, and the client served by Vite.

```bash
npm start        -w @cardinal/server     # ws://localhost:4620
npm run dev      -w @cardinal/client     # http://localhost:5173  (or: npm run preview → :4611)
```

Open `http://localhost:5173/` in two browser tabs (or two profiles). Play online ▸
→ Connect (the **Server** field auto-fills `ws://localhost:4620` — the client
maps a `:4611`/`:5173` page to the ws server on `:4620`) → one tab **Create
lobby**, the other **Join** → both **Ready**.

## Same wifi / LAN (two devices in your home)

Serve the built client on the LAN AND run the ws server on `0.0.0.0`:

```bash
npm run build   -w @cardinal/client
HOST=0.0.0.0 npm start -w @cardinal/server            # ws on 0.0.0.0:4620 (or: npm run start:lan)
npm run preview -w @cardinal/client -- --host 0.0.0.0 # app on 0.0.0.0:4611
```

Find the host machine's LAN IP (e.g. `192.168.1.50`). Both devices open
`http://192.168.1.50:4611/`; the **Server** field auto-fills
`ws://192.168.1.50:4620` (the client points a `:4611` page at `:4620`), so it
just works. (Prefer one origin? Put the LAN behind the `:80` Caddyfile from the
VPS section instead — then both devices use a single `http://192.168.1.50/`.)

**Firewall:** binding to `0.0.0.0` is not enough — the OS firewall must accept
inbound TCP on BOTH ports (the app and the ws). One-time:

```bash
sudo ufw allow 4611/tcp && sudo ufw allow 4620/tcp   # Linux (ufw)
# macOS: System Settings → Network → Firewall → allow the node process
# Windows: allow node.exe on Private networks in Windows Defender Firewall
```

---

## Over the internet (your friend is on another network)

Your friend cannot reach your `192.168.x.x` address. Pick one:

### Option A — Tunnel (recommended, no router changes)

A tunnel gives you a public **https** URL that forwards to ONE local port. Since
the app and the socket are now separate services, first put them behind a single
local origin with the `:80` Caddyfile from the VPS section (Caddy serves
`client/dist` and reverse-proxies the ws to `localhost:4620`), then tunnel that
one port. The app loads over https and its socket upgrades to **wss on the same
host**, no extra config.

```bash
# 0. one local origin for app + ws: run the :80 Caddyfile (see VPS section) and
#    the match server (npm start -w @cardinal/server). Then tunnel port 80:

# cloudflared (Cloudflare Tunnel) — quick, no account for a trycloudflare URL:
cloudflared tunnel --url http://localhost:80
# → https://random-words.trycloudflare.com

# ngrok:
ngrok http 80
# → https://xxxx.ngrok-free.app
```

Send your friend the https URL. Both open it → Play online ▸ → the **Server**
field already defaults to the correct `wss://<that-host>` (the client mirrors the
page scheme — see below). Connect, create/join, ready. (No Caddy? Tunnel the Vite
preview instead and type the ws server's own `wss://` host into the **Server**
field — but the single-origin Caddy path is simpler.)

### Option B — Tailscale (private mesh, no public exposure)

Install Tailscale on both machines (both join your tailnet). Serve the client on
`0.0.0.0` (`npm run preview -w @cardinal/client -- --host 0.0.0.0`) and run the
match server with `HOST=0.0.0.0`. Your friend opens
`http://<your-tailscale-ip>:4611/`; the **Server** field auto-fills
`ws://<your-tailscale-ip>:4620`. No firewall/port-forward, but both must be on
your tailnet.

### Option C — Router port-forward (most manual)

Put the LAN behind the `:80` Caddyfile (app + ws on one origin), forward external
TCP `80` → your host's LAN IP `:80`, then share `http://<your-public-ip>/`.
Downsides: exposes the port publicly, your ISP may block inbound or rotate your
IP, and it's plain `ws://` (no TLS). Prefer a tunnel.

### The wss requirement (read this if connecting fails on https)

Browsers **block a plain `ws://` socket from a page served over `https://`**
(mixed content). So when the client is hosted over https (any tunnel), the socket
**must** be `wss://`. The client handles this automatically: `defaultServerUrl()`
mirrors the page scheme — `https:` → `wss:`, `http:` → `ws:` — and reuses the
page's host/port. If you override the **Server** field manually on an https page,
you must type a `wss://` URL. A single-origin Caddy front door (Option A, the VPS
section) makes this a non-issue: the default is already right.

---

## VPS (IONOS) — a permanent always-on home

A tunnel is per-session; a VPS gives the match a fixed public address that is
always up. This is the setup for a small IONOS VPS (any Ubuntu/Debian box is
identical) with a domain, using **Caddy** as the front door: Caddy serves the
built client as static files and reverse-proxies the WebSocket to the Node match
server. Caddy gets a free auto-renewing TLS cert from Let's Encrypt, so the app
is `https://` and the socket is `wss://` — same origin, zero client config.

### Ports

| Port | Who | Exposed? |
|------|-----|----------|
| 80 / 443 | Caddy (HTTP→HTTPS redirect + TLS) | **public** (open in the firewall) |
| 4620 | Node match server (`ws` + `/healthz`) | **localhost only** — Caddy reaches it, the internet does not |

Bind the Node server to `localhost` so the only way in is through Caddy (TLS).

### 1. Deploy / update the code

Caddy serves the client from **`/srv/cardinal`**, not the repo. Caddy runs as
the unprivileged `caddy` user; a site root under `/root/` **403s** ("access was
denied") because `/root` is mode `700` and `caddy` can't traverse into it —
hit live. The repo stays wherever you cloned it (`~/cardinal`); every deploy
copies the fresh `client/dist/` out to `/srv/cardinal` for Caddy to serve.

```bash
# one-time: clone the repo, and create the serve directory
git clone <your-repo-url> ~/cardinal
sudo mkdir -p /srv/cardinal
```

**The canonical update ritual** — run every deploy, one line at a time (pasting
the whole block into some VPS shells silently drops lines — hit live):

```bash
cd ~/cardinal && git pull && npm install
node engine/scripts/fetch-mtg-art.mjs   # first time only, or rsync assets/ in —
                                        # art is BAKED INTO THE BUILD (assets/ is
                                        # gitignored); an assets-less build ships
                                        # with no card images
npm run build -w @cardinal/client
sudo rsync -a --delete --chmod=Do+rx,Fo+r client/dist/ /srv/cardinal/
sudo systemctl restart cardinal          # only when server/ or engine/ code changed
```

`--chmod=Do+rx,Fo+r` guards against a restrictive root umask leaving the
copied files unreadable by `caddy` even when the directory itself is right. A
client-only change needs just the rsync — `restart cardinal` only bounces the
WebSocket/match process, it does not touch the static files and it does
**not** reload Caddy (see the Caddyfile section below).

### 2. Run the match server (localhost:4620)

Bound to localhost — only Caddy talks to it. Pick **systemd** (survives reboots)
or **tmux** (quick and dirty).

**systemd** — `/etc/systemd/system/cardinal.service`:

```ini
[Unit]
Description=Cardinal match server
After=network.target

[Service]
Type=simple
# ── User ──────────────────────────────────────────────────────────────────────
# LEAVE THIS COMMENTED to run as root (the default when the unit names no User),
# which is what a fresh IONOS/root VPS uses. Only uncomment with a REAL account
# name — the literal placeholder below is NOT a user and makes systemd fail the
# unit with status=217/USER. Do NOT paste `youruser` verbatim.
# User=REPLACE_WITH_A_REAL_ACCOUNT_OR_DELETE_THIS_LINE
WorkingDirectory=/root/cardinal
Environment=HOST=localhost
Environment=PORT=4620
# nvm installs put node/npm under ~/.nvm and rely on PATH; systemd runs with a
# BARE PATH (/usr/bin:/bin only). npm's `#!/usr/bin/env node` shebang then can't
# find `node` and the unit dies with status=127. Put the nvm bin dir first so the
# shebang resolves. Find vXX with `dirname $(which node)` (e.g. v20.11.1).
Environment=PATH=/root/.nvm/versions/node/vXX/bin:/usr/bin:/bin
# optional: hold dropped matches open longer (ms). Default 5 min.
# Environment=RESUME_GRACE_MS=600000
# Use the ABSOLUTE npm path (same nvm bin dir) — systemd won't search PATH for it.
ExecStart=/root/.nvm/versions/node/vXX/bin/npm start -w @cardinal/server
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

> **Two gotchas hit live, both above:** (1) a nvm install needs `Environment=PATH=…/nvm/…/bin:…` or npm's `env node` shebang exits **127** under systemd's bare PATH; (2) leave `User=` commented (root) or set a REAL account — the literal `youruser` placeholder exits **217/USER**.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now cardinal
sudo systemctl restart cardinal        # after each deploy
journalctl -u cardinal -f              # logs
```

**tmux** (alternative):

```bash
tmux new -s cardinal
HOST=localhost PORT=4620 npm start -w @cardinal/server
# detach: Ctrl-b d   — reattach: tmux attach -t cardinal
```

Note: the Node server hosts ONLY the WebSocket (and `/healthz`) — it never serves
the client. **Caddy** owns `/srv/cardinal` (the rsynced copy of `client/dist/`),
so the deploy ritual's rsync step must have run for Caddy to serve it.

### 3. The Caddyfile (serve dist/ + proxy the ws)

Install Caddy (`sudo apt install caddy` from the official Caddy apt repo — it
ships its own systemd service). Write `/etc/caddy/Caddyfile`.

The client opens its socket **same-origin at the root path** (no path prefix):
`defaultServerUrl()` derives `wss://<page-host>/` from the page URL. So Caddy
must reverse-proxy the WebSocket by matching the **upgrade header**, not a path —
static files and the ws share the `/` path, and the header matcher is what
separates them. The canonical config is a **`:80` catch-all site** that works for
raw-IP hosting (no domain, no DNS) as well as a domain:

```caddy
:80 {
    encode gzip

    # The match feed: WebSocket upgrades → the Node server on localhost:4620.
    # The client connects to ws(s)://<host>/ at the ROOT path, so match the
    # upgrade by HEADER, not by a path prefix (there is no /ws path to match).
    @ws {
        header Connection *Upgrade*
        header Upgrade    websocket
    }
    reverse_proxy @ws localhost:4620

    # Everything else = the built client. Root is /srv/cardinal, NOT a repo path —
    # Caddy runs as the `caddy` user and a root under /root/ 403s (mode 700, hit
    # live). Deploy rsyncs client/dist/ out to /srv/cardinal; see § Deploy above.
    # SPA-fallback unknown routes to index.html so deep links (?game=…) resolve.
    root * /srv/cardinal
    try_files {path} /index.html
    file_server
}
```

**Domain variant (auto-TLS):** replace the first line `:80 {` with
`your.domain.com {` (point the domain's DNS **A record** at the VPS IP first) —
Caddy then fetches a free Let's Encrypt cert and the app is `https://` + `wss://`
with no other change. A free dynamic-DNS name (e.g. [DuckDNS](https://www.duckdns.org/))
works identically — it's a one-line swap for real auto-TLS instead of the
raw-IP setup below.

```bash
sudo systemctl reload caddy            # apply — REQUIRED after any Caddyfile edit.
# `systemctl restart cardinal` does NOT reload Caddy — they're separate units.
# Conflating the two (editing the Caddyfile, then only restarting cardinal,
# and wondering why nothing changed) cost 30 min live.
```

That's it. Open the site → **Play online ▸**. On the `:80` raw-IP setup the page
is `http://<vps-ip>/` and the **Server** field auto-fills `ws://<vps-ip>` (same
origin, root path); on the domain variant it's `https://` → `wss://your.domain.com`.
Either way `defaultServerUrl()` mirrors the page scheme (`https→wss`, `http→ws`)
and reuses the origin host with **no port**, so the socket upgrades right back
through Caddy to the Node server on localhost:4620. Nothing to type.

### Raw IP, no domain (the `:80` config already covers this)

Let's Encrypt only issues certs for **domains**, not bare IPs, so auto-TLS needs
a hostname. But the **canonical `:80` catch-all Caddyfile above already serves a
bare IP** — deploy it unchanged and players open `http://<vps-ip>/`. The page is
`http`, so the client picks `ws://<vps-ip>` (same origin, root path) — no
mixed-content block, no cert needed. Fine for friends; unencrypted, so not for
anything sensitive. Prefer the domain variant (one-line change, real TLS) when
you have a hostname.

- **Caddy internal cert** (`tls internal`) gives HTTPS on an IP but with a
  self-signed CA browsers reject for `wss://` unless each client imports the CA —
  not worth it. Get a cheap domain (or a free one) and use the auto-TLS path
  above instead.
- **Browsers can silently upgrade the URL to https** (HSTS preload lists,
  extensions, autocomplete history) even though you typed `http://<vps-ip>/` —
  it then fails with no cert on a bare IP. Hit live. Fix: retype
  `http://<vps-ip>` fresh in the address bar, or open a private/incognito
  window. A free domain (DuckDNS, see above) sidesteps this entirely by making
  real auto-TLS one line away.

Open the public port in the IONOS firewall (cloud panel) **and** the OS firewall
(`sudo ufw allow 80,443/tcp`; Caddy fronts both the app and the ws, so `4620`
stays localhost-only).

### Troubleshooting the VPS (all of the below hit live)

- **403 "access was denied"** — Caddy (running as the `caddy` user) can't read
  or traverse the site root. Diagnose as `caddy`, not as yourself/root:
  `sudo -u caddy ls <siteroot>`. If that errors, the root is wrong or
  unreadable — serve from `/srv/cardinal` (§ Deploy above), not a path under
  `/root/`.
- **Config edits seem ignored** — ask the *running* Caddy what it actually
  loaded, don't trust the file on disk:
  `curl -s localhost:2019/config/apps/http/servers | python3 -m json.tool | grep -E 'root|dial'`.
  If it still shows the old root/upstream, the reload never fired —
  `sudo systemctl reload caddy`. Also sanity-check the file itself:
  `sudo caddy validate --config /etc/caddy/Caddyfile`.
- **Reachable locally but not from outside** — compare
  `curl -s -o /dev/null -w '%{http_code}\n' http://localhost/` run on the VPS
  against the same `curl` against the **public IP from another machine**. If
  local works and remote doesn't, it's a firewall: check the hosting panel's
  firewall (IONOS opens 80/443 by default — verify) and the OS firewall
  (`sudo ufw status`); also rule out the browser https auto-upgrade above.
- **systemd exit 127** — npm's `#!/usr/bin/env node` shebang can't find `node`
  on systemd's bare PATH (nvm installs aren't on it). Fix:
  `Environment=PATH=<nvm bin dir>:/usr/bin:/bin` in the unit (§ 2 above).
- **systemd exit 217/USER** — the `User=` line still has a placeholder that
  isn't a real account. Leave `User=` commented (runs as root) or replace it
  with a real account name — never paste the placeholder verbatim (§ 2 above).
- **Multi-line paste drops commands** — pasting a whole command block into the
  VPS shell can silently swallow lines mid-paste. Run deploy commands one line
  at a time.

---

## What each player does in the UI (with join-by-code)

1. Open the shared URL. Click **Play online ▸**.
2. **Connect** — the **Server** field is pre-filled correctly (mirrors the page
   scheme/host). Set a display name. Click **Connect**.
3. **Host** clicks **Create lobby** (optionally ticking **Private — join by code
   only**, and picking a deck/seed). The room shows a **Share code** with a
   **Copy code** button — send it to your friend.
4. **Friend** either sees the lobby in the browse list and clicks **Join**, or
   pastes the share code into **Join by code** and clicks **Join by code**
   (required for a private lobby, which is hidden from the browse list).
5. Both pick their deck, then click **Ready**. The match starts automatically
   when both seats are ready.

Each seat sees only its own hand and view — full truth never crosses the wire.

---

## Reconnect & resume (automatic)

If a socket drops mid-match (wifi blip, laptop sleep, an accidental page
refresh), the match is **not** lost:

- The server holds the match open for a grace window (`RESUME_GRACE_MS`, default
  5 min) instead of ending it. The opponent sees a "disconnected — holding the
  match open" notice.
- The client auto-reconnects with backoff and resumes the same seat, replaying
  whatever it missed. You'll see "Connection lost — reconnecting…" then
  "Reconnected."
- A full **page refresh** also resumes: the match id + seat token are mirrored
  into `sessionStorage`, so reopening the URL reconnects to the same match.
- Only when the grace window truly expires does the match end with the terminal
  screen.

---

## Troubleshooting

- **"Could not reach the server."** — the URL/host/port is wrong, the server
  isn't running, or a firewall is dropping the port. Confirm the server is up:
  `curl http://<host>:4620/healthz` should return JSON.
- **Connects on http but not on the tunnel** — you're on https; the socket must
  be `wss://`. Use the default (single-origin) or type a `wss://` URL.
- **Friend can't see the lobby** — it's private (by design). Use the share code
  and **Join by code**.
- **"Deck rejected: …"** — the deck fails MTG legality (60+ cards, ≤4 copies of a
  non-basic). The message names the exact reason; fix it in the deck builder.
- **Match won't start** — both seats must have a legal deck AND be Ready.

---

## Is it code or infra?

| Concern | Owner |
|--------|-------|
| Lobby, ready, seat streaming, redaction | **code** (done) |
| Join-by-code, private lobbies, deck preview | **code** (done) |
| Reconnect / resume across drops & refresh | **code** (done) |
| wss when https-hosted | **code** (default mirrors scheme) |
| Serving the static client | **infra** (Vite preview in dev; Caddy `file_server` on a VPS — the match server never serves it) |
| One origin for app + socket | **infra** (a Caddy front door proxies the ws) |
| Reaching your machine from another network | **infra** (tunnel / port-forward / tailscale) |
| Firewall allowing the port | **infra** (your OS/router) |
| TLS certificate for a public URL | **infra** (the tunnel/Caddy provides it) |
