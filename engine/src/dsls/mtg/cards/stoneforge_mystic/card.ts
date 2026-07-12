import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, postChoice, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const stoneforge_mystic = {
            id: 'stoneforge_mystic', name: 'Stoneforge Mystic', types: ['creature'], manaCost: '1W',
            text: 'When this creature enters, you may search your library for an Equipment card, reveal it, put it into your hand, then shuffle. {1}{W}, {T}: You may put an Equipment card from your hand onto the battlefield.',
            subtypes: ['Kor', 'Artificer'], power: 1, toughness: 2,
            triggers: {
                seek: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postLibrarySearch(state, choiceTemplateId('stoneforge_mystic', 'search'), controller, { source: self.id }, index);
                    },
                },
            },
            choices: {
                search: {
                    name: 'Stoneforge Mystic: search for an Equipment',
                    ...searchAnswerHooks(() => ({
                        restricted: true, matches: (b) => (b.subtypes ?? []).includes('Equipment'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand', revealToAll: true }),
                },
                drop: {
                    name: 'Stoneforge Mystic: put an Equipment from your hand onto the battlefield? (or decline)',
                    // Authored answers (batch 4 C — this was the 4th sighting of
                    // the optional-key/no-enumeration disease): hand Equipment +
                    // the explicit decline; the soup never runs.
                    enumerateAnswers: (state, _choice, chooserId) => [
                        { card: null },
                        ...(state.fields.hand[chooserId] || [])
                            .filter(c => (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Equipment'))
                            .map(c => ({ card: c.id })),
                    ],
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card: <hand Equipment id> } or { card: null }.';
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        return card && (getCardBehavior(getMtgDsl(), card).subtypes ?? []).includes('Equipment')
                            ? true : `'${t}' is not an Equipment card in your hand.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        if (!t) return [];
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        return card ? enterBattlefield(state, card, chooserId) : [];
                    },
                },
            },
            abilities: {
                deploy: {
                    name: 'Stoneforge Mystic: put an Equipment onto the battlefield',
                    manaCost: '1W', tapCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        (state.fields.hand[controllerId] || []).some(c => (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Equipment'))
                            ? postChoice(state, choiceTemplateId('stoneforge_mystic', 'drop'), controllerId, {}, instance.id)
                            : [],
                },
            },
        } satisfies MtgCardDef;
