import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const celestial_colonnade = {
            id: 'celestial_colonnade', name: 'Celestial Colonnade', types: ['land'], entersTapped: true,
            text: "This land enters tapped. {T}: Add {W} or {U}. {3}{W}{U}: Until end of turn, this land becomes a 4/4 white and blue Elemental creature with flying and vigilance. It's still a land.",
            colors: [], manaAbilities: { w: { produces: 'W' }, u: { produces: 'U' } },
            abilities: {
                animate: {
                    name: 'Celestial Colonnade: become a 4/4 flier until end of turn', manaCost: '3WU',
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? registerModifier(state, { key: 'awaken', sourceTemplateId: 'celestial_colonnade', sourceInstanceId: source, targetId: source })
                            : [];
                    },
                },
            },
            modifiers: {
                awaken: {
                    untilEndOfTurn: true, layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    modifySubtypes: (subtypes) => [...subtypes, 'Elemental'],
                    calculatePower: () => 4,
                    calculateToughness: () => 4,
                    grantKeywords: ['flying', 'vigilance'],
                },
            },
        } satisfies MtgCardDef;
