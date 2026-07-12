import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, gainLife, mintAbilityOnStack, postChoice, postLibrarySearch, searchAnswerHooks, searchResolutionActions, targetCreatureOrPlayer } from '../../utils.js';

/** Vibrance / Wistfulness — hybrid Incarnations whose ETB modes gate on
         *  WHICH pips were spent. tracksColorsSpent stamps counters.pipsSpent
         *  (the sorted colored multiset actually paid); each mode's trigger
         *  reads it. Two independent PERMANENT_ENTERED triggers per card, each
         *  self-gated — both can fire if e.g. RRGG were somehow spent. */
export const vibrance = {
            id: 'vibrance', name: 'Vibrance', types: ['creature'], manaCost: '3(RG)(RG)',
            text: 'Evoke {R/G}{R/G}\nWhen this creature enters, if {R}{R} was spent to cast it, this creature deals 3 damage to any target.\nWhen this creature enters, if {G}{G} was spent to cast it, search your library for a land card, reveal it, put it into your hand, then shuffle. You gain 2 life.',
            subtypes: ['Elemental', 'Incarnation'], power: 4, toughness: 4,
            tracksColorsSpent: true,
            // Evoke pays the hybrid pips WITHOUT the {3} generic; the pips spent
            // still populate pipsSpent, so the {R}{R}/{G}{G} ETB modes fire.
            alternateCosts: {
                evoke: { name: 'Evoke {R/G}{R/G}', cost: { mana: '(RG)(RG)' } },
            },
            triggers: {
                blaze: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const pips = (self.counters?.pipsSpent as string | undefined) ?? '';
                        if ([...pips].filter(c => c === 'R').length < 2) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('vibrance', 'blaze'), controller, { source: self.id }, index);
                    },
                },
                bloom: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const pips = (self.counters?.pipsSpent as string | undefined) ?? '';
                        if ([...pips].filter(c => c === 'G').length < 2) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('vibrance', 'bloom_do'), self.id, controller, [], index);
                    },
                },
                evoke_sac: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self) !== 'evoke') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('vibrance', 'sacrifice'), self.id, controller, [], index);
                    },
                },
            },
            choices: {
                blaze: {
                    name: 'Vibrance: deal 3 damage to any target',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature, planeswalker or player id> }.';
                        if (state.players.includes(t)) return true;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (loc && loc.fieldName === 'battlefield') {
                            const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                            if (b.types.includes('creature') || b.types.includes('planeswalker')) return true;
                        }
                        return `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) =>
                        mintAbilityOnStack(state, abilityTemplateId('vibrance', 'blaze_hit'),
                            choice.counters!.source as string, chooserId,
                            [(answer as { target: string }).target], choice.id),
                },
                fetch: {
                    name: 'Vibrance: search your library for a land card',
                    ...searchAnswerHooks(() => ({ restricted: true, matches: (b) => b.types.includes('land') })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand', revealToAll: true }),
                },
            },
            abilities: {
                blaze_hit: {
                    name: 'Vibrance: 3 damage to the chosen target',
                    activated: false,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (_s, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 3, sourceId: instance.counters?.source } },
                    ],
                },
                bloom_do: {
                    name: 'Vibrance: search your library for a land card, gain 2 life',
                    activated: false,
                    resolveEffect: (state, instance, controllerId, _t) => [
                        ...postLibrarySearch(state, choiceTemplateId('vibrance', 'fetch'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                        ...gainLife(state, controllerId, 2),
                    ],
                },
                sacrifice: {
                    activated: false,
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: source, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            },
        } satisfies MtgCardDef;
