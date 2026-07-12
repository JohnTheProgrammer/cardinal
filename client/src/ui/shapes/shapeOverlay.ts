// ─── Shared interaction-shape widget layer ───────────────────────────────────
//
// The engine now stamps every choice template with an `answerShape` from the
// closed protocol vocabulary (`@cardinal/protocol`, 13 kinds). This module is
// the CLIENT half of that contract: ONE reusable widget per shape kind, keyed
// by `InteractionShape['kind']`, that builds an answer for a pending choice and
// submits it. A game adapter (`ShapeHost`) supplies only presentation policy —
// how to resolve an id to a visible card face and how to submit — while the
// widgets own layout + answer assembly. A new choice card whose shape already
// has a widget needs ZERO client code.
//
// The `WIDGETS` table is TYPE-EXHAUSTIVE over `InteractionShapeKind` (a mapped
// type): a future new kind added to the vocabulary is a compile error here
// until it gets a widget. The client coverage guards assert the same at runtime.
//
// GUARANTEED FLOOR: every widget can fall back to the generic enumerated-offers
// list (`renderGeneric`) — the `SUBMIT_CHOICE` candidates the host enumerates —
// so no pending choice can reach a dead end (the totality law's client mirror).
// The composable widgets (pick-n, order, partition, division, …) upgrade that
// floor to a purpose-built UI whenever they can derive their candidate model
// from the offers; when they can't, they delegate to the floor.

import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { FLAT, FONT_BODY, STAGE_W, STAGE_H, COLORS } from '../../theme';
import { flatButton } from '../../runtime/panes';
import {
  type InteractionShape,
  type InteractionShapeKind,
} from '@cardinal/protocol';
import { SHAPE_WIDGET_KINDS } from './kinds';

export { SHAPE_WIDGET_KINDS };

export type Answer = Record<string, unknown>;

/** The pending choice, projected to the little the widgets need. */
export interface ShapeChoice {
  id: string;
  name: string;
  counters: Record<string, unknown>;
}

/** Everything a widget needs from the host adapter. Game-agnostic: the adapter
 *  supplies card-face resolution + submit/probe; the widget owns the rest. */
export interface ShapeHost {
  choice: ShapeChoice;
  /** Enumerated `SUBMIT_CHOICE` answers for this choice (the guaranteed floor).
   *  Empty for a composable template the server does not enumerate. */
  offers: Answer[];
  /** Submit an answer (the host wraps it in the SUBMIT_CHOICE action + probes). */
  submit(answer: Answer): void;
  /** Dry-run an answer; null = legal, else the engine's rejection reason. */
  probe(answer: Answer): string | null;
  toast(msg: string): void;
  /** A visible card face for `id` at `scale`, or null → the id has no visible
   *  card and must render as a labeled button (the card-vs-button rule). */
  face(id: string, scale: number): Container | null;
  /** A human label (card name) for an id, else the id itself. */
  labelForId(id: string): string;
}

/** The `shapeFor(view, choice)` resolver: a pending-choice entity → its
 *  template def's declared `answerShape`, looked up through the game's card
 *  registry (`defOf`). A template with no declaration (or the explicit
 *  `enumerable` marker) resolves to the generic enumerated-offers floor. */
export function shapeForChoice(
  entityId: string,
  defOf: (id: string) => { answerShape?: InteractionShape } | undefined,
): InteractionShape {
  return defOf(entityId)?.answerShape ?? { kind: 'enumerable' };
}

// ─── small pure helpers (candidate model derived from the offer soup) ────────

/** The single entity id an answer references, if it names exactly one string
 *  value — the hook the generic renderer uses to decide card-face vs button. */
function singleId(answer: Answer): string | null {
  const strings = Object.values(answer).filter((v): v is string => typeof v === 'string');
  return strings.length === 1 ? strings[0]! : null;
}

/** The distinct ids appearing under `keys` across every offer (the candidate
 *  universe a composable widget picks/orders/bins over). Preserves first-seen
 *  order (matters for `order`/`partition` where the offer order is meaningful). */
