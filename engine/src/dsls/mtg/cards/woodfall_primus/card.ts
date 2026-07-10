import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { currentTypes, destroyPermanent, enterBattlefield, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

/**
         * Woodfall Primus — {5}{G}{G}{G} 6/6 Trample. ETB destroys target
         * noncreature permanent (the targeted-trigger pattern: mint a
         * targetsPending ability + a target choice + stampTriggerTargets).
         * PERSIST via handleDeath: if it died with no −1/−1 counter (net plus1 ≥
         * 0), return it under its owner's control with a −1/−1 counter (negative
         * plus1). The persist-return is a NEW object entering, so its ETB
         * destroy CORRECTLY fires again (a known Woodfall interaction); the
         * −1/−1 it carries back makes the second death not persist.
         */
export const woodfall_primus = {
            id: 'woodfall_primus', name: 'Woodfall Primus', types: ['creature'], manaCost: '5GGG',
            text: 'Trample\nWhen this creature enters, destroy target noncreature permanent.\nPersist (When this creature dies, if it had no -1/-1 counters on it, return it to the battlefield under its owner\'s control with a -1/-1 counter on it.)',
            colors: ['G'], subtypes: ['Treefolk', 'Shaman'], power: 6, toughness: 6, trample: true,
            triggers: {
                smash: {
                    on: 'PERMANENT_ENTERED',
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasTarget = state.players.some(p => (state.fields.battlefield[p] || [])
                            .some(c => !currentTypes(state, c).includes('creature')));
                        if (!hasTarget) return []; // no legal target → no destroy
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('woodfall_primus', 'smash'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('woodfall_primus', 'smash_target'), controller, {}, self.id),
                        ];
                    },
                },
            },
            abilities: {
                smash: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        return t ? destroyPermanent(state, t) : [];
                    },
                },
            },
            choices: {
                smash_target: {
                    name: 'Woodfall Primus: destroy target noncreature permanent',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <noncreature permanent id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && !currentTypes(state, loc.entity as MtgCardInstance).includes('creature')
                            ? true : `'${t}' is not a noncreature permanent on the battlefield.`;
                    },
                    enumerateAnswers: (state) => state.players.flatMap(p => (state.fields.battlefield[p] || [])
                        .filter(c => !currentTypes(state, c).includes('creature'))
                        .map(c => ({ target: c.id }))),
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('woodfall_primus', 'smash'), [(answer as { target: string }).target]),
                },
            },
            handleDeath: (state, instance) => {
                if (((instance.counters?.plus1 as number | undefined) ?? 0) < 0) return []; // had a −1/−1 → no persist
                const owner = (instance.owner as string | undefined)
                    ?? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId;
                if (!owner) return [];
                return [
                    ...enterBattlefield(state, instance, owner),
                    modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: -1 }),
                ];
            },
        } satisfies MtgCardDef;
