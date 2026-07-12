/** Bespoke hooks for jennifer_walters — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { transformTo } from '../../utils.js';

export const prohibitCast: NonNullable<MtgCardDef['prohibitCast']> = (state, casterId, _card) => {
                const owner = state.players.find(p =>
                    (state.fields.battlefield[p] || []).some(c =>
                        c.entityId === 'jennifer_walters' || c.entityId === 'sensational_she_hulk'));
                if (!owner || casterId === owner) return null;
                return state.turnState.activePlayerId === owner
                    ? "Jennifer Walters: opponents can't cast spells during her controller's turn." : null;
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                hulk_out: {
                    name: 'Jennifer Walters: transform', manaCost: '3GWW', sorceryOnly: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        transformTo(state, instance.counters!.source as string, 'sensational_she_hulk'),
                },
            };
