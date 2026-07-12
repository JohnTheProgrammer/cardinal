import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, manaValue, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

/** Goblin Engineer — ETB tutors an artifact to the GRAVEYARD (Entomb's
         *  toField:'graveyard'; "you may" rides the restricted-search decline
         *  arm) + an Unearth-shaped artifact reanimator gated to MV≤3. */
export const goblin_engineer = {
            id: 'goblin_engineer', name: 'Goblin Engineer', types: ['creature'], manaCost: '1R',
            text: 'When this creature enters, you may search your library for an artifact card, put it into your graveyard, then shuffle.\n{R}, {T}, Sacrifice an artifact: Return target artifact card with mana value 3 or less from your graveyard to the battlefield.',
            subtypes: ['Goblin', 'Artificer'], colors: ['R'], power: 1, toughness: 2,
            triggers: {
                stock: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postLibrarySearch(state, choiceTemplateId('goblin_engineer', 'search'), controller, { source: self.id }, index);
                    },
                },
            },
            choices: {
                search: {
                    name: 'Goblin Engineer: you may search your library for an artifact (to your graveyard)',
                    ...searchAnswerHooks(() => ({ restricted: true, matches: (b) => b.types.includes('artifact') })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'graveyard' }),
                },
            },
            abilities: {
                rebuild: {
                    name: 'Goblin Engineer: return an artifact (MV≤3) from your graveyard to the battlefield',
                    manaCost: 'R', tapCost: true,
                    costComponents: { sacrifice: { type: 'artifact', count: 1 } },
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 1) return 'Requires one target artifact card in your graveyard.';
                        const card = (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]);
                        if (!card) return `'${targets[0]}' is not in your graveyard.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        if (!b.types.includes('artifact')) return `'${card.name}' is not an artifact card.`;
                        if (manaValue(b) > 3) return `'${card.name}' has mana value greater than 3.`;
                        return true;
                    },
                    resolveEffect: (state, _instance, controllerId, targets) => {
                        const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                        return card ? enterBattlefield(state, card, controllerId) : [];
                    },
                },
            },
        } satisfies MtgCardDef;
