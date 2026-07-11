import { findEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

/** Master of Death — surveil 2 (shared surveil_bin) + a
         *  graveyard-RESIDENT upkeep trigger (inherited, the Vengevine seam)
         *  offering pay-1-life → return to hand. */
export const master_of_death = {
            id: 'master_of_death', name: 'Master of Death', types: ['creature'], manaCost: '1UB',
            text: 'When this creature enters, surveil 2.\nAt the beginning of your upkeep, if this card is in your graveyard, you may pay 1 life. If you do, return it to your hand.',
            subtypes: ['Zombie', 'Wizard'], colors: ['U', 'B'], power: 3, toughness: 1,
            triggers: {
                study: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const n = Math.min(2, (state.fields.deck[controller] || []).length);
                        if (n === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: n, toPlayers: [controller] }),
                            ...postChoice(state, 'surveil_bin', controller, { n }, index),
                        ];
                    },
                },
                haunt: {
                    on: 'UPKEEP_BEGAN',
                    inherited: true,
                    handle: (state, self, action, index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'graveyard') return [];
                        const owner = ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId!;
                        if (action.payload?.playerId !== owner) return [];
                        if ((state.counters.health[owner] ?? 0) < 1) return [];
                        return postChoice(state, choiceTemplateId('master_of_death', 'rise'), owner, { card: self.id }, index);
                    },
                },
            },
            choices: {
                rise: {
                    name: 'Master of Death: pay 1 life to return it to your hand?',
                    // 'rise' is not a soup-brewable key — without this the choice was
                    // UNANSWERABLE at the seat (latent hard stall; found by the
                    // batch-5 pool sweep, task #6).
                    enumerateAnswers: booleanAnswers('rise'),
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { rise?: unknown })?.rise === 'boolean' ? true : 'Answer must be { rise: boolean }.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if (!(answer as { rise: boolean }).rise) return [];
                        const id = choice.counters!.card as string;
                        if (!(state.fields.graveyard[chooserId] || []).some(c => c.id === id)) return [];
                        return [
                            modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -1 }),
                            moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
