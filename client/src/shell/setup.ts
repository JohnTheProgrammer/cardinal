// ─── Setup shell: game / decks / seed → start ────────────────────────────────
// Deliberately DOM (meta-UI wants text inputs and scrolling lists; the match
// itself stays Pixi). This is bench chrome, not the productized runtime — but
// it's built on the adapter meta + DeckStore interfaces that a future local
// lobby server will feed instead.

import type { GameAdapterMeta, DeckChoice, MatchConfig, PoolCard } from '../runtime/adapter';
import { deleteDeck, listDecks, newDeckId, saveDeck, type SavedDeck } from './deckStore';
import { ServerConnection, defaultServerUrl } from '../net/connection';
import type { LobbyInfo } from '@cardinal/protocol';

export interface SetupResult {
  gameId: string;
  seed: string;
  config: MatchConfig;
}

/** A local DeckChoice as the wire wants it (drops any non-serializable extras). */
function deckPayload(d: DeckChoice): { name: string; cards: string[]; heroPower?: string; material?: string[] } {
  return {
    name: d.name,
    cards: [...d.cards],
    ...(d.heroPower !== undefined ? { heroPower: d.heroPower } : {}),
    ...(d.material !== undefined ? { material: [...d.material] } : {}),
  };
}

/** Converted mana cost from a cost string. MTG costs are pip strings like
 *  `{2}{R}` (numbers add their value, each colored/colorless letter = 1, X = 0);
 *  a bare number (Hearthstone) is its own value. Used for the curve histogram. */
function convertedCost(cost: string): number {
  if (!cost) return 0;
  if (/^\d+$/.test(cost)) return Number(cost);
  let total = 0;
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) {
    const t = m[1]!;
    if (/^\d+$/.test(t)) total += Number(t);
    else if (t === 'X' || t === 'Y' || t === 'Z') total += 0;
    else total += 1; // a colored/colorless/hybrid/phyrexian pip
  }
  return total;
}

/** The card's primary type word (drops supertypes, the subtype tail after —). */
function primaryTypeOf(type: string): string {
  const head = (type || '').split('—')[0]!.trim();
  const words = head.split(/\s+/).filter(w => !/^(Legendary|Basic|Snow|Token|World|Ongoing)$/i.test(w));
  return words[words.length - 1] || head || '—';
}

const CSS = `
#cgc-setup { position: fixed; inset: 0; background: #0b0a12; color: #d7cdb4;
  font: 14px/1.45 "Trebuchet MS", Verdana, sans-serif; z-index: 10; overflow: auto; }
#cgc-setup h1 { font-family: Georgia, serif; letter-spacing: .3em; font-size: 18px;
  color: #d9b45b; text-transform: uppercase; margin: 0; }
#cgc-setup .wrap { max-width: 1100px; margin: 0 auto; padding: 28px 20px 60px; }
#cgc-setup .row { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
#cgc-setup .tabs button { background: #17151f; color: #d7cdb4; border: 1px solid #3c3654;
  padding: 8px 18px; cursor: pointer; font-size: 14px; }
#cgc-setup .tabs button.on { border-color: #d9b45b; color: #f5dd8f; background: #201c2c; }
#cgc-setup section { background: #12101a; border: 1px solid #2c2840; border-radius: 10px;
  padding: 16px; margin-top: 16px; }
#cgc-setup label { color: #8d84a8; font-size: 12px; text-transform: uppercase; letter-spacing: .1em; }
#cgc-setup select, #cgc-setup input[type=text] { background: #0d0c14; color: #e8dcc0;
  border: 1px solid #3c3654; padding: 7px 10px; font-size: 14px; min-width: 220px; }
#cgc-setup button.primary { background: #2c4a1f; border: 2px solid #54e06a; color: #e8f5e0;
  padding: 10px 26px; font-size: 16px; cursor: pointer; border-radius: 8px; }
#cgc-setup button.ghost { background: transparent; border: 1px solid #3c3654; color: #b0a8c8;
  padding: 6px 12px; cursor: pointer; border-radius: 6px; font-size: 13px; }
#cgc-setup button.ghost:hover { border-color: #d9b45b; color: #f5dd8f; }
#cgc-setup .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
#cgc-setup ul.cards { list-style: none; margin: 8px 0 0; padding: 0; max-height: 420px;
  overflow: auto; border: 1px solid #26223a; }
#cgc-setup ul.cards li { display: flex; justify-content: space-between; gap: 8px;
  padding: 4px 10px; cursor: pointer; border-bottom: 1px solid #1a1728; }
#cgc-setup ul.cards li:hover { background: #201c2c; }
#cgc-setup ul.cards .meta { color: #7d7494; font-size: 12px; white-space: nowrap; }
#cgc-setup .status { margin-top: 8px; font-size: 13px; }
#cgc-setup .status.ok { color: #57d654; } #cgc-setup .status.bad { color: #e05548; }
#cgc-setup .hint { color: #6d6584; font-size: 12px; margin-top: 6px; }
#cgc-modal { position: fixed; inset: 0; background: rgba(6,5,12,.78); z-index: 20;
  display: flex; align-items: center; justify-content: center; }
#cgc-modal .box { background: #14121e; border: 1px solid #3c3654; border-radius: 12px;
  padding: 20px; width: min(560px, 92vw); box-shadow: 0 20px 60px rgba(0,0,0,.6); }
#cgc-modal h2 { font-family: Georgia, serif; color: #d9b45b; font-size: 15px; margin: 0 0 4px;
  letter-spacing: .12em; text-transform: uppercase; }
#cgc-modal textarea { width: 100%; height: 240px; box-sizing: border-box; margin-top: 10px;
  background: #0d0c14; color: #e8dcc0; border: 1px solid #3c3654; border-radius: 6px;
  padding: 10px; font: 13px/1.4 "Consolas", monospace; resize: vertical; }
#cgc-modal .actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 12px; }
#cgc-modal .warn { color: #e0a648; font-size: 12px; margin-top: 8px; white-space: pre-wrap; }
`;

