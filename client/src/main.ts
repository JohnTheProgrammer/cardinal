// ─── Boot: Pixi app, letterboxed stage, setup shell or direct match ──────────
// With a ?game= URL param the match boots directly (deep links, e2e). Without
// one, the DOM setup shell runs first: pick a game, your deck, the AI's deck,
// an optional seed — then start.

import { Application, Container } from 'pixi.js';
import { STAGE_W, STAGE_H } from './theme';
import { initTweens, setTweenSpeed, setZeroAnim } from './core/tween';
import { isTestMode } from './core/testmode';
import { installAudioUnlock } from './core/audio';
import { AdaptiveResolution, PerfHud } from './runtime/perf';
import type { GameAdapter, MatchConfig } from './runtime/adapter';
import { SetupShell } from './shell/setup';
import { listDecks } from './shell/deckStore';
import { scenarioFromUrl } from './runtime/debugTools';
import { ServerConnection, loadResumeTicket, clearResumeTicket } from './net/connection';

window.addEventListener('unhandledrejection', e => console.log('REJECTION:', e.reason?.stack ?? e.reason));
window.addEventListener('error', e => console.log('ERROR:', e.message));

async function loadAdapter(gameId: string): Promise<GameAdapter> {
  if (gameId === 'mtg') return (await import('./games/mtg/adapter')).default;
  if (gameId === 'ga' || gameId === 'grand-archive') return (await import('./games/grand-archive/adapter')).default;
  return (await import('./games/hearthstone/adapter')).default;
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  // ?testmode=1 — zero-animation e2e mode. Beyond collapsing tweens/pauses (set
  // below), it defaults the RENDER path to its cheapest form: resolution pinned
  // to 1× and MSAA off. Under headless SwiftShader the 2-3× supersampled, AA'd
  // backing store is the wall-clock wall (CPU rasterization), and e2e asserts on
  // state, not pixels — so this is the biggest single speed lever. Both stay
  // overridable (?res=2 / ?aa=1) for the rare pixel-diff test.
  // testMode is on for ?testmode=1 AND structurally for any automation-driven
  // page (navigator.webdriver) — so the e2e tier ALWAYS gets zero-animation
  // pacing + the cheap render path even if a script omits the param. See
  // ./core/testmode.
  const testMode = isTestMode(params);
  if (testMode) setZeroAnim(true);
  const fixedRes = Number(params.get('res')) || (testMode ? 1 : undefined); // ?res=1 to pin
  // Crisp target: text bakes at renderer resolution but the letterbox stage
  // upscales it by the fit scale — so the needed resolution is
  // dpr × letterbox-scale (backing store supersamples, the browser downscales
  // to physical 1:1). Capped at 3; AdaptiveResolution sheds under real frame
  // pressure. This replaced a hard ceiling of 2 that read blurry at 4K.
  //
  // Floor of 2 (not 1): on a devicePixelRatio=1 display, dpr×fit is only ~1.2,
  // which barely supersamples — Scryfall card faces (downscaled from ~488px to
  // ~176px) and their baked text read soft. Rendering the backing store at ≥2×
  // and letting the browser downscale to the 1:1 grid gives real supersampling,
  // so the card text stays legible. Costs GPU fill-rate, but AdaptiveResolution
  // still sheds below this under frame pressure and the ×3 cap bounds the worst.
  const crispTarget = (): number => {
    const scale = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
    return Math.min(3, Math.max(2, (window.devicePixelRatio || 1) * Math.max(1, scale)));
  };
  const app = new Application();
  await app.init({
    background: 0x060a0e,
    resizeTo: window,
    antialias: params.get('aa') != null ? params.get('aa') !== '0' : !testMode,
    resolution: fixedRes ?? crispTarget(),
    autoDensity: true,
    // Text and hard edges snap to device pixels — the cheap half of the
    // crispness pillar (the DPI ceiling above + AdaptiveResolution shedding
    // below it are the other half).
    roundPixels: params.get('rp') !== '0',
    powerPreference: 'high-performance', // ask dual-GPU laptops for the real one
  });
  // Pixi bakes text to textures -- wait for the webfonts or the first bake
  // uses the fallback font.
  await document.fonts.ready;
  document.getElementById('app')!.appendChild(app.canvas);

  // Loading overlay (#boot): keep it up through the SLOW part — asset preload +
  // the first match render — so the player never stares at a black screen unsure
  // if the game broke. It's removed only once a frame has actually painted.
  const bootEl = document.getElementById('boot');
  const bootText = document.getElementById('boot-text');
  const showLoading = (msg: string): void => {
    if (bootText) bootText.textContent = msg;
    if (bootEl) { bootEl.style.display = 'flex'; bootEl.style.opacity = '1'; }
  };
  const hideLoading = (): void => {
    if (!bootEl) return;
    // wait for a painted frame so the board is visibly up before we fade out
    requestAnimationFrame(() => requestAnimationFrame(() => {
      bootEl.style.opacity = '0';
      setTimeout(() => { bootEl.style.display = 'none'; }, 500);
    }));
  };

  initTweens(app.ticker);
  // testmode render throttle: e2e asserts on STATE (Table.sync sets sprite props
  // synchronously) and zero-anim snaps tweens instantly, so the render loop only
  // needs to paint often enough for screenshots + pointer processing — NOT 60fps.
  // Under headless SwiftShader every frame is a full-screen SOFTWARE rasterize
  // (~tens of ms); at 60fps × 4 concurrent tier chromiums that idle rendering is
  // the wall-clock wall. Capping maxFPS cuts that idle/active render CPU ~4-5×,
  // which is the single biggest lever on the tier's parallel thrash. Correctness
  // is untouched (no assertion reads a mid-tween frame). Overridable via ?fps=.
  // 4fps (not 12): since zero-anim `wait()` yields macrotasks (tween.ts), the
  // bot pump no longer starves rAF — every pump stretch now pays real frames,
  // so the cap is the pump's raster bill too. Label clicks read the live scene
  // graph (not pixels); only screenshots see the ≤250ms staleness.
  if (testMode) app.ticker.maxFPS = Number(params.get('fps')) || 4;
  installAudioUnlock(); // arm the prompt chime on the first user gesture (autoplay policy)

  // frame-health HUD (` to toggle, ?perf=1 to start visible) + dynamic
  // resolution that sheds pixels before it sheds frames (?res=N pins it)
  const hud = new PerfHud(app);
  hud.visible = params.get('perf') === '1';
  app.stage.addChild(hud);
  // Floor the shed at 1.5: without it AdaptiveResolution drops the backing store
  // all the way to 1× under frame pressure — which blurs the ENTIRE stage (cards
  // + baked text), and higher-res displays hit that pressure sooner, so the blur
  // reads as "certain resolutions." 1.5 still lets it relieve the GPU (from the
  // 2–3 crisp target) without collapsing below a legible supersample.
  new AdaptiveResolution(app, { fixed: fixedRes, min: 1.5, maxFn: crispTarget });

  // fixed 1600×900 design space, scaled to fit and centered
  const root = new Container();
  app.stage.addChild(root);
  const fit = (): void => {
    const scale = Math.min(app.screen.width / STAGE_W, app.screen.height / STAGE_H);
    root.scale.set(scale);
    root.position.set(
      (app.screen.width - STAGE_W * scale) / 2,
      (app.screen.height - STAGE_H * scale) / 2
    );
  };
  fit();
  app.renderer.on('resize', fit);

  // Keep the render resolution matched to the physical pixel grid across zoom.
  // The Application's `resolution` is chosen ONCE at init from crispTarget().
  // Browser zoom changes devicePixelRatio (and fires a resize, so the canvas
  // CSS size and fit() update) but Pixi does NOT re-derive resolution — so the
  // backing store falls behind the now-denser physical grid and the browser
  // upscales the canvas, softening everything (worse the more you zoom in).
  // Re-derive crispTarget on every resize/zoom and push it onto the renderer so
  // the backing always supersamples the physical grid. Higher resolution costs
  // GPU fill-rate; AdaptiveResolution still sheds below this under real frame
  // pressure, and the ×3 cap bounds the worst case. (?res= pins it.)
  const syncResolution = (): void => {
    if (fixedRes !== undefined) return;
    const target = crispTarget();
    if (Math.abs(app.renderer.resolution - target) > 0.01) {
      app.renderer.resolution = target;
      app.resize(); // re-fires 'resize' → fit() re-letterboxes at the new backing
    }
  };
  window.addEventListener('resize', syncResolution);
  // devicePixelRatio changes (zoom, dragging between monitors) don't reliably
  // fire 'resize', so also watch a resolution media query that flips on each
  // DPR change and re-arm it every time.
  const watchDpr = (): void => {
    matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      .addEventListener('change', () => { syncResolution(); watchDpr(); }, { once: true });
  };
  watchDpr();

  // ?fast=N still scales animation for humans; testmode (handled at boot top)
  // is the all-the-way-to-zero e2e switch that also strips render cost.
  const fast = Number(params.get('fast'));
  if (fast > 0) setTweenSpeed(fast);

  const startMatch = async (gameId: string, seed: string, config?: MatchConfig): Promise<void> => {
    showLoading('Loading cards…');
    const adapter = await loadAdapter(gameId);
    await adapter.preload(app, config);
    showLoading('Dealing…');
    adapter.start(app, root, seed, config);
    hideLoading();
  };

  // ── direct boot (deep links / e2e): ?game=…&seed=…&deck=…&aideck=… ──
  const gameParam = params.get('game');
  if (gameParam) {
    const adapter = await loadAdapter(gameParam);
    const byName = (name: string | null) => {
      if (!name) return undefined;
      return adapter.meta.builtinDecks.find(d => d.name === name)
        ?? listDecks(gameParam).find(d => d.name === name);
    };
    const playerDeck = byName(params.get('deck'));
    const aiDeck = byName(params.get('aideck'));
    const scenario = scenarioFromUrl(params);
    const config: MatchConfig = {
      ...(playerDeck !== undefined ? { playerDeck } : {}),
      ...(aiDeck !== undefined ? { aiDeck } : {}),
      ...(scenario !== undefined ? { scenario } : {}),
    };
    const seed = params.get('seed') ?? `web-${Date.now().toString(36)}`;
    showLoading('Loading cards…');
    await adapter.preload(app, config);
    showLoading('Dealing…');
    adapter.start(app, root, seed, config);
    hideLoading();
    return;
  }

  // ── resume-on-refresh: an accidental reload during a networked match ──
  // A live match mirrors its (matchId, seatToken) into sessionStorage; if one is
  // present on boot, try to reconnect and resume BEFORE showing the setup shell.
  // On success the match boots straight back; on failure we clear it and fall
  // through to setup. Deep links (?game=) skip this — they already returned.
  const ticket = loadResumeTicket();
  if (ticket) {
    showLoading('Reconnecting to your match…');
    const resumed = await new Promise<boolean>(resolve => {
      const conn = new ServerConnection(ticket.url, ticket.name);
      let settled = false;
      const finish = (ok: boolean): void => { if (!settled) { settled = true; resolve(ok); } };
      // give the server a bounded window to answer before falling back to setup
      const timer = setTimeout(() => { conn.disconnect(); finish(false); }, 12_000);
      conn.handlers.onMatchStart = info => {
        clearTimeout(timer);
        void startMatch(info.gameId, info.seed, { remote: info.remote, allowTakebacks: info.allowTakebacks });
        finish(true); // conn now lives inside the match's RemoteSeat — don't close it
      };
      conn.handlers.onResumeFailed = () => { clearTimeout(timer); clearResumeTicket(); conn.disconnect(); finish(false); };
      conn.handlers.onClose = () => { clearTimeout(timer); finish(false); };
      conn.resumeFrom(ticket.matchId, ticket.seatToken);
    });
    if (resumed) return;
  }

  // ── setup shell (needs both metas for the tabs; modules are small) ──
  const metas = [
    (await import('./games/hearthstone/adapter')).default.meta,
    (await import('./games/mtg/adapter')).default.meta,
    (await import('./games/grand-archive/adapter')).default.meta,
  ];
  // the setup shell IS the interactive UI — drop the loading overlay so it shows
  hideLoading();
  const shell = new SetupShell(metas, result => {
    shell.destroy();
    void startMatch(result.gameId, result.seed, result.config);
  });
}

void boot();
