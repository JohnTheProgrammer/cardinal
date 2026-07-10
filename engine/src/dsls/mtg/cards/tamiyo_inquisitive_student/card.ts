import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { exileAndReturnTransformed, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const tamiyo_inquisitive_student = {
            id: 'tamiyo_inquisitive_student', name: 'Tamiyo, Inquisitive Student', types: ['creature'], manaCost: 'U',
            text: 'Flying. Whenever Tamiyo attacks, investigate. When you draw your third card in a turn, exile Tamiyo, then return her transformed. // Tamiyo, Seasoned Scholar.',
            supertypes: ['Legendary'], subtypes: ['Moonfolk', 'Wizard'], power: 0, toughness: 3, flying: true,
            triggers: {
                investigate: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'clue_token', controller, 1, { uniq: index });
                    },
                },
                awakening: {
                    on: 'CARD_DRAWN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        if ((action.payload?.ordinal as number | undefined) !== 3) return [];
                        return exileAndReturnTransformed(state, self.id, 'tamiyo_seasoned_scholar', controller);
                    },
                },
            },
        } satisfies MtgCardDef;