function candidateIds(offers: Answer[], keys: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (v: unknown): void => {
    if (typeof v === 'string' && !seen.has(v)) { seen.add(v); out.push(v); }
  };
  for (const a of offers) for (const k of keys) {
    const v = a[k];
    if (Array.isArray(v)) v.forEach(add);
    else add(v);
  }
  return out;
}

/** Prettify an answer key: `payLife` / `to_graveyard` → `Pay life`. */
function pretty(k: string): string {
  const s = k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : k;
}

/** A readable label for an arbitrary enumerated answer — NEVER raw JSON. Ids
 *  resolve to card names; booleans/numbers/arrays get a terse gloss. */
function humanize(answer: Answer, host: ShapeHost): string {
  const keys = Object.keys(answer);
  if (keys.length === 0) return 'Decline / skip';
  const id = singleId(answer);
  if (id && host.labelForId(id) !== id) return host.labelForId(id);
  const parts = keys.map(k => {
    const v = answer[k];
    if (typeof v === 'boolean') return v ? pretty(k) : `Don't ${pretty(k).toLowerCase()}`;
    if (typeof v === 'number') return `${pretty(k)} ${v}`;
    if (typeof v === 'string') return host.labelForId(v) !== v ? host.labelForId(v) : pretty(v);
    if (Array.isArray(v)) return `${pretty(k)} (${v.length})`;
    if (v && typeof v === 'object') return `${pretty(k)}…`;
    return pretty(k);
  });
  return parts.join(' · ');
}

// ─── the overlay ─────────────────────────────────────────────────────────────

/** Per-kind widget: narrows the shape by its `kind`. */
type Widget<K extends InteractionShapeKind> =
  (shape: Extract<InteractionShape, { kind: K }>, host: ShapeHost) => void;
/** Exhaustive over the vocabulary — a missing/added kind fails to compile. */
type WidgetTable = { [K in InteractionShapeKind]: Widget<K> };

export class ShapeOverlay extends Container {
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  /** The kind→widget registry. Exhaustive by construction (WidgetTable). */
  private readonly widgets: WidgetTable = {
    immediate: (_s, h) => this.renderImmediate(h),
    enumerable: (_s, h) => this.renderGeneric(h),
    // find's generic FLOOR: the server-enumerated legal picks + decline. The
    // rich search-pool view (whole revealed zone, inert illegals) is the MTG
    // overlay's renderSearchPick — this keeps the shape coverable everywhere.
    find: (_s, h) => this.renderGeneric(h),
    'confirm-decline': (s, h) => this.renderConfirmDecline(s, h),
    targeted: (s, h) => this.renderTargeted(s, h),
    'mode-select': (s, h) => this.renderModeSelect(s, h),
    scalar: (s, h) => this.renderScalar(s, h),
    'pick-n': (s, h) => this.renderPickN(s, h),
    order: (s, h) => this.renderOrder(s, h),
    partition: (s, h) => this.renderPartition(s, h),
    division: (s, h) => this.renderDivision(s, h),
    'compose-declaration': (_s, h) => this.renderGeneric(h),
    name: (s, h) => this.renderName(s, h),
    palette: (s, h) => this.renderPalette(s, h),
  };

  /** The kinds this overlay covers (for the coverage guards). */
  static readonly KINDS: InteractionShapeKind[] = SHAPE_WIDGET_KINDS;

  constructor() {
    super();
    this.visible = false;
    this.eventMode = 'static';
    this.zIndex = 900;
  }

  clear(): void {
    this.visible = false;
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
    this.removeChildren().forEach(c => c.destroy({ children: true }));
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
    super.destroy(options);
  }

  /** Render the widget for `shape`, driven by `host`. Idempotent-safe: rebuilds
   *  from scratch each call (the caller re-renders on every seat sync). */
  render(shape: InteractionShape, host: ShapeHost): void {
    this.clear();
    this.visible = true;
    this.dim();
    this.title(host.choice.name || host.choice.id);
    const widget = this.widgets[shape.kind] as (s: InteractionShape, h: ShapeHost) => void;
    widget(shape, host);
  }

  // ─── shared chrome ──────────────────────────────────────────────────────────

