/** Bespoke hooks for celestial_colonnade — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                animate: {
                    name: 'Celestial Colonnade: become a 4/4 flier until end of turn', manaCost: '3WU',
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? registerModifier(state, { key: 'awaken', sourceTemplateId: 'celestial_colonnade', sourceInstanceId: source, targetId: source })
                            : [];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                awaken: {
                    untilEndOfTurn: true, layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    modifySubtypes: (subtypes) => [...subtypes, 'Elemental'],
                    calculatePower: () => 4,
                    calculateToughness: () => 4,
                    grantKeywords: ['flying', 'vigilance'],
                },
            };
