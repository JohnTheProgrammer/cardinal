import { concealEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { transformTo } from '../../utils.js';

export const concealing_curtains = {
            id: 'concealing_curtains', name: 'Concealing Curtains', types: ['creature'], manaCost: 'B',
            text: 'Defender. {2}{B}: Transform this creature. Activate only as a sorcery. // Revealing Eye.',
            subtypes: ['Wall'], power: 0, toughness: 4, defender: true,
            abilities: {
                open: {
                    name: 'Concealing Curtains: transform', manaCost: '2B', sorceryOnly: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        transformTo(state, instance.counters!.source as string, 'revealing_eye'),
                },
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
