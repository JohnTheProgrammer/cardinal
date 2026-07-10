import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { becameTargeted, emberheartProwess, expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Emberheart Challenger — 2/2 Haste, Prowess (the kit's second
         * client), and "Valiant — whenever this creature becomes the target of
         * a spell or ability you control for the first time each turn, exile
         * the top card of your library. Until end of turn, you may play that
         * card."
         *
         * The IMPULSE: the exiled card (face-up — exile is a public zone, no
         * reveal machinery needed) carries `impulsePlayableBy` + `impulseTurn`
         * counters; CAST_SPELL and PLAY_LAND accept it as a second lookup site
         * while the permission holds. Self-expiring — the permission is a
         * turn-number comparison, so an unplayed card simply stays in exile
         * (the actual rule) with no cleanup sweep.
         */
export const emberheart_challenger = {
            id: 'emberheart_challenger', name: 'Emberheart Challenger', types: ['creature'], manaCost: '1R',
            text: 'Haste. Prowess. Valiant — Whenever this creature becomes the target of a spell or ability you control for the first time each turn, exile the top card of your library. You may play that card until end of turn.',
            subtypes: ['Mouse', 'Warrior'], power: 2, toughness: 2, haste: true,
            triggers: {
                prowess: emberheartProwess.trigger,
                valiant: {
                    on: ['SPELL_CAST', 'ACTIVATE_ABILITY'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // Valiant: targeted by a spell/ability YOU control, first time each turn.
                        if (becameTargeted(state, self, action, { by: 'you' }).length === 0) return [];
                        if (((self.counters?.['activations_valiant'] as number | undefined) ?? 0) >= 1) return [];
                        const actions: GameAction[] = [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'activations_valiant', operation: 'add', value: 1 }),
                        ];
                        const top = (state.fields.deck[controller] || [])[0];
                        if (top) {
                            actions.push(
                                modifyEntityCounter({ entityId: top.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                                modifyEntityCounter({ entityId: top.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                                moveEntity({ entityId: top.id, toField: 'exile', toPlayerId: controller }),
                            );
                        }
                        return actions;
                    },
                },
            },
            abilities: { prowess: emberheartProwess.ability },
            modifiers: { prowess_buff: emberheartProwess.modifier },
        } satisfies MtgCardDef;
