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

# 2. build the client (so the server can host it on one port)
npm run build -w @cardinal/client

# 3. start the server (serves the app AND the WebSocket on one port)
npm start -w @cardinal/server     # → http://localhost:4620/

# 4. expose port 4620 to your friend (pick ONE of the options below)
```

Then both players open the exposed URL, click **Play online ▸**, connect, and
either browse for the lobby or paste a **join code**.

---

## The pieces

| Piece | What it is | Command |
|------|-----------|---------|
| Client | The PixiJS app the players see | `npm run build -w @cardinal/client` → `client/dist/` |
| Server | WebSocket lobby + match host | `npm start -w @cardinal/server` |
| Transport | How the two machines reach the server | router port-forward **or** a tunnel |

The server speaks HTTP and WebSocket **on the same port** (default `4620`,
override with `PORT`/`HOST`). If `client/dist/` exists it serves the built app
there too — so a single exposed port gives your friend both the app and its
socket, **same origin**. That single-origin property is what makes the tunnel
story simple (see wss note below). If you skip the build, the server still runs;
you'd then serve the client separately (e.g. `npm run preview -w @cardinal/client`
on `:4611`) and each player points the in-app **Server** field at the ws server.

Env vars: `PORT` (default 4620), `HOST` (default `localhost`; `0.0.0.0` to accept
LAN/tunnel traffic — `npm run start:lan` sets it), `RESUME_GRACE_MS` (how long a
dropped match is held open for reconnect, default 5 min).

---

## Same machine (fastest smoke test)

```bash
npm run build -w @cardinal/client
npm start -w @cardinal/server        # http://localhost:4620/
```

Open `http://localhost:4620/` in two browser tabs (or two profiles). Play online ▸
→ Connect (the default `ws://localhost:4620` is filled in) → one tab **Create
lobby**, the other **Join** → both **Ready**.

## Same wifi / LAN (two devices in your home)

```bash
npm run build -w @cardinal/client
HOST=0.0.0.0 npm start -w @cardinal/server     # (or: npm run start:lan)
```

Find the host machine's LAN IP (e.g. `192.168.1.50`). Both devices open
`http://192.168.1.50:4620/`. The in-app **Server** field defaults to the page's
host, so it just works.

**Firewall:** binding to `0.0.0.0` is not enough — the OS firewall must accept
inbound TCP on the port. One-time, per port:

```bash
sudo ufw allow 4620/tcp     # Linux (ufw)
# macOS: System Settings → Network → Firewall → allow the node process
# Windows: allow node.exe on Private networks in Windows Defender Firewall
```

---

## Over the internet (your friend is on another network)

Your friend cannot reach your `192.168.x.x` address. Pick one:

### Option A — Tunnel (recommended, no router changes)

A tunnel gives you a public **https** URL that forwards to your local `:4620`.
Because the server hosts the app and the socket on the same port, the whole thing
comes down that one tunnel — the app loads over https and its socket upgrades to
**wss on the same host**, no extra config.

```bash
# cloudflared (Cloudflare Tunnel) — quick, no account for a trycloudflare URL:
cloudflared tunnel --url http://localhost:4620
# → https://random-words.trycloudflare.com

# ngrok:
ngrok http 4620
# → https://xxxx.ngrok-free.app
```

Send your friend the https URL. Both open it → Play online ▸ → the **Server**
field already defaults to the correct `wss://<that-host>` (the client mirrors the
page scheme — see below). Connect, create/join, ready.

### Option B — Tailscale (private mesh, no public exposure)

Install Tailscale on both machines (both join your tailnet). Start the server
with `HOST=0.0.0.0`. Your friend opens `http://<your-tailscale-ip>:4620/`. No
firewall/port-forward, but both must be on your tailnet.

### Option C — Router port-forward (most manual)

Forward external TCP `4620` → your host's LAN IP `:4620` in the router admin,
then share `http://<your-public-ip>:4620/`. Downsides: exposes the port
publicly, your ISP may block inbound or rotate your IP, and it's plain `ws://`
(no TLS). Prefer a tunnel.

### The wss requirement (read this if connecting fails on https)

