import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const formidable_speaker = {
            id: 'formidable_speaker', name: 'Formidable Speaker', types: ['creature'], manaCost: '2G',
            text: 'When this creature enters, you may discard a card. If you do, search your library for a creature card, reveal it, put it into your hand, then shuffle.\n{1}, {T}: Untap another target permanent.',
            subtypes: ['Elf', 'Druid'], power: 2, toughness: 4,
            triggers: {
                orate: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || (state.fields.hand[controller] || []).length === 0) return [];
                        // Carry the source speaker's instance id so the downstream
                        // search choice keys its uniq on THIS speaker (not a
                        // fixed-per-player string that two Speakers would share).
                        return postChoice(state, choiceTemplateId('formidable_speaker', 'offer'), controller, { source: self.id }, index);
                    },
                },
            },
            choices: {
                offer: {
                    name: 'Formidable Speaker: you may discard a card to tutor a creature',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true; // decline the "may"
                        if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
                        return (state.fields.hand[chooserId] || []).some(c => c.id === t) ? true : `'${t}' is not in your hand.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        if (!t) return [];
                        const source = (choice.counters?.source as string | undefined) ?? `${chooserId}_speaker`;
                        return [
                            { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: t } },
                            ...postLibrarySearch(state, choiceTemplateId('formidable_speaker', 'search'), chooserId, { source }, source),
                        ];
                    },
                },
                search: {
                    name: 'Formidable Speaker: search your library for a creature card',
                    ...searchAnswerHooks(() => ({ restricted: true, matches: (b) => b.types.includes('creature') })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand', revealToAll: true }),
                },
            },
            abilities: {
                rouse: {
                    name: 'Formidable Speaker: untap another target permanent',
                    manaCost: '1', tapCost: true,
                    validateTargets: (state, targets, _casterId, self) => {
                        if (targets.length !== 1) return 'Requires exactly one target permanent.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${targets[0]}' is not on the battlefield.`;
                        if (targets[0] === self?.sourceId) return 'Must untap ANOTHER permanent.';
                        return true;
                    },
                    resolveEffect: (_state, _instance, _controller, targets) => [
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'tapped', operation: 'set', value: false }),
                    ],
                },
            },
        } satisfies MtgCardDef;
