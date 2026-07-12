/** Bespoke hooks for archon_of_cruelty — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { canForceSacrifice, expireSourceNotOnBattlefield, gainLife, isCreatureNow, mintAbilityOnStack, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                cruelty: {
                    on: ['PERMANENT_ENTERED', 'DECLARE_ATTACKERS'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED' && (action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.type === 'DECLARE_ATTACKERS'
                            && !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('archon_of_cruelty', 'toll'), self.id, controller, [], index);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                toll: {
                    activated: false,
                    resolveEffect: (state, _instance, controllerId, _targets) => {
                        const opp = state.players.find(p => p !== controllerId);
                        if (!opp) return [];
                        const out: GameAction[] = [];
                        const canEdict = (state.fields.battlefield[opp] || []).some(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return b.types.includes('creature') || b.types.includes('planeswalker');
                        });
                        // Opponent-forced sacrifice + discard: a Tamiyo-shielded
                        // opponent neither sacrifices nor discards (life loss/draw
                        // still happen).
                        if (canEdict && canForceSacrifice(state, opp, controllerId)) out.push(...postChoice(state, choiceTemplateId('archon_of_cruelty', 'sac'), opp, {}, `${_instance.id}_sac`));
                        if ((state.fields.hand[opp] || []).length > 0) {
                            out.push(...postChoice(state, choiceTemplateId('archon_of_cruelty', 'toss'), opp, { causer: controllerId }, `${_instance.id}_toss`));
                        }
                        out.push(modifyCounter({ counterId: 'health', playerId: opp, operation: 'add', value: -3 }));
                        out.push({ type: 'DRAW_CARD', payload: { playerId: controllerId, count: 1 } });
                        out.push(...gainLife(state, controllerId, 3));
                        return out;
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                sac: {
                    name: 'Archon of Cruelty: sacrifice a creature or planeswalker of your choice',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { sacrifice?: unknown })?.sacrifice;
                        if (typeof t !== 'string') return 'Answer must be { sacrifice: <creature or planeswalker id> }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        if (!perm) return `'${t}' is not a permanent you control.`;
                        const b = getCardBehavior(getMtgDsl(), perm);
                        return (b.types.includes('creature') || b.types.includes('planeswalker'))
                            ? true : `'${perm.name}' is not a creature or planeswalker.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { sacrifice: string }).sacrifice;
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        if (!perm) return [];
                        return isCreatureNow(state, perm)
                            ? [{ type: 'CREATURE_DIED', payload: { entityId: t, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } }]
                            : [moveEntity({ entityId: t, toField: 'graveyard', toPlayerId: (perm.owner as string | undefined) ?? chooserId })];
                    },
                },
                toss: {
                    name: 'Archon of Cruelty: discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (typeof t !== 'string') return 'Answer must be { card: <hand card id> }.';
                        return (state.fields.hand[chooserId] || []).some(c => c.id === t) ? true : `'${t}' is not in your hand.`;
                    },
                    resolveChoice: (_state, choice, answer, chooserId) => [
                        { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: (answer as { card: string }).card, causedBy: choice.counters?.causer as string | undefined } },
                    ],
                },
            };
