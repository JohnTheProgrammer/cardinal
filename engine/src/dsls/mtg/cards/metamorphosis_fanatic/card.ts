import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';

/**
         * Metamorphosis Fanatic — {4}{B}{B} 4/4 Lifelink. ETB returns up to one
         * creature card from YOUR graveyard with a lifelink counter (a keyword
         * counter — hasKeyword now reads `<keyword>Counter` instance counters).
         * Miracle {1}{B}: an alternateCosts.miracle entry gated on the
         * miracleWindow stamp DRAW_CARD sets when this is your first draw.
         */
export const metamorphosis_fanatic = {
            id: 'metamorphosis_fanatic', name: 'Metamorphosis Fanatic', types: ['creature'], manaCost: '4BB',
            text: 'Lifelink\nWhen this creature enters, return up to one target creature card from your graveyard to the battlefield with a lifelink counter on it.\nMiracle {1}{B} (You may cast this card for its miracle cost when you draw it if it\'s the first card you drew this turn.)',
            colors: ['B'], subtypes: ['Human', 'Cleric'], power: 4, toughness: 4, lifelink: true,
            miracle: true,
            alternateCosts: {
                miracle: {
                    name: 'Miracle {1}{B}',
                    available: (state, card) => (card.counters?.castWindow as number | undefined) === state.turnState.turnNumber
                        ? true : 'Miracle is only available when its trigger resolves.',
                    cost: { mana: '1B' },
                },
            },
            triggers: {
                raise: {
                    on: 'PERMANENT_ENTERED',
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasCorpse = (state.fields.graveyard[controller] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'));
                        if (!hasCorpse) return []; // "up to one" — nothing to return, no choice
                        return postChoice(state, choiceTemplateId('metamorphosis_fanatic', 'raise'), controller, {}, self.id);
                    },
                },
            },
            choices: {
                raise: {
                    name: 'Metamorphosis Fanatic: return a creature card from your graveyard with a lifelink counter? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { decline?: boolean; card?: unknown };
                        if (a.decline === true) return true;
                        if (typeof a.card !== 'string') return 'Answer { card: <your graveyard creature id> } or { decline: true }.';
                        const c = (state.fields.graveyard[chooserId] || []).find(x => x.id === a.card);
                        return c && getCardBehavior(getMtgDsl(), c).types.includes('creature') ? true : `'${a.card}' is not a creature card in your graveyard.`;
                    },
                    enumerateAnswers: (state, choice) => {
                        const ch = choice.counters?.chooser as string;
                        return [{ decline: true },
                            ...(state.fields.graveyard[ch] || []).filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')).map(c => ({ card: c.id }))];
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const a = answer as { decline?: boolean; card?: string };
                        if (a.decline === true || !a.card) return [];
                        const card = (state.fields.graveyard[chooserId] || []).find(x => x.id === a.card);
                        if (!card) return [];
                        return [
                            ...enterBattlefield(state, card, chooserId),
                            modifyEntityCounter({ entityId: card.id, counterKey: 'lifelinkCounter', operation: 'set', value: true }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