Browsers **block a plain `ws://` socket from a page served over `https://`**
(mixed content). So when the client is hosted over https (any tunnel), the socket
**must** be `wss://`. The client handles this automatically: `defaultServerUrl()`
mirrors the page scheme — `https:` → `wss:`, `http:` → `ws:` — and reuses the
page's host/port. If you override the **Server** field manually on an https page,
you must type a `wss://` URL. The single-origin hosting (Option A) makes this a
non-issue: the default is already right.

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

```bash
# one-time: clone; thereafter: pull
git clone <your-repo-url> ~/cardinal    # first time
cd ~/cardinal && git pull               # updates

npm install                             # installs all workspaces
npm run build -w @cardinal/client       # → client/dist/  (Caddy serves this)
```

Re-run `git pull && npm install && npm run build -w @cardinal/client` on every
update, then restart the server service (below).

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
User=youruser
WorkingDirectory=/home/youruser/cardinal
Environment=HOST=localhost
Environment=PORT=4620
# optional: hold dropped matches open longer (ms). Default 5 min.
# Environment=RESUME_GRACE_MS=600000
ExecStart=/usr/bin/npm start -w @cardinal/server
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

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

Note: in this split, the Node server hosts only the WebSocket (and `/healthz`);
**Caddy** serves `client/dist/`, so the client build must be present for Caddy —
the server doesn't need to serve it here.

### 3. The Caddyfile (serve dist/ + proxy the ws)

Install Caddy (`sudo apt install caddy` from the official Caddy apt repo — it
ships its own systemd service). Point your domain's DNS **A record** at the VPS
IP, then write `/etc/caddy/Caddyfile`:

```caddy
your.domain.com {
    encode gzip

    # WebSocket upgrades (the match feed) → the Node server on localhost:4620.
    # The client connects to wss://your.domain.com/ (root path), so match the
    # upgrade by header, not by a path prefix.
    @ws {
        header Connection *Upgrade*
        header Upgrade    websocket
    }
    reverse_proxy @ws localhost:4620

    # Everything else = the built client. SPA-fallback unknown routes to
    # index.html so deep links (?game=…) resolve.
    root * /home/youruser/cardinal/client/dist
    try_files {path} /index.html
    file_server
}
```

```bash
sudo systemctl reload caddy            # apply
```

That's it. Open `https://your.domain.com/` → **Play online ▸**. The **Server**
field auto-fills `wss://your.domain.com` (the client's `defaultServerUrl()`
mirrors the page scheme `https→wss` and reuses the origin host with **no port** —
verified against a same-origin wss proxy), so the socket upgrades right back
through Caddy to the Node server. Nothing to type.

### Raw-IP fallback (no domain)

Let's Encrypt only issues certs for **domains**, not bare IPs, so auto-TLS needs
a hostname. Without one, two options:

- **Plain HTTP + ws (no TLS).** Skip Caddy and run the Node server's built-in
  single-process hosting directly, exposed:

  ```bash
  npm run build -w @cardinal/client        # server serves dist/ when present
  HOST=0.0.0.0 PORT=80 npm start -w @cardinal/server   # (80 needs root/cap;
                                                        #  or keep 4620 + firewall)
  ```

  Players open `http://<vps-ip>/` (or `:4620`). The page is `http`, so the
  client picks `ws://<vps-ip>` (same origin) — no mixed-content block, works
  without a cert. Fine for friends; unencrypted, so not for anything sensitive.

- **Caddy internal cert** (`tls internal`) gives HTTPS on an IP but with a
  self-signed CA browsers reject for `wss://` unless each client imports the CA —
  not worth it. Get a cheap domain (or a free one) and use the auto-TLS path
  above instead.

Open the public port in the IONOS firewall (cloud panel) **and** the OS firewall
(`sudo ufw allow 80,443/tcp` with Caddy, or `sudo ufw allow 4620/tcp` for the
raw-IP HTTP path).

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
| Single-port hosting of app + socket | **code** (done, when the client is built) |
| Reaching your machine from another network | **infra** (tunnel / port-forward / tailscale) |
| Firewall allowing the port | **infra** (your OS/router) |
| TLS certificate for a public URL | **infra** (the tunnel provides it) |
