import { MtgCardDef, MtgCardInstance } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const jace_emblem = {
            id: 'jace_emblem', name: 'Emblem — Jace', types: ['emblem'],
            text: 'Whenever you cast a spell, target opponent mills five cards.',
            triggers: {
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
            },
        } satisfies MtgCardDef;
