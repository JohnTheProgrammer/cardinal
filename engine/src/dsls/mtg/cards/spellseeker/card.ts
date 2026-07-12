import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, manaValue, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const spellseeker = {
            id: 'spellseeker', name: 'Spellseeker', types: ['creature'], manaCost: '2U',
            text: 'When this creature enters, search your library for an instant or sorcery card with mana value 2 or less, reveal it, put it into your hand, then shuffle.',
            subtypes: ['Human', 'Wizard'], power: 1, toughness: 1,
            triggers: {
                seek: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postLibrarySearch(state, choiceTemplateId('spellseeker', 'search'), controller, { source: self.id }, index);
                    },
                },
            },
            choices: {
                search: {
                    name: 'Spellseeker: search for an instant or sorcery, mana value 2 or less',
                    ...searchAnswerHooks(() => ({
                        restricted: true,
                        matches: (b) => (b.types.includes('instant') || b.types.includes('sorcery')) && manaValue(b) <= 2,
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand', revealToAll: true }),
                },
            },
        } satisfies MtgCardDef;
