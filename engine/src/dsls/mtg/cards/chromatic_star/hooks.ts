/** Bespoke hooks for chromatic_star — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                shatter_spark: {
                    on: 'LEFT_BATTLEFIELD',
                    looksBack: true,
                    handle: (state, self, action, _index) => {
                        const p = action.payload as { entityId?: string; toField?: string; fromPlayerId?: string };
                        if (p.entityId !== self.id || p.toField !== 'graveyard') return [];
                        return p.fromPlayerId ? [{ type: 'DRAW_CARD', payload: { playerId: p.fromPlayerId } }] : [];
                    },
                },
            };
