import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { gainControl } from '../../utils.js';

/** Dack's emblem — emblem in the command zone (the Jaya precedent). */
export const dack_emblem = {
            id: 'dack_emblem', name: 'Emblem — Dack Fayden', types: ['emblem'],
            text: 'Whenever you cast a spell that targets one or more permanents, gain control of those permanents.',
            triggers: {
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
            },
        } satisfies MtgCardDef;
