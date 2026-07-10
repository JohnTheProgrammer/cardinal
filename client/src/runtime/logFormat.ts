// ─── Game-log helpers: turn a step's delta into Cockatrice-style lines ──────
// Shared resolution utilities; each game supplies its own formatStep (the
// verbs differ) in games/<game>/logFormat.ts.

export interface LogEntry {
  text: string;
  color?: number;
  bold?: boolean;
  /** Template id of the card this line references — hovering the line
   *  previews it in the Card Info pane. */
  cardKey?: string;
}

/** snake_case template id → Title Case ("hired_claw" → "Hired Claw"). */
export function pretty(id: string): string {
  return id.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

/** Find a display name for an instance id anywhere in a view's fields.
 *  Returns null for hidden stubs (the caller says "a card"). */
export function nameIn(view: { fields: Record<string, unknown>; players: string[] }, id: string): string | null {
  if (view.players.includes(id)) return id;
  const m = /^hero_(.+)$/.exec(id);
  if (m) return `${m[1]}'s hero`;
  const scan = (arr: unknown): string | null => {
    if (!Array.isArray(arr)) return null;
    for (const e of arr as { id?: string; name?: string; entityId?: string; hidden?: boolean }[]) {
      if (e?.id === id) {
        if (e.hidden) return null;
        return e.name ?? (e.entityId ? pretty(e.entityId) : null);
      }
    }
    return null;
  };
  for (const field of Object.values(view.fields)) {
    const direct = scan(field);
    if (direct) return direct;
    if (field && typeof field === 'object' && !Array.isArray(field)) {
      for (const part of Object.values(field as Record<string, unknown>)) {
        const found = scan(part);
        if (found) return found;
      }
    }
  }
  return null;
}

/** The TEMPLATE id behind an instance id, if visible ('' / hidden → null). */
export function keyIn(view: { fields: Record<string, unknown>; players: string[] }, id: unknown): string | null {
  if (typeof id !== 'string' || id === '' || view.players.includes(id)) return null;
  const scan = (arr: unknown): string | null => {
    if (!Array.isArray(arr)) return null;
    for (const e of arr as { id?: string; entityId?: string; hidden?: boolean }[]) {
      if (e?.id === id) return e.hidden || !e.entityId ? null : e.entityId;
    }
    return null;
  };
  for (const field of Object.values(view.fields)) {
    const direct = scan(field);
    if (direct) return direct;
    if (field && typeof field === 'object' && !Array.isArray(field)) {
      for (const part of Object.values(field as Record<string, unknown>)) {
        const found = scan(part);
        if (found) return found;
      }
    }
  }
  return null;
}

/** Name an id, with a fallback for hidden/gone things. */
export function nameOr(view: { fields: Record<string, unknown>; players: string[] }, id: unknown, fallback = 'a card'): string {
  if (typeof id !== 'string' || id === '') return fallback;
  return nameIn(view, id) ?? fallback;
}
