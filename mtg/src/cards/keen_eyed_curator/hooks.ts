/** Bespoke hooks for keen_eyed_curator — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                enrich: {
                    aura: true,
                    matchTarget: (state, source, target) => {
                        if (target.id !== source.id) return false;
                        const types = new Set<string>();
                        for (const p of state.players) {
                            for (const c of state.fields.exile[p] || []) {
                                if (c.counters?.jailedBy === source.id) {
                                    for (const t of getCardBehavior(getMtgDsl(), c).types) types.add(t);
                                }
                            }
                        }
                        return types.size >= 4;
                    },
                    layer: '7c',
                    calculatePower: (base) => base + 4,
                    calculateToughness: (base) => base + 4,
                    grantKeywords: ['trample'],
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                collect: {
                    name: 'Keen-Eyed Curator: exile target card from a graveyard', manaCost: '1',
                    validateTargets: (state, targets) => {
                        if (targets.length !== 1) return 'Requires one target card in a graveyard.';
                        const found = state.players.some(p => (state.fields.graveyard[p] || []).some(c => c.id === targets[0]));
                        return found ? true : `'${targets[0]}' is not in a graveyard.`;
                    },
                    resolveEffect: (state, instance, _controller, targets) => {
                        const t = targets[0]!;
                        const source = instance.counters!.source as string;
                        for (const p of state.players) {
                            const c = (state.fields.graveyard[p] || []).find(x => x.id === t);
                            if (c) {
                                return [
                                    modifyEntityCounter({ entityId: t, counterKey: 'jailedBy', operation: 'set', value: source }),
                                    moveEntity({ entityId: t, toField: 'exile', toPlayerId: (c.owner as string | undefined) ?? p }),
                                ];
                            }
                        }
                        return [];
                    },
                },
            };
