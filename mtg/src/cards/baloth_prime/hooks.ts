/** Bespoke hooks for baloth_prime — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                stampede: {
                    on: ['ACTIVATE_ABILITY', 'SPELL_CAST'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const candidates = [
                            action.payload?.sourceId as string | undefined,
                            ...(((action.payload?.payment as { sacrifice?: string[] } | undefined)?.sacrifice) ?? []),
                        ].filter((x): x is string => typeof x === 'string');
                        let lands = 0;
                        for (const id of candidates) {
                            for (const p of state.players) {
                                const c = (state.fields.graveyard[p] || []).find(x => x.id === id);
                                if (c && getCardBehavior(getMtgDsl(), c).types.includes('land')) lands++;
                            }
                        }
                        if (lands === 0) return [];
                        return [
                            ...mintCreatureTokens(state, 'beast_token_44', controller, lands, { uniq: index, enterCounters: { tapped: true } }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'tapped', operation: 'set', value: false }), // stun-gated by the replacement
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                forage: {
                    name: 'Baloth Prime: {4}, Sacrifice a land: gain 2 life',
                    manaCost: '4',
                    costComponents: { sacrifice: { type: 'land', count: 1 } },
                    resolveEffect: (state, _instance, controllerId) => gainLife(state, controllerId, 2),
                },
            };
