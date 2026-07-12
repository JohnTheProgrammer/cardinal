/** Bespoke hooks for concealing_curtains — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { transformTo } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                open: {
                    name: 'Concealing Curtains: transform', manaCost: '2B', sorceryOnly: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        transformTo(state, instance.counters!.source as string, 'revealing_eye'),
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                extract: {
                    name: 'Revealing Eye: pick a nonland card to discard? (or decline)',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card: <their hand card id> } or { card: null }.';
                        const victim = choice.counters!.victim as string;
                        const card = (state.fields.hand[victim] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in their hand.`;
                        return getCardBehavior(getMtgDsl(), card).types.includes('land')
                            ? `'${card.name}' is a land.` : true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        const victim = choice.counters!.victim as string;
                        // Revealing Eye reveals the victim's WHOLE hand to 'all'
                        // (both players) — retract it here or every un-discarded
                        // card stays public knowledge forever (a standing leak; the
                        // discarded card's move to the graveyard already makes its
                        // own reveal moot, but concealing the full set is harmless).
                        const seen = (state.fields.hand[victim] || []).map(c => c.id);
                        const actions: GameAction[] = seen.length ? [concealEntity({ entityIds: seen })] : [];
                        if (!t) return actions;
                        // The chooser (Revealing Eye's controller) is the causer →
                        // the victim's discard is opponent-forced (Tamiyo prevents).
                        actions.push(
                            { type: 'DISCARD_CARD', payload: { playerId: victim, cardId: t, causedBy: chooserId } },
                            { type: 'DRAW_CARD', payload: { playerId: victim } },
                        );
                        return actions;
                    },
                },
            };
