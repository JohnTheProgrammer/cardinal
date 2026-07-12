/** Bespoke hooks for chain_lightning — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { mintSpellCopiesOnStack, planAndPay, postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
                const t = targets[0]!;
                const chooser = state.players.includes(t)
                    ? t
                    : findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)?.playerId;
                return [
                    { type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 3, sourceId: instance.id } },
                    ...(chooser ? postChoice(state, choiceTemplateId('chain_lightning', 'chain'), chooser, { source: instance.id }, instance.id) : []),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                chain: {
                    name: 'Chain Lightning: pay {R}{R} to copy it at a new target? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { copy?: { target?: unknown } | null };
                        if (a.copy === null || a.copy === undefined) return true;
                        const t = a.copy.target;
                        if (typeof t !== 'string') return 'Answer must be { copy: { target } } or { copy: null }.';
                        if (!state.players.includes(t)) {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not a legal target.`;
                        }
                        return planAndPay(state, chooserId, 'RR') !== null
                            ? true : 'Cannot pay {R}{R} (floating + untapped sources).';
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = answer as { copy?: { target: string } | null };
                        if (!a.copy) return [];
                        const original = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, choice.counters!.source as string)?.entity as MtgCardInstance | undefined;
                        if (!original) return [];
                        const { actions } = mintSpellCopiesOnStack(state, original, chooserId, 1, choice.id, {
                            counterOverrides: { controller: chooserId, targets: a.copy.target },
                        });
                        return [...planAndPay(state, chooserId, 'RR')!, ...actions];
                    },
                },
            };
