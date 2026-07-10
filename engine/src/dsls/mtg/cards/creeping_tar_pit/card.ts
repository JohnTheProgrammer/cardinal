import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const creeping_tar_pit = {
            id: 'creeping_tar_pit', name: 'Creeping Tar Pit', types: ['land'], entersTapped: true,
            text: "This land enters tapped. {T}: Add {U} or {B}. {1}{U}{B}: Until end of turn, this land becomes a 3/2 blue and black Elemental creature. It's still a land. It can't be blocked this turn.",
            colors: [], manaAbilities: { u: { produces: 'U' }, b: { produces: 'B' } },
            abilities: {
                animate: {
                    name: "Creeping Tar Pit: become an unblockable 3/2 until end of turn", manaCost: '1UB',
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? registerModifier(state, { key: 'seep', sourceTemplateId: 'creeping_tar_pit', sourceInstanceId: source, targetId: source })
                            : [];
                    },
                },
            },
            modifiers: {
                seep: {
                    untilEndOfTurn: true, layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    modifySubtypes: (subtypes) => [...subtypes, 'Elemental'],
                    calculatePower: () => 3,
                    calculateToughness: () => 2,
                    grantKeywords: ['cantBeBlocked'],
                },
            },
        } satisfies MtgCardDef;
