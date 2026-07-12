import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// The client consumes the engine's TypeScript source directly (the engine is
// pure ESM TS with .js-suffixed relative imports, which Vite resolves to .ts).
// The engine is the sibling workspace package @cardinal/engine.
const engineSrc = fileURLToPath(new URL('../engine/src', import.meta.url));
const mtgSrc = fileURLToPath(new URL('../mtg/src', import.meta.url));
const botsSrc = fileURLToPath(new URL('../bots/src', import.meta.url));
// The multiplayer wire protocol is its own workspace package (@cardinal/protocol);
// the net layer imports its types through this alias (types only — no runtime weight).
const protocolSrc = fileURLToPath(new URL('../protocol/src/index.ts', import.meta.url));
// Card art lives in the top-level assets/ dir (fetched on demand, not committed);
// the per-game art.ts modules glob it through this alias.
const assetsDir = fileURLToPath(new URL('../assets', import.meta.url));

// ─── The two run environments ────────────────────────────────────────────────
// Declared here (package.json can't carry comments); the npm scripts pick one:
//
//   npm run dev / preview           → LOCALHOST ONLY (host: 'localhost')
//   npm run dev:lan / preview:lan   → EXPOSED ON THE SHARED WIFI (--mode lan
//                                     binds 0.0.0.0; Vite prints the Network
//                                     URL, e.g. http://192.168.1.163:4611/)
//
// LAN mode ALSO needs the machine's firewall to accept inbound requests on
// the port — binding alone isn't enough (ufw on this box silently drops them
// and other devices just see a timeout). One-time, per port:
//
//   sudo ufw allow 4611/tcp    # preview (built app; what you demo)
//   sudo ufw allow 5173/tcp    # dev server (live reload), if sharing that
//
// Note: each browser that opens the URL gets its own independent match — the
// host (LocalMatchSession + engine + bot) runs in-page; the server only
// serves static files. Shared matches arrive with the WebSocket MatchSession.
export default defineConfig(({ mode }) => {
  const lan = mode === 'lan';
  return {
    resolve: {
      alias: {
        '@cardinal/engine': engineSrc,
        '@cardinal/mtg': mtgSrc,
        '@cardinal/protocol': protocolSrc,
        '@cardinal/bots': botsSrc,
        '@assets': assetsDir,
      },
    },
    server: {
      host: lan ? true : 'localhost',
      fs: {
        // allow serving the sibling engine checkout's source (~/Code)
        allow: ['..'],
      },
    },
    preview: {
      host: lan ? true : 'localhost',
      port: 4611,
    },
    build: {
      target: 'es2022',
    },
  };
});
