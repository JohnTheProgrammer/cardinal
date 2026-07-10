import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

/** Candelabra of Tawnos — the first X-cost ACTIVATED ability with an
         *  X-bound target count (xTargets). ACTIVATE_ABILITY resolves the {X}
         *  pip against payload.x (resolveManaCost, same as X spells) and the
         *  guard binds targets.length === x. Per-target legality (a land on the
         *  battlefield) stays count-agnostic so resolution re-validation stays
         *  correct. All-or-nothing target re-validation is the engine-wide
         *  multi-target convention — if a chosen land leaves in response, the
         *  whole ability fizzles (CR would untap the survivors). */
export const candelabra_of_tawnos = {
            id: 'candelabra_of_tawnos', name: 'Candelabra of Tawnos', types: ['artifact'], manaCost: '1',
            text: '{X}, {T}: Untap X target lands.',
            abilities: {
                untap: {
                    name: 'Candelabra of Tawnos: Untap X target lands',
                    manaCost: 'X', tapCost: true, xTargets: true,
                    validateTargets: (state, targets) => {
                        if (targets.length === 0) return 'Requires at least one target land.';
                        if (new Set(targets).size !== targets.length) return 'Targets must be distinct.';
                        for (const t of targets) {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            if (!loc || loc.fieldName !== 'battlefield'
                                || !currentTypes(state, loc.entity as MtgCardInstance).includes('land')) {
                                return `'${t}' is not a land on the battlefield.`;
                            }
                        }
                        return true;
                    },
                    resolveEffect: (_state, _instance, _controller, targets) =>
                        targets.map(t => modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: false })),
                },
            },
        } satisfies MtgCardDef;
