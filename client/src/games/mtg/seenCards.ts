// ─── Seen-cards memory (client-side knowledge persistence) ──────────────────
// The engine deliberately remembers nothing for you: `state.reveals` only
// describes what is visible RIGHT NOW, and hidden stubs are identity-less.
// Remembering a Thoughtseize peek or a Vampiric-Tutor'd top card is the
// client's job (spec §9-10). This tracker scans each view for hidden-zone
// cards that are currently readable and keeps them after they re-hide.
//
// Fuzziness is inherent: once re-hidden, a card can't be tracked through the
// zone (stubs carry no ids), so a memory is pruned when a MATCHING card shows
// up in that player's public zones (it's public knowledge now) and a player's
// whole library memory dies on any SHUFFLE_FIELD of that library.
// Hotseat caveat: one tracker serves whichever seat is rendered, so hotseat
// merges both players' knowledge — fine for a debug bench, wrong for netplay.

import type { GameAction, MState, MtgCardInstance } from './engine';

export interface SeenCard { id: string; entityId: string; name: string; turn: number }

export class SeenCards {
  /** `${pid}|${zone}` → seen cards, oldest first. */
  private seen = new Map<string, SeenCard[]>();

  /** Record everything readable in hidden zones of this view. */
  note(state: MState, viewerPid: string): void {
    const turn = state.turnState.turnNumber;
    for (const zone of ['hand', 'deck'] as const) {
      for (const pid of state.players) {
        if (zone === 'hand' && pid === viewerPid) continue; // your own hand isn't "memory"
        const key = `${pid}|${zone}`;
        const list = this.seen.get(key) ?? [];
        for (const c of (state.fields[zone][pid] || []) as MtgCardInstance[]) {
          if (!c || c.entityId === '' || c.id === '') continue; // hidden stub
          if (!list.some(s => s.id === c.id)) list.push({ id: c.id, entityId: c.entityId, name: c.name, turn });
        }
        if (list.length > 0) this.seen.set(key, list);
      }
    }
    // A memory that surfaced in public view is no longer worth remembering.
    // Nothing tracked → nothing to prune (skip the whole public-zone scan).
    if (this.seen.size === 0) return;
    const publicIds = new Set<string>();
    for (const zone of ['battlefield', 'graveyard', 'exile'] as const) {
      for (const pid of state.players) for (const c of state.fields[zone][pid] || []) publicIds.add(c.id);
    }
    for (const c of state.fields.stack || []) publicIds.add(c.id);
    for (const [key, list] of this.seen) {
      const kept = list.filter(s => !publicIds.has(s.id));
      if (kept.length !== list.length) this.seen.set(key, kept); // only reallocate on a real change
    }
  }

  /** Delta tap: a shuffled library invalidates everything known about it. */
  noteDelta(delta: GameAction[]): void {
    for (const a of delta) {
      if (a.type !== 'SHUFFLE_FIELD') continue;
      const p = (a.payload ?? {}) as { field?: string; playerId?: string };
      if (p.field === 'deck' && typeof p.playerId === 'string') this.seen.delete(`${p.playerId}|deck`);
    }
  }

  forZone(pid: string, zone: 'hand' | 'deck'): SeenCard[] {
    return this.seen.get(`${pid}|${zone}`) ?? [];
  }

  reset(): void {
    this.seen.clear();
  }
}
