/** Bespoke hooks for upheaval — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state) => state.players.flatMap(pid =>
                (state.fields.battlefield[pid] || []).map(c =>
                    moveEntity({ entityId: c.id, toField: 'hand', toPlayerId: (c.owner as string | undefined) ?? pid })));
