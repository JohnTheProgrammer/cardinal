/** Bespoke hooks for bonecrusher_giant — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { becameTargeted, chosenMethod, enterBattlefield, expireSourceNotOnBattlefield, targetCreatureOrPlayer } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId, self) => {
                // Only the Stomp face targets.
                if (self?.method !== 'adventure') return true;
                return targetCreatureOrPlayer(state, targets, casterId);
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
                if (chosenMethod(instance) !== 'adventure') return [];
                // Stomp: open the damage-prevention-off window this turn, then
                // deal its 2 (no target ⇒ window only, but Stomp always targets).
                return [
                    modifyCounter({ counterId: 'damage_prevention_off_turn', operation: 'set', value: state.turnState.turnNumber }),
                    ...(targets[0] ? [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0], amount: 2, sourceId: instance.id } }] as GameAction[] : []),
                ];
            };

export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, _targets) =>
                chosenMethod(instance) === 'adventure'
                    ? [
                        moveEntity({ entityId: instance.id, toField: 'exile', toPlayerId: (instance.owner as string | undefined) ?? controllerId }),
                        modifyEntityCounter({ entityId: instance.id, counterKey: 'adventurePlayableBy', operation: 'set', value: controllerId }),
                    ]
                    : enterBattlefield(state, instance, controllerId);

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };
