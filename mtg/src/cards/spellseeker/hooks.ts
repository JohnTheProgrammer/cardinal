/** Bespoke hooks for spellseeker — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, manaValue, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                search: {
                    name: 'Spellseeker: search for an instant or sorcery, mana value 2 or less',
                    ...searchAnswerHooks(() => ({
                        restricted: true,
                        matches: (b) => (b.types.includes('instant') || b.types.includes('sorcery')) && manaValue(b) <= 2,
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand', revealToAll: true }),
                },
            };
