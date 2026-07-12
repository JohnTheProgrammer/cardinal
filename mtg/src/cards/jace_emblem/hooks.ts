/** Bespoke hooks for jace_emblem — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, MtgCardInstance } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                mindstorm: {
                    on: 'SPELL_CAST',
                    handle: (state, self, action) => {
                        const owner = (self as MtgCardInstance).owner as string | undefined;
                        if (!owner || action.playerId !== owner) return [];
                        const opp = state.players.find(p => p !== owner);
                        if (!opp) return [];
                        return (state.fields.deck[opp] || []).slice(0, 5).map(c =>
                            moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: opp }));
                    },
                },
            };