  private dim(): void {
    const g = new Graphics();
    g.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x05070a, alpha: 0.68 });
    g.eventMode = 'static'; // swallow clicks behind the overlay
    this.addChild(g);
  }

  private title(text: string): void {
    const t = new Text({
      text,
      style: new TextStyle({
        fontFamily: FONT_BODY, fontSize: 24, fontWeight: 'bold', fill: FLAT.text,
        stroke: { color: 0x000000, width: 4 }, wordWrap: true, wordWrapWidth: 1200, align: 'center',
      }),
    });
    t.anchor.set(0.5);
    t.position.set(STAGE_W / 2, 150);
    this.addChild(t);
  }

  private hint(text: string): void {
    if (!text) return;
    const t = new Text({
      text,
      style: new TextStyle({
        fontFamily: FONT_BODY, fontSize: 17, fill: 0xffd27a, align: 'center',
        stroke: { color: 0x000000, width: 3 }, wordWrap: true, wordWrapWidth: 1100,
      }),
    });
    t.anchor.set(0.5);
    t.position.set(STAGE_W / 2, 210);
    this.addChild(t);
  }

  private button(label: string, x: number, y: number, onTap: () => void, w = 300, labelColor?: number): Container {
    return this.verbButton(label, x, y, onTap, w, labelColor).node;
  }

  /** A button with a DISABLED state (batch 6 B — closed-language rule: the
   *  committing verb is visible from FIRST RENDER; before a valid selection it
   *  renders GRAYED and inert, never absent). Mirror of the MTG overlay's
   *  verbButton — this is the generic (HS/GA) half of the same sweep. */
  private verbButton(label: string, x: number, y: number, onTap: () => void, w = 300, labelColor?: number):
    { node: Container; setEnabled: (on: boolean) => void; setLabel: (s: string) => void } {
    const { button, label: labelText } = flatButton(label, w, 40);
    const activeFill = labelColor !== undefined ? labelColor : labelText.style.fill;
    if (labelColor !== undefined) labelText.style.fill = labelColor;
    button.position.set(x, y);
    button.on('pointertap', onTap);
    this.addChild(button);
    const setEnabled = (on: boolean): void => {
      button.eventMode = on ? 'static' : 'none';
      button.cursor = on ? 'pointer' : 'default';
      button.alpha = on ? 1 : 0.45;
      labelText.style.fill = on ? activeFill : 0x8a8a90;
    };
    return { node: button, setEnabled, setLabel: (t: string) => { labelText.text = t; } };
  }

  /** A centered row of labeled buttons submitting fixed answers. An option may
   *  carry a `color` (the button-language DECLINE red for a decline/skip). */
  private buttonRow(options: { label: string; answer: Answer; color?: number }[], host: ShapeHost, low = false): void {
    const y = low ? STAGE_H - 110 : STAGE_H / 2 + 120;
    const n = options.length;
    options.forEach((opt, i) => {
      const x = STAGE_W / 2 + (i - (n - 1) / 2) * 340;
      this.button(opt.label, x, y, () => host.submit(opt.answer), 320, opt.color);
    });
  }

  /** A centered grid of clickable card faces, each submitting its answer. */
  private faceGrid(items: { id: string; answer: Answer }[], host: ShapeHost): void {
    const n = Math.min(items.length, 8);
    const gap = Math.min(180, n > 1 ? 1200 / (n - 1) : 0);
    items.slice(0, 8).forEach((item, i) => {
      const face = host.face(item.id, 1.4);
      if (!face) return;
      face.position.set(STAGE_W / 2 + (i - (n - 1) / 2) * gap, STAGE_H / 2 - 40);
      face.eventMode = 'static';
      face.cursor = 'pointer';
      face.on('pointertap', () => host.submit(item.answer));
      this.addChild(face);
    });
  }

  // ─── the generic floor: enumerated offers ───────────────────────────────────

  /** The guaranteed floor. Offers whose single id resolves to a VISIBLE card
   *  render as clickable faces; `{}` renders as Decline; everything else is a
   *  labeled button (humanized — never raw JSON). No offers at all ⇒ a single
   *  Continue that acknowledges with `{}` (the totality-law escape hatch). */
  private renderGeneric(host: ShapeHost): void {
    const offers = host.offers;
    if (offers.length === 0) {
      this.buttonRow([{ label: 'Continue', answer: {} }], host);
      return;
    }
    const faces: { id: string; answer: Answer }[] = [];
    const buttons: { label: string; answer: Answer; color?: number }[] = [];
    let decline: Answer | null = null;
    for (const a of offers) {
      if (Object.keys(a).length === 0) { decline ??= a; continue; }
      const id = singleId(a);
      if (id && host.face(id, 1) !== null) faces.push({ id, answer: a });
      else buttons.push({ label: humanize(a, host), answer: a });
    }
    if (faces.length > 0) this.faceGrid(faces, host);
    // A decline is a real, irreversible choice → DECLINE red (button language).
    if (decline) buttons.push({ label: 'Decline / skip', answer: decline, color: COLORS.declineBrightRed });
    if (buttons.length > 0) this.buttonRow(buttons, host, faces.length > 0);
  }

  // ─── per-kind widgets ───────────────────────────────────────────────────────

  private renderImmediate(host: ShapeHost): void {
    const answer = host.offers[0] ?? {};
    this.button('Continue', STAGE_W / 2, STAGE_H / 2 + 120, () => host.submit(answer), 320);
  }

  private renderConfirmDecline(shape: Extract<InteractionShape, { kind: 'confirm-decline' }>, host: ShapeHost): void {
    // Prefer the server's own true/false offers (they carry the exact answer
    // objects); else synthesize `{ [key]: bool }`.
    const forVal = (v: boolean): Answer =>
      host.offers.find(a => a[shape.key] === v) ?? { [shape.key]: v };
    this.buttonRow([
      { label: pretty(shape.key), answer: forVal(true) },
      { label: `Don't ${pretty(shape.key).toLowerCase()}`, answer: forVal(false) },
    ], host);
  }

  private renderModeSelect(shape: Extract<InteractionShape, { kind: 'mode-select' }>, host: ShapeHost): void {
    // One labeled button per offered mode (each offer names the mode + any
    // sub-selection it composed). Falls back to the generic floor if the server
    // enumerated nothing.
    if (host.offers.length === 0) { this.renderGeneric(host); return; }
    const options = host.offers.map(a => ({ label: humanize(a, host), answer: a }));
    this.buttonRow(options, host);
  }

  private renderTargeted(shape: Extract<InteractionShape, { kind: 'targeted' }>, host: ShapeHost): void {
    const min = shape.min ?? 1;
    const max = shape.max ?? 1;
    // Candidate ids come from the enumerated offers (each names its target[s]).
    const ids = candidateIds(host.offers, [shape.key]);
    if (ids.length === 0) { this.renderGeneric(host); return; } // no id candidates → floor

    // Single-pick: click a face to commit that target directly (offers carry the
    // exact answer). This is the "candidates resolve visible" board-pick as an
    // in-overlay face grid.
    if (max <= 1) {
      const items = ids.map(id => ({
        id,
        answer: host.offers.find(a => a[shape.key] === id
          || (Array.isArray(a[shape.key]) && (a[shape.key] as unknown[]).length === 1 && (a[shape.key] as unknown[])[0] === id))
          ?? { [shape.key]: id },
      }));
      const faceItems = items.filter(it => host.face(it.id, 1) !== null);
      if (faceItems.length > 0) this.faceGrid(faceItems, host);
      const buttonItems = items.filter(it => host.face(it.id, 1) === null);
      const row = buttonItems.map(it => ({ label: host.labelForId(it.id), answer: it.answer }));
      if (min === 0) {
        const declineOffer = host.offers.find(a => a[shape.key] === null || Object.keys(a).length === 0);
        row.push({ label: 'No target', answer: declineOffer ?? { [shape.key]: null } });
      }
      if (row.length > 0) this.buttonRow(row, host, faceItems.length > 0);
      return;
    }
    // Multi-target: toggle a subset then confirm.
    this.pickSubset(ids, host, { min, max, ordered: false }, picked => ({ [shape.key]: picked }));
  }

  private renderScalar(shape: Extract<InteractionShape, { kind: 'scalar' }>, host: ShapeHost): void {
    const min = shape.min;
    // Dynamic upper bound: read the max n the offers enumerate, else the counter.
    let max = typeof shape.max === 'number' ? shape.max : min;
    if (shape.max === 'dynamic') {
      const fromOffers = host.offers
        .map(a => a[shape.key]).filter((v): v is number => typeof v === 'number');
      const fromCounter = host.choice.counters[shape.key];
      max = fromOffers.length > 0 ? Math.max(...fromOffers)
        : typeof fromCounter === 'number' ? fromCounter : min;
    }
    max = Math.max(min, max);
    let n = min;
    this.hint(`Choose a value (${min}–${max}).`);
    const value = new Text({
      text: String(n),
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 44, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x000000, width: 4 } }),
    });
    value.anchor.set(0.5);
    value.position.set(STAGE_W / 2, STAGE_H / 2 - 20);
    this.addChild(value);
    const step = (d: number): void => { n = Math.max(min, Math.min(max, n + d)); value.text = String(n); };
    this.button('−', STAGE_W / 2 - 120, STAGE_H / 2 - 20, () => step(-1), 70);
    this.button('+', STAGE_W / 2 + 120, STAGE_H / 2 - 20, () => step(1), 70);
    this.button('CONFIRM', STAGE_W / 2, STAGE_H - 56, () => {
      const offer = host.offers.find(a => a[shape.key] === n);
      host.submit(offer ?? { [shape.key]: n });
    }, 320, COLORS.confirmGreen);
  }

  private renderPickN(shape: Extract<InteractionShape, { kind: 'pick-n' }>, host: ShapeHost): void {
    const ids = candidateIds(host.offers, shape.answerKeys);
    if (ids.length === 0) { this.renderGeneric(host); return; }
    const min = shape.min;
    const max = typeof shape.max === 'number' ? shape.max : ids.length; // dynamic/unbounded → all
    const pickedKey = shape.answerKeys[0]!;
    const restKey = shape.answerKeys[1];
    this.pickSubset(ids, host, { min, max, ordered: shape.ordered === true }, (picked) => {
      const answer: Answer = { [pickedKey]: picked };
      if (restKey) answer[restKey] = ids.filter(id => !picked.includes(id));
      return answer;
    });
  }

  private renderOrder(shape: Extract<InteractionShape, { kind: 'order' }>, host: ShapeHost): void {
    // The item universe = the first offer's ordered array (every permutation
    // contains the same items). Elements may be ids OR abstract indices; we
    // preserve the raw element and submit the clicked order.
    const first = host.offers.find(a => Array.isArray(a[shape.key]));
    const items = (first?.[shape.key] as unknown[] | undefined) ?? [];
    if (items.length === 0) { this.renderGeneric(host); return; }
    this.hint('Click items in the order they should resolve (first click resolves first).');
    const chosen: number[] = [];
    const badges: Text[] = [];
    let paintConfirm: () => void = () => {};
    const repaint = (): void => {
      items.forEach((_v, i) => {
        const at = chosen.indexOf(i);
        badges[i]!.text = at >= 0 ? String(at + 1) : '';
      });
      paintConfirm();
    };
    const n = items.length;
    const gap = Math.min(300, n > 1 ? 1000 / (n - 1) : 0);
    items.forEach((el, i) => {
      const label = typeof el === 'string' ? host.labelForId(el) : `#${String(el)}`;
      const { button } = flatButton(label, 240, 48);
      button.position.set(STAGE_W / 2 + (i - (n - 1) / 2) * gap, STAGE_H / 2 - 20);
      button.on('pointertap', () => {
        const at = chosen.indexOf(i);
        if (at >= 0) chosen.splice(at, 1); else chosen.push(i);
        repaint();
      });
      this.addChild(button);
      const badge = new Text({
        text: '', style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 30, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 5 } }),
      });
      badge.anchor.set(0.5);
      badge.position.set(button.x, button.y - 44);
      this.addChild(badge);
      badges.push(badge);
    });
    const confirmOrder = this.verbButton('CONFIRM ORDER', STAGE_W / 2, STAGE_H - 56, () => {
      if (chosen.length !== items.length) { host.toast(`Order all ${items.length} items first.`); return; }
      host.submit({ [shape.key]: chosen.map(i => items[i]) });
    }, 320, COLORS.confirmGreen);
    // grayed until fully ordered (batch 6 B); repaint keeps it in sync
    paintConfirm = () => confirmOrder.setEnabled(chosen.length === items.length);
    paintConfirm();
  }

  private renderPartition(shape: Extract<InteractionShape, { kind: 'partition' }>, host: ShapeHost): void {
    const bins = shape.bins;
    const ids = candidateIds(host.offers, bins);
    if (ids.length === 0) { this.renderGeneric(host); return; }
    this.hint(`Click a card to cycle its bin: ${bins.join(' → ')}.`);
    const assign = new Map<string, number>();
    ids.forEach(id => assign.set(id, 0));
    const tags = new Map<string, Text>();
    const paint = (): void => ids.forEach(id => { tags.get(id)!.text = bins[assign.get(id)!]!; });
    const n = ids.length;
    const gap = Math.min(180, n > 1 ? 1000 / (n - 1) : 0);
    ids.forEach((id, i) => {
      const face = host.face(id, 1.2) ?? this.textCard(host.labelForId(id));
      face.position.set(STAGE_W / 2 + (i - (n - 1) / 2) * gap, STAGE_H / 2 - 40);
      face.eventMode = 'static';
      face.cursor = 'pointer';
      face.on('pointertap', () => { assign.set(id, (assign.get(id)! + 1) % bins.length); paint(); });
      this.addChild(face);
      const tag = new Text({
        text: '', style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 18, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 4 } }),
      });
      tag.anchor.set(0.5);
      tag.position.set(face.x, face.y + 110);
      this.addChild(tag);
      tags.set(id, tag);
    });
    paint();
    this.button('CONFIRM', STAGE_W / 2, STAGE_H - 56, () => {
      const answer: Answer = {};
      bins.forEach(b => { answer[b] = []; });
      // Preserve first-bin ordering (a scry-like top) by candidate order.
      for (const id of ids) (answer[bins[assign.get(id)!]!] as string[]).push(id);
      host.submit(answer);
    }, 320, COLORS.confirmGreen);
  }

  private renderDivision(shape: Extract<InteractionShape, { kind: 'division' }>, host: ShapeHost): void {
    // Targets + the total come from the offers (each offer is a full division
    // map under `key`); the total is any offer's sum, or the counter.
    const maps = host.offers
      .map(a => a[shape.key])
      .filter((v): v is Record<string, number> => !!v && typeof v === 'object' && !Array.isArray(v));
    const targets = candidateIds(maps.map(m => ({ ids: Object.keys(m) })), ['ids']);
    let total = typeof shape.total === 'number' ? shape.total : 0;
    if (shape.total === 'dynamic') {
      const fromOffer = maps.map(m => Object.values(m).reduce((a, b) => a + (b as number), 0));
      const fromCounter = host.choice.counters['amount'] ?? host.choice.counters['x'];
      total = fromOffer.length > 0 ? Math.max(...fromOffer) : typeof fromCounter === 'number' ? fromCounter : 0;
    }
    if (targets.length === 0 || total <= 0) { this.renderGeneric(host); return; }

    const alloc = new Map<string, number>();
    targets.forEach(t => alloc.set(t, 0));
    // Auto-fill default: pile the whole total onto the first target.
    alloc.set(targets[0]!, total);
    this.hint(`Divide ${total} among the targets.`);
    let refresh: () => void = () => {};
    const n = targets.length;
    const gap = Math.min(300, n > 1 ? 1000 / (n - 1) : 0);
    targets.forEach((t, i) => {
      const x = STAGE_W / 2 + (i - (n - 1) / 2) * gap;
      const face = host.face(t, 1.1) ?? this.textCard(host.labelForId(t));
      face.position.set(x, STAGE_H / 2 - 70);
      this.addChild(face);
      const amt = new Text({
        text: String(alloc.get(t)), style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 30, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 4 } }),
      });
      amt.anchor.set(0.5); amt.position.set(x, STAGE_H / 2 + 60); this.addChild(amt);
      const step = (d: number): void => {
        const sum = [...alloc.values()].reduce((a, b) => a + b, 0);
        const next = Math.max(0, alloc.get(t)! + d);
        if (d > 0 && sum >= total) { host.toast(`Only ${total} to divide.`); return; }
        alloc.set(t, next); amt.text = String(next); refresh();
      };
      this.button('−', x - 60, STAGE_H / 2 + 60, () => step(-1), 60);
      this.button('+', x + 60, STAGE_H / 2 + 60, () => step(1), 60);
    });
    const confirm = this.verbButton(`CONFIRM (0/${total})`, STAGE_W / 2, STAGE_H - 56, () => {
      const sum = [...alloc.values()].reduce((a, b) => a + b, 0);
      if (sum !== total) { host.toast(`Assign all ${total} (currently ${sum}).`); return; }
      const division: Record<string, number> = {};
      alloc.forEach((v, id) => { if (v > 0) division[id] = v; });
      host.submit({ [shape.key]: division });
    }, 320, COLORS.confirmGreen);
    refresh = () => { // grayed until the full amount is divided (batch 6 B)
      const sum = [...alloc.values()].reduce((a, b) => a + b, 0);
      confirm.setLabel(`CONFIRM (${sum}/${total})`);
      confirm.setEnabled(sum === total);
    };
    refresh();
  }

  private renderPalette(shape: Extract<InteractionShape, { kind: 'palette' }>, host: ShapeHost): void {
    const count = typeof shape.count === 'number' ? shape.count
      : typeof host.choice.counters[shape.key] === 'number' ? host.choice.counters[shape.key] as number
      : 1;
    this.hint(`Choose ${count} symbol(s).`);
    const picked: string[] = [];
    const readout = new Text({
      text: '', style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 40, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x000000, width: 5 } }),
    });
    readout.anchor.set(0.5); readout.position.set(STAGE_W / 2, STAGE_H / 2 - 90); this.addChild(readout);
    let paintConfirm: () => void = () => {};
    const paint = (): void => { readout.text = picked.join(' '); paintConfirm(); };
    shape.symbols.forEach((sym, i) => {
      const x = STAGE_W / 2 + (i - (shape.symbols.length - 1) / 2) * 120;
      this.button(sym, x, STAGE_H / 2, () => {
        if (picked.length >= count) { host.toast(`Already chose ${count} — undo first.`); return; }
        picked.push(sym); paint();
      }, 96);
    });
    this.button('Undo', STAGE_W / 2 - 320, STAGE_H - 56, () => { picked.pop(); paint(); }, 200, COLORS.cancelDullRed);
    const confirm = this.verbButton('CONFIRM', STAGE_W / 2, STAGE_H - 56, () => {
      if (picked.length !== count) { host.toast(`Choose exactly ${count}.`); return; }
      host.submit({ [shape.key]: picked.join('') });
    }, 200, COLORS.confirmGreen);
    paintConfirm = () => confirm.setEnabled(picked.length === count); // grayed until complete (batch 6 B)
    paintConfirm();
  }

  private renderName(shape: Extract<InteractionShape, { kind: 'name' }>, host: ShapeHost): void {
    // Text input when the shell has a keyboard (it does); the offers, if any,
    // double as a labeled enumerable fallback below the field.
    this.hint('Type a card name, then press Enter.');
    let query = '';
    const field = new Text({
      text: '(type a card name)', style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 30, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x000000, width: 4 } }),
    });
    field.anchor.set(0.5); field.position.set(STAGE_W / 2, STAGE_H / 2 - 40); this.addChild(field);
    const paint = (): void => { field.text = query ? `"${query}"` : '(type a card name)'; };
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Backspace') { query = query.slice(0, -1); paint(); }
      else if (e.key === 'Enter' && query) host.submit({ [shape.key]: query });
      else if (e.key.length === 1 && /[a-z0-9 ',-]/i.test(e.key)) { query += e.key; paint(); }
    };
    window.addEventListener('keydown', this.keyHandler);
    this.button('Name it (Enter)', STAGE_W / 2, STAGE_H - 150, () => {
      if (query) host.submit({ [shape.key]: query }); else host.toast('Type a card name first.');
    }, 320);
    // enumerable fallback: any server-offered names as buttons.
    const offered = host.offers
      .map(a => a[shape.key]).filter((v): v is string => typeof v === 'string');
    if (offered.length > 0) {
      this.buttonRow(offered.slice(0, 4).map(nm => ({ label: nm, answer: { [shape.key]: nm } })), host, true);
    }
  }

  // ─── shared subset picker (pick-n / multi-target) ───────────────────────────

  /** Toggle a subset of `ids` within [min,max]; `ordered` shows click-order
   *  badges (and submits in click order). `build` turns the picks into the
   *  answer object. Faces resolve to visible cards; unresolved ids get a chip. */
  private pickSubset(
    ids: string[], host: ShapeHost,
    opts: { min: number; max: number; ordered: boolean },
    build: (picked: string[]) => Answer,
  ): void {
    const picked: string[] = [];
    const badges = new Map<string, Text>();
    const faces = new Map<string, Container>();
    this.hint(opts.min === opts.max
      ? `Choose ${opts.max}.`
      : `Choose ${opts.min}–${opts.max === ids.length ? 'any' : opts.max}.`);
    let refresh: () => void = () => {};
    const n = ids.length;
    const gap = Math.min(180, n > 1 ? 1100 / (n - 1) : 0);
    const repaint = (): void => {
      ids.forEach(id => {
        const at = picked.indexOf(id);
        badges.get(id)!.text = at < 0 ? '' : opts.ordered ? String(at + 1) : '✓';
        const face = faces.get(id)!;
        face.alpha = at < 0 ? 0.72 : 1;
      });
      refresh();
    };
    ids.forEach((id, i) => {
      const face = host.face(id, 1.3) ?? this.textCard(host.labelForId(id));
      face.position.set(STAGE_W / 2 + (i - (n - 1) / 2) * gap, STAGE_H / 2 - 40);
      face.eventMode = 'static';
      face.cursor = 'pointer';
      face.on('pointertap', () => {
        const at = picked.indexOf(id);
        if (at >= 0) picked.splice(at, 1);
        else if (picked.length >= opts.max) { host.toast(`Already ${opts.max} chosen — unpick one first.`); return; }
        else picked.push(id);
        repaint();
      });
      this.addChild(face);
      faces.set(id, face);
      const badge = new Text({
        text: '', style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 30, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 5 } }),
      });
      badge.anchor.set(0.5);
      badge.position.set(face.x, face.y - 100);
      this.addChild(badge);
      badges.set(id, badge);
    });
    const label = (): string => `CONFIRM (${picked.length}${opts.min === opts.max ? `/${opts.max}` : ''})`;
    const confirm = this.verbButton(label(), STAGE_W / 2, STAGE_H - 56, () => {
      if (picked.length < opts.min || picked.length > opts.max) {
        host.toast(opts.min === opts.max ? `Choose ${opts.min} first.` : `Choose ${opts.min}–${opts.max} first.`);
        return;
      }
      host.submit(build([...picked]));
    }, 320, COLORS.confirmGreen);
    refresh = () => { // grayed until the pick window is satisfied (batch 6 B)
      confirm.setLabel(label());
      confirm.setEnabled(picked.length >= opts.min && picked.length <= opts.max);
    };
    refresh();
    repaint();
  }

  /** A flat text "card" for an id with no visible face (a fallback chip). */
  private textCard(label: string): Container {
    const c = new Container();
    const g = new Graphics();
    g.roundRect(-70, -96, 140, 192, 8).fill({ color: FLAT.panelBg });
    g.roundRect(-70, -96, 140, 192, 8).stroke({ width: 1, color: FLAT.paneBorder });
    c.addChild(g);
    const t = new Text({
      text: label, style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: FLAT.text, wordWrap: true, wordWrapWidth: 128, align: 'center' }),
    });
    t.anchor.set(0.5);
    c.addChild(t);
    return c;
  }
}
