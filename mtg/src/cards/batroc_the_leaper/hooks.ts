/** Bespoke hooks for batroc_the_leaper — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { calculatePower, enterBattlefield, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, _targets) => {
                // resolveSpell REPLACES the terminal move (Ballista): do the
                // full entry, then the kick counters in the same batch.
                const x = (instance.counters?.x as number | undefined) ?? 0;
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(x > 0 ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: x })] : []),
                ];
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
