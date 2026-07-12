/** Bespoke hooks for anger — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes, isCreatureNow } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                anger_grant: {
                    aura: true,
                    inherited: true, // lives in the graveyard (the sweep's inheritedFields)
                    grantKeywords: ['haste'],
                    // EFFECTIVE types/subtypes — the folds are reentrancy-guarded, so
                    // an animated creature-land you control gets haste, and an
                    // Urborg/Yavimaya-granted Mountain satisfies "you control a Mountain".
                    matchTarget: (state, source, target) => {
                        const src = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id);
                        if (!src || src.fieldName !== 'graveyard') return false; // "in your graveyard"
                        const owner = ((src.entity as MtgCardInstance).owner as string | undefined) ?? src.playerId;
                        if (!owner) return false;
                        if (!(state.fields.battlefield[owner] || []).some(c => currentSubtypes(state, c).includes('Mountain'))) return false; // "you control a Mountain"
                        const tloc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        return !!tloc && tloc.fieldName === 'battlefield' && tloc.playerId === owner
                            && isCreatureNow(state, tloc.entity as MtgCardInstance);
                    },
                },
            };