type Mode = { kind: 'match' } | { kind: 'editor'; deck: SavedDeck } | { kind: 'lobby' };

export class SetupShell {
  private el: HTMLElement;
  private metas: GameAdapterMeta[];
  private gameId: string;
  private mode: Mode = { kind: 'match' };
  private onStart: (r: SetupResult) => void;
  /** One-shot report from the last list import, shown on the next editor render. */
  private importReport?: string;

  // ── multiplayer (lobby mode) ──
  private conn?: ServerConnection;
  private lobbies: LobbyInfo[] = [];
  private lobbyState?: { lobby: LobbyInfo; seat: string };
  private netStatus = '';
  private netStatusBad = false;
  /** The deck this client submits to a lobby (null → none picked yet). */
  private netDeck?: DeckChoice;
  /** Set once a match handoff happens so destroy() keeps the socket alive. */
  private matchHandoff = false;
  /** Last successful connect target — drives the one-click Reconnect button
   *  after a mid-lobby drop. */
  private lastConn?: { url: string; name: string };
  /** True once a socket has dropped (not a clean Back) — shows Reconnect. */
  private netDropped = false;

  constructor(metas: GameAdapterMeta[], onStart: (r: SetupResult) => void) {
    this.metas = metas;
    this.gameId = metas[0]!.id;
    this.onStart = onStart;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el = document.createElement('div');
    this.el.id = 'cgc-setup';
    document.body.appendChild(this.el);
    this.render();
  }

  destroy(): void {
    // when a networked match starts, the RemoteSeat keeps playing through this
    // socket — only close it if we're tearing down WITHOUT handing off a match
    if (this.conn && !this.matchHandoff) this.conn.disconnect();
    this.el.remove();
  }

  private get meta(): GameAdapterMeta {
    return this.metas.find(m => m.id === this.gameId)!;
  }

  /** builtins + saved, as (value, label, deck) options */
  private deckOptions(): { value: string; label: string; deck: DeckChoice }[] {
    const out: { value: string; label: string; deck: DeckChoice }[] = [];
    this.meta.builtinDecks.forEach((d, i) => out.push({ value: `builtin:${i}`, label: `${d.name} (built-in)`, deck: d }));
    for (const d of listDecks(this.gameId)) {
      out.push({ value: `saved:${d.id}`, label: d.name, deck: d });
    }
    return out;
  }

  private render(): void {
    this.el.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    this.el.appendChild(wrap);

    const header = document.createElement('div');
    header.className = 'row';
    header.innerHTML = `<h1>Card Table — Setup</h1>`;
    const tabs = document.createElement('div');
    tabs.className = 'tabs row';
    for (const meta of this.metas) {
      const b = document.createElement('button');
      b.textContent = meta.name;
      b.className = meta.id === this.gameId ? 'on' : '';
      b.dataset.game = meta.id;
      b.onclick = () => {
        this.gameId = meta.id;
        this.mode = { kind: 'match' };
        this.render();
      };
      tabs.appendChild(b);
    }
    header.appendChild(tabs);
    wrap.appendChild(header);

    if (this.mode.kind === 'match') this.renderMatch(wrap);
    else if (this.mode.kind === 'lobby') this.renderLobby(wrap);
    else this.renderEditor(wrap, this.mode.deck);
  }

  // ─── match setup ────────────────────────────────────────────────────────────

  private renderMatch(wrap: HTMLElement): void {
    const options = this.deckOptions();
    const section = document.createElement('section');
    const mkSelect = (id: string, label: string, preferIndex: number): HTMLSelectElement => {
      const holder = document.createElement('div');
      holder.innerHTML = `<label>${label}</label><br/>`;
      const sel = document.createElement('select');
      sel.id = id;
      for (const opt of options) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        sel.appendChild(o);
      }
      sel.selectedIndex = Math.min(preferIndex, options.length - 1);
      holder.appendChild(sel);
      section.appendChild(holder);
      return sel;
    };
    section.className = 'row';
    const yours = mkSelect('cgc-deck-you', 'Your deck', 0);
    const theirs = mkSelect('cgc-deck-ai', 'Opponent deck (AI)', 1);

    const seedHolder = document.createElement('div');
    seedHolder.innerHTML = `<label>Seed (optional)</label><br/>`;
    const seed = document.createElement('input');
    seed.type = 'text';
    seed.id = 'cgc-seed';
    seed.placeholder = 'random';
    seedHolder.appendChild(seed);
    section.appendChild(seedHolder);

    const start = document.createElement('button');
    start.className = 'primary';
    start.id = 'cgc-start';
    start.textContent = 'Start match';
    start.onclick = () => {
      const pick = (sel: HTMLSelectElement): DeckChoice => options.find(o => o.value === sel.value)!.deck;
      this.onStart({
        gameId: this.gameId,
        seed: seed.value.trim() || `web-${Date.now().toString(36)}`,
        config: { playerDeck: pick(yours), aiDeck: pick(theirs) },
      });
    };
    section.appendChild(start);

    const online = document.createElement('button');
    online.className = 'ghost';
    online.id = 'cgc-online';
    online.textContent = 'Play online ▸';
    online.title = 'Create or join a networked match on the shared server (MTG)';
    online.onclick = () => {
      this.mode = { kind: 'lobby' };
      this.render();
    };
    section.appendChild(online);
    wrap.appendChild(section);

