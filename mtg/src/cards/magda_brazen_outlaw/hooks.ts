/** Bespoke hooks for magda_brazen_outlaw — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { currentSubtypes, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                // Routed through a stacked ability (Doomed Traveler): several
                // Dwarves tapping in one batch fire this once EACH — sibling
                // mintCreatureTokens would collide on the token seq, so each mints
                // its Treasure in its own dispatch (uniq = firing index).
                treasure: {
                    activated: false,
                    resolveEffect: (state, _instance, controllerId) => mintCreatureTokens(state, 'treasure_token', controllerId, 1),
                },
                grab: {
                    name: 'Magda: sacrifice five Treasures to fetch',
                    costComponents: { sacrifice: { subtype: 'Treasure', count: 5 } },
                    resolveEffect: (state, instance, controllerId) =>
                        postLibrarySearch(state, choiceTemplateId('magda_brazen_outlaw', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                prospect: {
                    on: 'BECAME_TAPPED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const tappedId = action.payload?.entityId as string | undefined;
                        if (!tappedId) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, tappedId);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== controller) return [];
                        if (!currentSubtypes(state, loc.entity as MtgCardInstance).includes('Dwarf')) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('magda_brazen_outlaw', 'treasure'), self.id, controller, [], index);
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                dwarf_anthem: {
                    aura: true, layer: '7c', calculatePower: (base) => base + 1,
                    matchTarget: (state, source, target) => {
                        if (target.id === source.id) return false;
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        if (!ctrl || !loc || loc.fieldName !== 'battlefield' || loc.playerId !== ctrl) return false;
                        // EFFECTIVE subtypes — currentSubtypes is reentrancy-guarded,
                        // so a granted-Dwarf is buffed too, not just printed ones.
                        return currentSubtypes(state, loc.entity as MtgCardInstance).includes('Dwarf');
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                search: {
                    name: 'Magda: search for an artifact or Dragon',
                    ...searchAnswerHooks(() => ({
                        restricted: true,
                        matches: (b) => b.types.includes('artifact') || (b.subtypes ?? []).includes('Dragon'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'battlefield' }),
                },
            };
