/** Bespoke hooks for duress — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, getCardBehavior, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { duressFilterOk } from '../shared/builders.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const hand = state.fields.hand[targets[0]!] || [];
                return [
                    ...hand.map(c => revealEntity({ entityIds: [c.id], toPlayers: [controllerId] })),
                    ...postChoice(state, choiceTemplateId('duress', 'pick'), controllerId, { victim: targets[0]!, filter: 'noncreature_nonland' }, instance.id),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pick: {
                    name: 'Choose a card for them to discard (or decline if none qualifies)',
                    validateAnswer: (state, choice, answer, _chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) {
                            // Fail-to-find only when nothing qualifies (totality).
                            const victim = choice.counters!.victim as string;
                            const any = (state.fields.hand[victim] || []).some(c =>
                                duressFilterOk(choice.counters!.filter as string, getCardBehavior(getMtgDsl(), c)));
                            return any ? 'A qualifying card exists — you must choose one.' : true;
                        }
                        if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
                        const victim = choice.counters!.victim as string;
                        const card = (state.fields.hand[victim] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in their hand.`;
                        return duressFilterOk(choice.counters!.filter as string, getCardBehavior(getMtgDsl(), card))
                            ? true : `'${card.name}' does not qualify.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        const victim = choice.counters!.victim as string;
                        // Retract the whole-hand reveal this choice's post granted —
                        // shared by every duress-family caller (Duress, Thoughtseize,
                        // Inquisition of Kozilek, Grief, Collective Brutality's expose
                        // mode). The un-taken cards stay in the victim's (private) hand,
                        // so leaving their reveal unconcealed is a standing leak — the
                        // chooser would see that hand forever after. Concealing the
                        // whole revealed set (not just the leftovers) is harmless for
                        // the discarded card too (its move to the graveyard already
                        // makes the reveal moot).
                        const seen = (state.fields.hand[victim] || []).map(c => c.id);
                        const actions: GameAction[] = seen.length ? [concealEntity({ entityIds: seen })] : [];
                        if (!t) return actions;
                        // The chooser (Duress/coercion caster) is the causer → the
                        // victim's discard is opponent-forced (Tamiyo prevents it).
                        actions.push({ type: 'DISCARD_CARD', payload: { playerId: victim, cardId: t, causedBy: chooserId } });
                        return actions;
                    },
                },
            };
