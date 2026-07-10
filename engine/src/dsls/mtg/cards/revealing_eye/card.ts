import { findEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const revealing_eye = {
            id: 'revealing_eye', name: 'Revealing Eye', types: ['creature'],
            text: 'Menace. When this creature transforms into Revealing Eye, target opponent reveals their hand. You may choose a nonland card from it. If you do, that player discards that card, then draws a card.',
            subtypes: ['Eye', 'Horror'], power: 3, toughness: 4, menace: true,
            triggers: {
                glimpse: {
                    on: 'TRANSFORMED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if ((action.payload?.into as string | undefined) !== 'revealing_eye') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        const opp = state.players.find(p => p !== controller);
                        if (!controller || !opp) return [];
                        return [
                            revealEntity({ field: 'hand', fieldPlayerId: opp, index: 0, amount: (state.fields.hand[opp] || []).length, toPlayers: 'all' }),
                            ...postChoice(state, choiceTemplateId('concealing_curtains', 'extract'), controller, { victim: opp }, index),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