    // deck management
    const manage = document.createElement('section');
    manage.innerHTML = `<label>Decks</label>`;
    const list = document.createElement('ul');
    list.className = 'cards';
    for (const opt of options) {
      const li = document.createElement('li');
      const saved = opt.value.startsWith('saved:');
      li.innerHTML = `<span>${opt.label}</span><span class="meta">${opt.deck.cards.length} cards${opt.deck.heroPower ? ` · ${opt.deck.heroPower}` : ''}</span>`;
      const buttons = document.createElement('span');
      const dup = document.createElement('button');
      dup.className = 'ghost';
      dup.textContent = saved ? 'Edit' : 'Copy & edit';
      dup.onclick = () => {
        const deck: SavedDeck = saved
          ? (listDecks(this.gameId).find(d => `saved:${d.id}` === opt.value)!)
          : { id: newDeckId(), name: `${opt.deck.name} copy`, cards: [...opt.deck.cards], ...(opt.deck.heroPower !== undefined ? { heroPower: opt.deck.heroPower } : {}) };
        this.mode = { kind: 'editor', deck: { ...deck, cards: [...deck.cards] } };
        this.render();
      };
      buttons.appendChild(dup);
      if (saved) {
        const del = document.createElement('button');
        del.className = 'ghost';
        del.textContent = 'Delete';
        del.onclick = () => {
          deleteDeck(this.gameId, opt.value.slice('saved:'.length));
          this.render();
        };
        buttons.appendChild(del);
      }
      li.appendChild(buttons);
      list.appendChild(li);
    }
    manage.appendChild(list);
    const newBtn = document.createElement('button');
    newBtn.className = 'ghost';
    newBtn.id = 'cgc-new-deck';
    newBtn.textContent = 'New deck';
    newBtn.style.marginTop = '10px';
    newBtn.onclick = () => {
      this.mode = { kind: 'editor', deck: { id: newDeckId(), name: 'New deck', cards: [] } };
      this.render();
    };
    manage.appendChild(newBtn);
    wrap.appendChild(manage);

    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'Tip: ?game=hearthstone|mtg&seed=… in the URL skips this screen (used by e2e). Decks are stored locally; a LAN lobby server will replace the store later.';
    wrap.appendChild(hint);
  }

  // ─── multiplayer lobby ────────────────────────────────────────────────────────
  // Connect → browse/create/join → ready → the server hands back a RemoteSeat
  // and we boot the match through the same onStart path as a local game. The
  // socket outlives this shell (see destroy) so play continues after handoff.

  private setNet(msg: string, bad: boolean): void {
    this.netStatus = msg;
    this.netStatusBad = bad;
  }

  /** Tear the socket down and forget lobby state (Back / disconnect). */
  private leaveOnline(): void {
    if (this.conn) {
      this.conn.leaveLobby();
      this.conn.disconnect();
    }
    this.conn = undefined;
    this.lobbyState = undefined;
    this.lobbies = [];
  }

  private connectOnline(url: string, name: string): void {
    // A malformed URL (wrong scheme, stray spaces) throws in the WebSocket ctor —
    // surface it inline instead of letting it escape as an unhandled error.
    if (!/^wss?:\/\/.+/i.test(url)) {
      this.setNet('Invalid server URL — it must start with ws:// or wss://', true);
      this.render();
      return;
    }
    this.lastConn = { url, name };
    this.netDropped = false;
    this.setNet('Connecting…', false);
    const conn = new ServerConnection(url, name);
    this.conn = conn;
    const rerender = (): void => { if (this.mode.kind === 'lobby') this.render(); };
    conn.handlers.onOpen = () => { this.setNet('Connected.', false); rerender(); };
    conn.handlers.onClose = () => {
      if (this.matchHandoff) return; // socket handed to a live match — expected
      this.conn = undefined;
      this.lobbyState = undefined;
      this.netDropped = true;
      this.setNet('Disconnected from the server.', true);
      rerender();
    };
    conn.handlers.onError = m => { this.setNet(m, true); rerender(); };
    conn.handlers.onLobbies = ls => { this.lobbies = ls; if (!this.lobbyState) rerender(); };
    conn.handlers.onLobbyJoined = (lobby, seat) => {
      this.lobbyState = { lobby, seat };
      this.setNet(`In lobby "${lobby.name}".`, false);
      rerender();
    };
    conn.handlers.onLobbyUpdate = lobby => {
      if (this.lobbyState) { this.lobbyState.lobby = lobby; rerender(); }
    };
    conn.handlers.onLobbyClosed = reason => {
      this.lobbyState = undefined;
      this.setNet(`Lobby closed: ${reason}`, true);
      rerender();
    };
    conn.handlers.onMatchStart = info => {
      // hand off the live socket to the match; destroy() must not close it
      this.matchHandoff = true;
      this.onStart({
        gameId: info.gameId,
        seed: info.seed,
        config: { remote: info.remote, allowTakebacks: info.allowTakebacks, ...(this.netDeck ? { playerDeck: this.netDeck } : {}) },
      });
    };
    conn.connect();
  }

  /** The decks this client can bring online (same pool as local match setup). */
  private ensureNetDeck(): DeckChoice | undefined {
    const opts = this.deckOptions();
    if (!this.netDeck && opts.length > 0) this.netDeck = opts[0]!.deck;
    return this.netDeck;
  }

  private renderLobby(wrap: HTMLElement): void {
    // The SERVER can host all three games (see server/src/games.ts), but the
    // browser client's remote glue is wired only for MTG — the premium online
    // path. Steer the online flow to MTG until HS/GA remote adapters land; the
    // server registry is ready for them the moment they do.
    if (this.gameId !== 'mtg' && this.metas.some(m => m.id === 'mtg')) {
      this.gameId = 'mtg';
      this.netDeck = undefined;
    }
    const section = document.createElement('section');
    const bar = document.createElement('div');
    bar.className = 'row';
    bar.innerHTML = `<label>Online play — ${this.meta.name}</label>`;
    const back = document.createElement('button');
    back.className = 'ghost';
    back.textContent = '◂ Back to local';
    back.onclick = () => { this.leaveOnline(); this.mode = { kind: 'match' }; this.render(); };
    bar.appendChild(back);
    section.appendChild(bar);

    if (this.netStatus) {
      const st = document.createElement('div');
      st.className = `status ${this.netStatusBad ? 'bad' : 'ok'}`;
      st.id = 'cgc-net-status';
      st.style.marginTop = '10px';
      st.textContent = this.netStatus;
      section.appendChild(st);
    }

    if (!this.conn) this.renderConnectForm(section);
    else if (!this.lobbyState) this.renderLobbyBrowser(section);
    else this.renderLobbyRoom(section);

    wrap.appendChild(section);
  }

  private renderConnectForm(section: HTMLElement): void {
    const box = document.createElement('div');
    box.className = 'row';
    box.style.marginTop = '12px';
    const savedUrl = localStorage.getItem('cgc-server-url') || defaultServerUrl();
    const savedName = localStorage.getItem('cgc-player-name') || 'Player';
    box.innerHTML = `
      <div><label>Server</label><br/><input type="text" id="cgc-server-url" value="${savedUrl}" style="min-width:260px"/></div>
      <div><label>Your name</label><br/><input type="text" id="cgc-player-name" value="${savedName}"/></div>`;
    const connect = document.createElement('button');
    connect.className = 'primary';
    connect.id = 'cgc-connect';
    connect.textContent = 'Connect';
    connect.onclick = () => {
      const url = (box.querySelector('#cgc-server-url') as HTMLInputElement).value.trim() || defaultServerUrl();
      const name = (box.querySelector('#cgc-player-name') as HTMLInputElement).value.trim() || 'Player';
      localStorage.setItem('cgc-server-url', url);
      localStorage.setItem('cgc-player-name', name);
      this.connectOnline(url, name);
      this.render();
    };
    box.appendChild(connect);

    // One-click Reconnect after a mid-lobby drop (uses the last target). A live
    // match reconnects itself; this is for the pre-match lobby socket.
    if (this.netDropped && this.lastConn) {
      const reconnect = document.createElement('button');
      reconnect.className = 'ghost';
      reconnect.id = 'cgc-reconnect';
      reconnect.textContent = 'Reconnect';
      reconnect.onclick = () => { const { url, name } = this.lastConn!; this.connectOnline(url, name); this.render(); };
      box.appendChild(reconnect);
    }
    section.appendChild(box);
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.innerHTML = 'Run the server with <code>npm start</code> (localhost) or <code>npm run start:lan</code> to share on the wifi, then point every player at <code>ws://&lt;host-ip&gt;:4620</code>. Over the internet (a tunnel serving the app over <b>https</b>), use a <code>wss://</code> URL — the default already matches this page\'s scheme. See <code>docs/RUN-REMOTE.md</code>.';
    section.appendChild(hint);
  }

  private renderLobbyBrowser(section: HTMLElement): void {
    const deck = this.ensureNetDeck();

    // create-lobby row
    const create = document.createElement('div');
    create.className = 'row';
    create.style.marginTop = '12px';
    const nameHolder = document.createElement('div');
    nameHolder.innerHTML = `<label>Lobby name</label><br/>`;
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.id = 'cgc-lobby-name';
    nameInput.placeholder = "My table";
    nameHolder.appendChild(nameInput);
    create.appendChild(nameHolder);

    const deckHolder = document.createElement('div');
    deckHolder.innerHTML = `<label>Your deck</label><br/>`;
    const deckSel = document.createElement('select');
    deckSel.id = 'cgc-net-deck';
    const opts = this.deckOptions();
    opts.forEach((o, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = o.label;
      deckSel.appendChild(opt);
    });
    deckSel.onchange = () => { this.netDeck = opts[Number(deckSel.value)]?.deck; };
    deckHolder.appendChild(deckSel);
    create.appendChild(deckHolder);

    const seedHolder = document.createElement('div');
    seedHolder.innerHTML = `<label>Seed (optional)</label><br/>`;
    const seedInput = document.createElement('input');
    seedInput.type = 'text';
    seedInput.id = 'cgc-net-seed';
    seedInput.placeholder = 'random';
    seedHolder.appendChild(seedInput);
    create.appendChild(seedHolder);

    // Private = hidden from the browse list, joinable only by its share code.
    const privHolder = document.createElement('div');
    privHolder.innerHTML = `<label>Private</label><br/>`;
    const privToggle = document.createElement('label');
    privToggle.style.cssText = 'display:inline-flex;align-items:center;gap:6px;text-transform:none;letter-spacing:0;color:#b0a8c8;font-size:13px;cursor:pointer';
    const priv = document.createElement('input');
    priv.type = 'checkbox';
    priv.id = 'cgc-lobby-private';
    privToggle.append(priv, document.createTextNode('Join by code only'));
    privHolder.appendChild(privToggle);
    create.appendChild(privHolder);

    // Takebacks = lichess-style consent undo. Default ON for casual tables; a
    // competitive host unticks it so no move can be rewound.
    const tbHolder = document.createElement('div');
    tbHolder.innerHTML = `<label>Takebacks</label><br/>`;
    const tbToggle = document.createElement('label');
    tbToggle.style.cssText = 'display:inline-flex;align-items:center;gap:6px;text-transform:none;letter-spacing:0;color:#b0a8c8;font-size:13px;cursor:pointer';
    const takebacks = document.createElement('input');
    takebacks.type = 'checkbox';
    takebacks.id = 'cgc-lobby-takebacks';
    takebacks.checked = true; // default ON
    tbToggle.append(takebacks, document.createTextNode('Allow undo with opponent consent'));
    tbHolder.appendChild(tbToggle);
    create.appendChild(tbHolder);

    const createBtn = document.createElement('button');
    createBtn.className = 'primary';
    createBtn.id = 'cgc-create-lobby';
    createBtn.textContent = 'Create lobby';
    createBtn.onclick = () => {
      const d = this.netDeck ?? deck;
      if (!d) return this.flashNet('Pick a deck first.');
      this.conn!.createLobby(nameInput.value.trim(), this.gameId, deckPayload(d), seedInput.value.trim() || undefined, priv.checked, takebacks.checked);
    };
    create.appendChild(createBtn);
    section.appendChild(create);

    // Join by code — the share code IS the lobby id; works for private lobbies
    // (absent from the browse list) as well as public ones.
    const codeRow = document.createElement('div');
    codeRow.className = 'row';
    codeRow.style.marginTop = '12px';
    const codeHolder = document.createElement('div');
    codeHolder.innerHTML = `<label>Join by code</label><br/>`;
    const codeInput = document.createElement('input');
    codeInput.type = 'text';
    codeInput.id = 'cgc-join-code';
    codeInput.placeholder = 'lobby code from a friend';
    codeInput.style.minWidth = '260px';
    codeHolder.appendChild(codeInput);
    codeRow.appendChild(codeHolder);
    const joinCodeBtn = document.createElement('button');
    joinCodeBtn.className = 'ghost';
    joinCodeBtn.id = 'cgc-join-code-btn';
    joinCodeBtn.textContent = 'Join by code';
    joinCodeBtn.onclick = () => {
      const code = codeInput.value.trim();
      if (!code) return this.flashNet('Paste a lobby code first.');
      const d = this.netDeck ?? deck;
      if (!d) return this.flashNet('Pick a deck first.');
      this.conn!.joinLobby(code, deckPayload(d));
    };
    codeRow.appendChild(joinCodeBtn);
    section.appendChild(codeRow);

    // open-lobby list
    const listLabel = document.createElement('div');
    listLabel.innerHTML = `<label>Open lobbies</label>`;
    listLabel.style.marginTop = '14px';
    section.appendChild(listLabel);
    const list = document.createElement('ul');
    list.className = 'cards';
    list.id = 'cgc-lobby-list';
    const open = this.lobbies.filter(l => l.gameId === this.gameId);
    if (open.length === 0) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="meta">No open lobbies — create one above.</span>`;
      list.appendChild(li);
    }
    for (const lobby of open) {
      const li = document.createElement('li');
      const players = lobby.slots.map(s => s.name).join(' vs ') || '—';
      li.innerHTML = `<span>${lobby.name}</span><span class="meta">${players} · ${lobby.slots.length}/${lobby.capacity}</span>`;
      const join = document.createElement('button');
      join.className = 'ghost';
      join.textContent = 'Join';
      join.disabled = lobby.slots.length >= lobby.capacity;
      join.onclick = () => {
        const d = this.netDeck ?? deck;
        if (!d) return this.flashNet('Pick a deck first.');
        this.conn!.joinLobby(lobby.id, deckPayload(d));
      };
      const btns = document.createElement('span');
      btns.appendChild(join);
      li.appendChild(btns);
      list.appendChild(li);
    }
    section.appendChild(list);

    const refresh = document.createElement('button');
    refresh.className = 'ghost';
    refresh.textContent = 'Refresh';
    refresh.style.marginTop = '10px';
    refresh.onclick = () => this.conn!.listLobbies();
    section.appendChild(refresh);
  }

  private renderLobbyRoom(section: HTMLElement): void {
    const { lobby, seat } = this.lobbyState!;
    const me = lobby.slots.find(s => s.connId === seat);
    const info = document.createElement('div');
    info.style.marginTop = '12px';
    info.innerHTML = `<label>Lobby "${lobby.name}"${lobby.private ? ' 🔒 private' : ''}${lobby.allowTakebacks ? ' · takebacks on' : ' · takebacks off'} — ${lobby.slots.length}/${lobby.capacity} seated</label>`;
    section.appendChild(info);

    // Shareable code: the lobby id. A friend pastes it into "Join by code" — the
    // only way into a private lobby, and a direct link for a public one.
    const codeRow = document.createElement('div');
    codeRow.className = 'row';
    codeRow.style.marginTop = '8px';
    const codeBox = document.createElement('input');
    codeBox.type = 'text';
    codeBox.id = 'cgc-room-code';
    codeBox.readOnly = true;
    codeBox.value = lobby.id;
    codeBox.style.minWidth = '260px';
    codeBox.onclick = () => codeBox.select();
    const copyBtn = document.createElement('button');
    copyBtn.className = 'ghost';
    copyBtn.id = 'cgc-copy-code';
    copyBtn.textContent = 'Copy code';
    copyBtn.onclick = () => {
      codeBox.select();
      const done = (): void => { copyBtn.textContent = 'Copied ✓'; setTimeout(() => (copyBtn.textContent = 'Copy code'), 1500); };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(lobby.id).then(done, () => { try { document.execCommand('copy'); done(); } catch { /* ignore */ } });
      else { try { document.execCommand('copy'); done(); } catch { /* ignore */ } }
    };
    const codeLabel = document.createElement('div');
    codeLabel.innerHTML = `<label>Share code</label><br/>`;
    codeLabel.appendChild(codeBox);
    codeRow.append(codeLabel, copyBtn);
    section.appendChild(codeRow);

    const list = document.createElement('ul');
    list.className = 'cards';
    list.id = 'cgc-lobby-seats';
    for (const s of lobby.slots) {
      const li = document.createElement('li');
      const you = s.connId === seat ? ' (you)' : '';
      // Deck PREVIEW: name + size only (never the decklist — no leaking cards).
      const deckLabel = s.deckName ? `${s.deckName} (${s.deckSize})` : (s.hasDeck ? 'deck ✓' : 'no deck');
      const conn = s.disconnected ? 'disconnected… · ' : '';
      li.innerHTML = `<span>${s.name}${you}</span><span class="meta">${conn}${deckLabel} · ${s.ready ? 'ready ✓' : 'not ready'}</span>`;
      list.appendChild(li);
    }
    section.appendChild(list);

    // Deck selection is its OWN step — pick or change your deck after joining,
    // decoupled from lobby creation. Drives the server's per-seat `setDeck`
    // (which resets your ready flag); the lobby update re-renders the seats.
    const deckRow = document.createElement('div');
    deckRow.style.marginTop = '12px';
    deckRow.innerHTML = `<label>Your deck</label><br/>`;
    const deckSel = document.createElement('select');
    deckSel.id = 'cgc-room-deck';
    const opts = this.deckOptions();
    opts.forEach((o, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = o.label;
      if (o.deck.name === this.netDeck?.name) opt.selected = true;
      deckSel.appendChild(opt);
    });
    deckSel.onchange = () => {
      const chosen = opts[Number(deckSel.value)]?.deck;
      if (!chosen) return;
      this.netDeck = chosen;
      this.conn!.setDeck(deckPayload(chosen)); // server clears our ready on a deck change
    };
    deckRow.appendChild(deckSel);
    section.appendChild(deckRow);

    const controls = document.createElement('div');
    controls.className = 'row';
    controls.style.marginTop = '12px';
    const ready = document.createElement('button');
    ready.className = 'primary';
    ready.id = 'cgc-ready';
    ready.textContent = me?.ready ? 'Not ready' : 'Ready';
    ready.onclick = () => this.conn!.setReady(!me?.ready);
    controls.appendChild(ready);

    const leave = document.createElement('button');
    leave.className = 'ghost';
    leave.textContent = 'Leave lobby';
    leave.onclick = () => { this.conn!.leaveLobby(); this.lobbyState = undefined; this.render(); };
    controls.appendChild(leave);
    section.appendChild(controls);

    const waiting = document.createElement('div');
    waiting.className = 'hint';
    waiting.textContent = lobby.slots.length < lobby.capacity
      ? 'Waiting for an opponent to join…'
      : 'Both seats filled — ready up to start. The match begins when everyone is ready.';
    section.appendChild(waiting);
  }

  private flashNet(msg: string): void {
    this.setNet(msg, true);
    this.render();
  }

  // ─── deck editor ────────────────────────────────────────────────────────────

  private renderEditor(wrap: HTMLElement, deck: SavedDeck): void {
    const meta = this.meta;
    const rules = meta.deckRules;
    const counts = new Map<string, number>();
    for (const id of deck.cards) counts.set(id, (counts.get(id) ?? 0) + 1);

    const section = document.createElement('section');
    const head = document.createElement('div');
    head.className = 'row';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.id = 'cgc-deck-name';
    nameInput.value = deck.name;
    nameInput.oninput = () => (deck.name = nameInput.value);
    head.appendChild(nameInput);

    if (meta.heroPowers && meta.heroPowers.length > 0) {
      const hp = document.createElement('select');
      hp.id = 'cgc-deck-power';
      for (const p of meta.heroPowers) {
        const o = document.createElement('option');
        o.value = p.id;
        o.textContent = p.name;
        hp.appendChild(o);
      }
      hp.value = deck.heroPower ?? meta.heroPowers[0]!.id;
      hp.onchange = () => (deck.heroPower = hp.value);
      head.appendChild(hp);
    }

    const status = document.createElement('span');
    status.className = 'status';
    status.id = 'cgc-deck-status';
    head.appendChild(status);

    const save = document.createElement('button');
    save.className = 'primary';
    save.id = 'cgc-save-deck';
    save.textContent = 'Save deck';
    save.onclick = () => {
      saveDeck(this.gameId, deck);
      this.mode = { kind: 'match' };
      this.render();
    };
    head.appendChild(save);

    const back = document.createElement('button');
    back.className = 'ghost';
    back.textContent = 'Back (discard)';
    back.onclick = () => {
      this.mode = { kind: 'match' };
      this.render();
    };
    head.appendChild(back);

    const importBtn = document.createElement('button');
    importBtn.className = 'ghost';
    importBtn.id = 'cgc-import';
    importBtn.textContent = 'Import list';
    importBtn.onclick = () => this.openImportDialog(deck);
    head.appendChild(importBtn);
    section.appendChild(head);

    const refreshStatus = (): void => {
      const size = deck.cards.length;
      // the DSL's validateDeck is the authority; the shell just displays it
      let problem = meta.validateDeck?.(deck.cards)
        ?? (size >= rules.minSize && (rules.maxSize === undefined || size <= rules.maxSize)
          ? null : `need ${rules.minSize}${rules.maxSize ? `–${rules.maxSize}` : '+'} cards`);
      // two-deck games: the material list has its own size window
      if (problem === null && meta.materialRules) {
        const m = (deck.material ?? []).length;
        const mr = meta.materialRules;
        if (m < mr.minSize || m > mr.maxSize) {
          problem = `material needs ${mr.minSize === mr.maxSize ? mr.minSize : `${mr.minSize}–${mr.maxSize}`} (have ${m})`;
        }
      }
      const matSuffix = meta.materialRules ? ` + ${(deck.material ?? []).length} material` : '';
      status.textContent = problem === null ? `${size} cards${matSuffix} ✓` : `${size} cards${matSuffix} — ${problem}`;
      status.className = `status ${problem === null ? 'ok' : 'bad'}`;
      save.disabled = problem !== null || deck.name.trim() === '';
    };

    const cols = document.createElement('div');
    cols.className = 'cols';
    const poolCol = document.createElement('div');
    poolCol.innerHTML = `<label>Card pool (click to add)</label>`;
    // Search/filter: name substring + a type match (both case-insensitive).
    const search = document.createElement('input');
    search.type = 'text';
    search.id = 'cgc-pool-search';
    search.placeholder = 'Filter pool — name or type…';
    search.style.cssText = 'width:100%;box-sizing:border-box;margin:6px 0';
    poolCol.appendChild(search);
    const poolList = document.createElement('ul');
    poolList.className = 'cards';
    poolList.id = 'cgc-pool';
    const deckCol = document.createElement('div');
    deckCol.innerHTML = `<label>Deck (click to remove)</label>`;
    const deckList = document.createElement('ul');
    deckList.className = 'cards';
    deckList.id = 'cgc-decklist';
    // Summary: counts by type + a tiny text mana-curve histogram.
    const summary = document.createElement('div');
    summary.className = 'hint';
    summary.id = 'cgc-deck-summary';
    summary.style.whiteSpace = 'pre-wrap';

    const renderSummary = (): void => {
      const cards = deck.cards.map(id => meta.cardPool.find(c => c.id === id)).filter((c): c is PoolCard => !!c);
      if (cards.length === 0) { summary.textContent = ''; return; }
      const byType = new Map<string, number>();
      const curve = new Map<number, number>();
      let nonland = 0;
      for (const c of cards) {
        const t = primaryTypeOf(c.type);
        byType.set(t, (byType.get(t) ?? 0) + 1);
        if (!/land/i.test(t)) { // lands aren't cast — exclude from the curve
          const b = Math.min(7, convertedCost(c.cost));
          curve.set(b, (curve.get(b) ?? 0) + 1);
          nonland++;
        }
      }
      const typeLine = [...byType.entries()].sort((a, b) => b[1] - a[1])
        .map(([t, n]) => `${t} ${n}`).join(' · ');
      const peak = Math.max(1, ...curve.values());
      const curveLine = nonland === 0 ? '' : '\ncurve  ' + Array.from({ length: 8 }, (_, i) => {
        const n = curve.get(i) ?? 0;
        const bars = '█'.repeat(Math.round((n / peak) * 6));
        return `${i === 7 ? '7+' : i}:${bars || '·'}${n ? n : ''}`;
      }).join('  ');
      summary.textContent = `${typeLine}${curveLine}`;
    };

    const rebuildDeckList = (): void => {
      deckList.innerHTML = '';
      const grouped = [...counts.entries()].filter(([, n]) => n > 0)
        .map(([id, n]) => ({ id, n, card: meta.cardPool.find(c => c.id === id) }))
        .sort((a, b) => (a.card?.cost ?? '').localeCompare(b.card?.cost ?? '') || a.id.localeCompare(b.id));
      for (const { id, n, card } of grouped) {
        const li = document.createElement('li');
        li.innerHTML = `<span>${n}× ${card?.name ?? id}</span><span class="meta">${card?.cost ?? ''}</span>`;
        li.onclick = () => {
          counts.set(id, n - 1);
          deck.cards = deck.cards.slice();
          deck.cards.splice(deck.cards.indexOf(id), 1);
          rebuildDeckList();
          refreshStatus();
        };
        deckList.appendChild(li);
      }
      renderSummary();
    };

    const poolRows: { el: HTMLLIElement; hay: string }[] = [];
    for (const card of meta.cardPool) {
      const li = document.createElement('li');
      li.dataset.card = card.id;
      li.title = card.text ?? '';
      li.innerHTML = `<span>${card.name}</span><span class="meta">${card.cost} · ${card.type}</span>`;
      li.onclick = () => {
        const n = counts.get(card.id) ?? 0;
        const limit = rules.isUnlimited?.(card.id) ? Infinity : rules.maxCopies;
        if (n >= limit) return;
        if (rules.maxSize !== undefined && deck.cards.length >= rules.maxSize) return;
        counts.set(card.id, n + 1);
        deck.cards = [...deck.cards, card.id];
        rebuildDeckList();
        refreshStatus();
      };
      poolList.appendChild(li);
      poolRows.push({ el: li, hay: `${card.name} ${card.type}`.toLowerCase() });
    }
    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      for (const r of poolRows) r.el.style.display = !q || r.hay.includes(q) ? '' : 'none';
    };

    poolCol.appendChild(poolList);
    deckCol.appendChild(deckList);
    deckCol.appendChild(summary);
    cols.appendChild(poolCol);
    cols.appendChild(deckCol);
    section.appendChild(cols);

    // ── material deck (two-deck games — GA champions/regalia) ──
    if (meta.materialPool && meta.materialRules) {
      const mr = meta.materialRules;
      deck.material = deck.material ? [...deck.material] : [];
      const mCounts = new Map<string, number>();
      for (const id of deck.material) mCounts.set(id, (mCounts.get(id) ?? 0) + 1);

      const mCols = document.createElement('div');
      mCols.className = 'cols';
      const mPoolCol = document.createElement('div');
      mPoolCol.innerHTML = `<label>Material pool (click to add)</label>`;
      const mPoolList = document.createElement('ul');
      mPoolList.className = 'cards';
      mPoolList.id = 'cgc-material-pool';
      const mDeckCol = document.createElement('div');
      mDeckCol.innerHTML = `<label>Material deck (click to remove)</label>`;
      const mDeckList = document.createElement('ul');
      mDeckList.className = 'cards';
      mDeckList.id = 'cgc-material-decklist';

      const rebuildMaterial = (): void => {
        mDeckList.innerHTML = '';
        const grouped = [...mCounts.entries()].filter(([, n]) => n > 0)
          .map(([id, n]) => ({ id, n, card: meta.materialPool!.find(c => c.id === id) }))
          .sort((a, b) => a.id.localeCompare(b.id));
        for (const { id, n, card } of grouped) {
          const li = document.createElement('li');
          li.innerHTML = `<span>${n}× ${card?.name ?? id}</span><span class="meta">${card?.cost ?? ''}</span>`;
          li.onclick = () => {
            mCounts.set(id, n - 1);
            deck.material = deck.material!.slice();
            deck.material.splice(deck.material.indexOf(id), 1);
            rebuildMaterial();
            refreshStatus();
          };
          mDeckList.appendChild(li);
        }
      };

      for (const card of meta.materialPool) {
        const li = document.createElement('li');
        li.dataset.card = card.id;
        li.title = card.text ?? '';
        li.innerHTML = `<span>${card.name}</span><span class="meta">${card.cost} · ${card.type}</span>`;
        li.onclick = () => {
          const n = mCounts.get(card.id) ?? 0;
          if (n >= mr.maxCopies) return;
          if ((deck.material ?? []).length >= mr.maxSize) return;
          mCounts.set(card.id, n + 1);
          deck.material = [...(deck.material ?? []), card.id];
          rebuildMaterial();
          refreshStatus();
        };
        mPoolList.appendChild(li);
      }

      mPoolCol.appendChild(mPoolList);
      mDeckCol.appendChild(mDeckList);
      mCols.appendChild(mPoolCol);
      mCols.appendChild(mDeckCol);
      section.appendChild(mCols);
      rebuildMaterial();
    }

    if (this.importReport) {
      const rep = document.createElement('div');
      rep.className = 'warn';
      rep.id = 'cgc-import-report';
      rep.style.cssText = 'color:#e0a648;font-size:12px;margin-top:10px;white-space:pre-wrap';
      rep.textContent = this.importReport;
      section.appendChild(rep);
      this.importReport = undefined;
    }

    wrap.appendChild(section);
    rebuildDeckList();
    refreshStatus();
  }

  // ─── list import ──────────────────────────────────────────────────────────────
  // Parse a "<count> <Card Name>" decklist (one entry per line, e.g. Arena/MTGO
  // exports) and map names to this game's pool ids. Names resolve
  // case-insensitively against the main pool, then the material pool (GA); a
  // bare line with no leading count imports one copy. Unmatched lines are
  // reported, never silently dropped.

  private nameIndex(cards: PoolCard[]): Map<string, string> {
    const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();
    const idx = new Map<string, string>();
    for (const c of cards) idx.set(norm(c.name), c.id);
    return idx;
  }

  private parseList(text: string): { main: string[]; material: string[]; unmatched: string[] } {
    const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();
    const mainIdx = this.nameIndex(this.meta.cardPool);
    const matIdx = this.meta.materialPool ? this.nameIndex(this.meta.materialPool) : null;
    const main: string[] = [];
    const material: string[] = [];
    const unmatched: string[] = [];
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      const m = /^(\d+)\s*[xX]?\s+(.+)$/.exec(line); // "4 Plains" or "4x Plains"
      const count = m ? Math.max(0, parseInt(m[1]!, 10)) : 1;
      const name = norm(m ? m[2]! : line);
      // a header-only line like "Sideboard" with no matching card is just skipped
      const mainId = mainIdx.get(name);
      const matId = matIdx?.get(name);
      if (mainId) {
        for (let i = 0; i < count; i++) main.push(mainId);
      } else if (matId) {
        for (let i = 0; i < count; i++) material.push(matId);
      } else if (m) {
        // had a count → the author meant a card; surface the miss
        unmatched.push(`${count} ${m[2]!.trim()}`);
      }
    }
    return { main, material, unmatched };
  }

  private openImportDialog(deck: SavedDeck): void {
    const overlay = document.createElement('div');
    overlay.id = 'cgc-modal';
    const box = document.createElement('div');
    box.className = 'box';
    box.innerHTML = `<h2>Import decklist</h2>
      <div class="hint">One card per line, e.g. <code>4 Lightning Bolt</code>. Names match this game's pool; unknown lines are reported. Replaces the current list.</div>`;
    const ta = document.createElement('textarea');
    ta.id = 'cgc-import-text';
    ta.placeholder = '1 Tributary Vaulter\n7 Plains\n7 Island\n…';
    box.appendChild(ta);
    const warn = document.createElement('div');
    warn.className = 'warn';
    box.appendChild(warn);
    const actions = document.createElement('div');
    actions.className = 'actions';
    const cancel = document.createElement('button');
    cancel.className = 'ghost';
    cancel.textContent = 'Cancel';
    cancel.onclick = () => overlay.remove();
    const doImport = document.createElement('button');
    doImport.className = 'primary';
    doImport.id = 'cgc-import-confirm';
    doImport.textContent = 'Import';
    doImport.onclick = () => {
      const { main, material, unmatched } = this.parseList(ta.value);
      if (main.length === 0 && material.length === 0) {
        warn.textContent = 'Nothing matched — check the card names against this game.';
        return;
      }
      // deck IS this.mode.deck — mutate in place, then re-render the editor so
      // the pool/deck columns reflect the new list.
      deck.cards = main;
      if (this.meta.materialPool) deck.material = material;
      this.importReport = unmatched.length > 0
        ? `Imported ${main.length} card(s). Not found:\n${unmatched.join('\n')}`
        : undefined;
      overlay.remove();
      this.render();
    };
    actions.append(cancel, doImport);
    box.appendChild(actions);
    overlay.appendChild(box);
    overlay.onclick = e => { if (e.target === overlay) overlay.remove(); };
    this.el.appendChild(overlay);
    ta.focus();
  }
}
