import { modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';
import { becameTargeted, chosenMethod, enterBattlefield, expireSourceNotOnBattlefield, targetCreatureOrPlayer } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const bonecrusher_giant = {
            id: 'bonecrusher_giant', name: 'Bonecrusher Giant', types: ['creature'], manaCost: '2R',
            text: "Whenever this creature becomes the target of a spell, this creature deals 2 damage to that spell's controller. // Stomp {1}{R}: Damage can't be prevented this turn. Stomp deals 2 damage to any target.",
            subtypes: ['Giant'], power: 4, toughness: 3, adventure: true,
            alternateCosts: {
                adventure: { name: 'Stomp {1}{R} — 2 damage to any target', cost: { mana: '1R' } },
            },
            validateTargets: (state, targets, casterId, self) => {
                // Only the Stomp face targets.
                if (self?.method !== 'adventure') return true;
                return targetCreatureOrPlayer(state, targets, casterId);
            },
            resolveEffect: (state, instance, _c, targets) => {
                if (chosenMethod(instance) !== 'adventure') return [];
                // Stomp: open the damage-prevention-off window this turn, then
                // deal its 2 (no target ⇒ window only, but Stomp always targets).
                return [
                    modifyCounter({ counterId: 'damage_prevention_off_turn', operation: 'set', value: state.turnState.turnNumber }),
                    ...(targets[0] ? [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0], amount: 2, sourceId: instance.id } }] as GameAction[] : []),
                ];
            },
            resolveSpell: (state, instance, controllerId, _targets) =>
                chosenMethod(instance) === 'adventure'
                    ? [
                        moveEntity({ entityId: instance.id, toField: 'exile', toPlayerId: (instance.owner as string | undefined) ?? controllerId }),
                        modifyEntityCounter({ entityId: instance.id, counterKey: 'adventurePlayableBy', operation: 'set', value: controllerId }),
                    ]
                    : enterBattlefield(state, instance, controllerId),
            triggers: {
                stomped_pride: {
                    on: ['SPELL_CAST', 'ACTIVATE_ABILITY'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        // "Target of a SPELL" (not an ability) → 2 damage to its controller.
                        if (becameTargeted(state, self, action, { spellsOnly: true }).length === 0) return [];
                        const caster = action.playerId; // spellsOnly ⇒ SPELL_CAST, caster is action.playerId
                        return caster ? [{ type: 'DAMAGE_TARGET', payload: { targetId: caster, amount: 2, sourceId: self.id } }] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
