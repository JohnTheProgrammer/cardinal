/** Bespoke hooks for dack_emblem — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { gainControl } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                grand_theft: {
                    on: 'SPELL_CAST',
                    handle: (state, self, action) => {
                        const owner = (self as MtgCardInstance).owner as string | undefined;
                        if (!owner || action.playerId !== owner) return [];
                        const targets = (action.payload?.targets as string[] | undefined) ?? [];
                        return targets.flatMap(t => {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            return loc && loc.fieldName === 'battlefield' ? gainControl(state, t, owner) : [];
                        });
                    },
                },
            };
