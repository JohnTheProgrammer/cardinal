import { MtgCardDef } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/** Etali, Primal Sickness — back face (reached only via transformTo, not
         *  cast). 11/11 trample + indestructible; combat damage to a player is
         *  answered by a poison-counter gift equal to the damage (a plain
         *  DAMAGE_DEALT trigger — NOT infect, which would also warp its damage to
         *  creatures). Color indicator {G}{R}; no mana cost. */
export const etali_primal_sickness = {
            id: 'etali_primal_sickness', name: 'Etali, Primal Sickness', types: ['creature'], manaCost: '',
            text: 'Trample, indestructible\nWhenever Etali deals combat damage to a player, they get that many poison counters.',
            supertypes: ['Legendary'], subtypes: ['Phyrexian', 'Elder', 'Dinosaur'], colors: ['G', 'R'],
            power: 11, toughness: 11, trample: true, indestructible: true,
            triggers: {
                envenom: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const p = action.payload as { targetId: string; amount: number; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        return [modifyCounter({ counterId: 'poison', playerId: p.targetId, operation: 'add', value: p.amount })];
                    },
                },
            },
        } satisfies MtgCardDef;
