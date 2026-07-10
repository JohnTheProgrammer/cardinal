import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes, isCreatureNow } from '../../utils.js';

/**
         * Anger — {3}{R} 2/2 Incarnation, Haste. GRAVEYARD-RESIDENT static: "as
         * long as this card is in your graveyard and you control a Mountain,
         * creatures you control have haste." Modeled with the NEW `graveyardStatic`
         * def seam (the graveyard analogue of staticAbilities): onStateSettled
         * add-if-missing registers `anger_grant` as an `aura: true, inherited:
         * true` modifier anchored to Anger's instance — the liveness sweep keeps
         * it alive while Anger sits in the graveyard (MTG_INHERITED_FIELDS), and
         * the matchTarget gates the full live condition (Anger in a graveyard +
         * its owner controls a Mountain + the target is that owner's creature),
         * so the row is inert whenever Anger is anywhere else.
         */
export const anger = {
            id: 'anger', name: 'Anger', types: ['creature'], manaCost: '3R',
            text: 'Haste\nAs long as this card is in your graveyard and you control a Mountain, creatures you control have haste.',
            colors: ['R'], subtypes: ['Incarnation'], power: 2, toughness: 2, haste: true,
            graveyardStatic: ['anger_grant'],
            modifiers: {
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
            },
        } satisfies MtgCardDef;
