import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { addFloatingMana, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const avatar_roku = {
            id: 'avatar_roku', name: 'Avatar Roku', types: ['creature'],
            text: "Firebending 4 (Whenever this creature attacks, add {R}{R}{R}{R}. Until end of combat, you don't lose this mana as steps and phases end.) {8}: Create a 4/4 red Dragon with flying and firebending 4.",
            supertypes: ['Legendary'], subtypes: ['Avatar'], power: 4, toughness: 4,
            triggers: {
                firebend: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        // Firebending mana rides BOTH pools: the floating pool
                        // it is spent from, and the combat floor that step
                        // boundaries retain until end of combat (emptyManaPools).
                        return [
                            addFloatingMana(controller, 'RRRR'),
                            addFloatingMana(controller, 'RRRR', 'floating_mana_combat'),
                        ];
                    },
                },
            },
            abilities: {
                summon_dragon: {
                    name: 'Avatar Roku: create a Dragon', manaCost: '8',
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        mintCreatureTokens(state, 'dragon_token', controllerId, 1),
                },
            },
        } satisfies MtgCardDef;
