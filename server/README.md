# card-game-server

The match-hosting server for the card-game-engine. It runs the engine's
`LocalMatchSession` (the in-process reference host) behind a WebSocket and
streams each connected client **only its own seat** — the same redaction
boundary the engine enforces in-process, now with a socket in the middle. Full
truth (both hands, library order, the seed) never crosses the wire.

Two layers ride one socket (see `src/protocol.ts`):

1. **Lobby** — server-mediated matchmaking. A client creates a lobby; it shows
   up in every browser's open-lobby list; a second client joins; both ready up.
   No peer discovery, so it works identically on a LAN today and over the
   internet later — only the address the clients dial changes.
2. **Match** — once all seats are ready the server builds the game's initial
   state, stands up a `LocalMatchSession`, assigns each connection an engine
   seat, and bridges the seat's event stream. `submit`/`probe` route to the
   named seat; the engine re-validates every submit, so a client is trusted with
   neither truth nor rule enforcement.

## Run

```sh
npm install
npm start          # binds localhost:4620
npm run start:lan  # binds 0.0.0.0 — reachable from other devices on the wifi
```

For LAN play, open the port in the firewall (`sudo ufw allow 4620/tcp`) and
point every client's "Server" field at `ws://<host-ip>:4620`. The browser
client's default is `ws://<page-host>:4620`, which is already correct when the
client is served from the same machine.

`GET /` returns a JSON status page (games, open lobby count, connections) so a
browser or `curl` can confirm the server is live.

## Layout

- `src/protocol.ts` — the wire envelope, shared with the client (imported there
  through its `@protocol` alias). Engine **type** imports only; no runtime weight.
- `src/games.ts` — the game registry: how to validate a deck and build a session
  per `gameId`. **MTG is wired now**; Hearthstone / Grand Archive are another
  entry each (their `build*State` factories already exist in the engine).
- `src/match.ts` — `MatchHost`: bridges one session's seats onto connections.
- `src/server.ts` — the WebSocket server, lobby registry, and message routing.
- `scripts/netcheck.ts` — headless two-client smoke of the full lobby→match flow
  (`npx tsx scripts/netcheck.ts` against a running server).

## Notes

- Runs the engine **source** via `tsx` (same source the browser client renders),
  so a match here enforces exactly the client's rules. The engine is the sibling
  checkout `../card-game-engine`; moving/renaming it breaks the relative imports
  in `games.ts` / `protocol.ts` (as it does the client's `@engine` alias).
- No engine changes were needed to build this — it consumes the existing
  `src/session/` protocol (`MatchSession`/`SeatHandle`/`LocalMatchSession`)
  as-is.
