/** Bespoke hooks for fire_covenant — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { isCreatureNow, postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                if (x === 0) return [];
                const anyCreature = state.players.some(p => (state.fields.battlefield[p] || []).some(c => isCreatureNow(state, c)));
                if (!anyCreature) return [];
                return postChoice(state, choiceTemplateId('fire_covenant', 'divide'), controllerId, { x, spell: instance.id }, instance.id);
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                divide: {
                    name: 'Fire Covenant: divide X damage among target creatures',
                    validateAnswer: (state, choice, answer) => {
                        const div = (answer as { division?: unknown })?.division;
                        if (typeof div !== 'object' || div === null || Array.isArray(div)) {
                            return 'Answer must be { division: { creatureId: amount } } summing to X.';
                        }
                        let sum = 0;
                        for (const [t, amt] of Object.entries(div as Record<string, unknown>)) {
                            if (typeof amt !== 'number' || amt < 1) return 'Each portion must be a positive number.';
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                                return `'${t}' is not a creature.`;
                            }
                            sum += amt;
                        }
                        return sum === (choice.counters!.x as number) ? true : `The portions must sum to ${choice.counters!.x}.`;
                    },
                    // `{division: {creatureId: amount}}` summing to X is a nested-map
                    // shape the generic candidate soup never brews, so without this hook
                    // the enumeration surfaces ZERO legal SUBMIT_CHOICE answers and a
                    // seat-only client hard-stalls. Enumerate a representative set: put
                    // all X on each single legal creature; the client composes multi-way
                    // splits and validateAnswer stays the authority (dividing X among any
                    // number of creatures is combinatorial).
                    enumerateAnswers: (state, choice, _chooserId) => {
                        const x = choice.counters!.x as number;
                        const out: unknown[] = [];
                        for (const p of state.players) {
                            for (const c of state.fields.battlefield[p] || []) {
                                if (isCreatureNow(state, c)) out.push({ division: { [c.id]: x } });
                            }
                        }
                        return out;
                    },
                    resolveChoice: (state, choice, answer) =>
                        Object.entries((answer as { division: Record<string, number> }).division).flatMap(([t, amount]) => {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            if (!loc || loc.fieldName !== 'battlefield') return [];
                            return [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount, sourceId: choice.counters!.spell } } as GameAction];
                        }),
                },
            };
