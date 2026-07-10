import { getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

/** Keen-Eyed Curator — the first "exiled-with tracking" READ: its {1}
         *  ability exiles a graveyard card stamped `jailedBy: self` (the jail
         *  link primitive, but never released — no leave trigger), and a
         *  delirium-shaped aura static counts card types among cards jailed by
         *  it for the +4/+4-trample threshold. */
export const keen_eyed_curator = {
            id: 'keen_eyed_curator', name: 'Keen-Eyed Curator', types: ['creature'], manaCost: 'GG',
            text: 'As long as there are four or more card types among cards exiled with this creature, it gets +4/+4 and has trample.\n{1}: Exile target card from a graveyard.',
            subtypes: ['Raccoon', 'Scout'], power: 3, toughness: 3,
            staticAbilities: ['enrich'],
            modifiers: {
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
            },
            abilities: {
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
            },
        } satisfies MtgCardDef;
