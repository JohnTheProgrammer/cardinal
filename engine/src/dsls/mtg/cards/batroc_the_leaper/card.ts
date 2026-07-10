import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { calculatePower, enterBattlefield, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

/** Batroc the Leaper — multikicker counters at entry (the Ballista
         *  resolveSpell seam beats the 0-power window) + power-scaled damage
         *  to up to X targets (variable-count choice). */
export const batroc_the_leaper = {
            id: 'batroc_the_leaper', name: 'Batroc the Leaper', types: ['creature'], manaCost: '1R',
            text: 'Multikicker {2}\nBatroc enters with a +1/+1 counter on him for each time he was kicked.\nWhen Batroc enters, he deals damage equal to his power to each of up to X targets, where X is the number of times he was kicked.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Villain'], power: 2, toughness: 2,
            multikicker: '2',
            resolveSpell: (state, instance, controllerId, _targets) => {
                // resolveSpell REPLACES the terminal move (Ballista): do the
                // full entry, then the kick counters in the same batch.
                const x = (instance.counters?.x as number | undefined) ?? 0;
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(x > 0 ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: x })] : []),
                ];
            },
            triggers: {
                savate: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const x = ((self as MtgCardInstance).counters?.x as number | undefined) ?? 0;
                        if (x === 0) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('batroc_the_leaper', 'leap'), controller, { batroc: self.id, x }, index);
                    },
                },
            },
            choices: {
                leap: {
                    name: 'Batroc: damage equal to his power to each of up to X targets',
                    validateAnswer: (state, choice, answer) => {
                        const a = (answer as { targets?: unknown })?.targets;
                        if (a === null || a === undefined) return true; // up to X
                        if (!Array.isArray(a) || a.length > (choice.counters!.x as number) || new Set(a).size !== a.length) {
                            return `Answer must be { targets: [up to ${choice.counters!.x} ids] } or { targets: null }.`;
                        }
                        for (const t of a as unknown[]) {
                            if (typeof t !== 'string') return 'Targets must be ids.';
                            if (state.players.includes(t)) continue;
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            const b = loc && loc.fieldName === 'battlefield' ? getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance) : null;
                            if (!b || (!b.types.includes('creature') && !b.types.includes('planeswalker'))) return `'${t}' is not a legal target.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, choice, answer) => {
                        const targets = ((answer as { targets?: string[] | null }).targets ?? []);
                        const src = choice.counters!.batroc as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const power = calculatePower(state, loc.entity as MtgCardInstance);
                        return targets.map(t => ({ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: power, sourceId: src } } as GameAction));
                    },
                },
            },
        } satisfies MtgCardDef;
