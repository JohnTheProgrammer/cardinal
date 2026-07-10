import { addModifier, addTrigger, findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow, postChoice } from '../../utils.js';

/**
         * Badgermole Cub — {1}{G} 2/2 Badger Mole. Its static "whenever you tap a
         * creature for mana, add an additional {G}" REUSES the `manaProductionBonus`
         * seam (whenCreature) built for Nissa. ETB earthbend 1: animate a target
         * land you control into a 0/0 Elemental with haste (still a land, layer-7b,
         * the terra_shift shape) + a +1/+1 counter, and grant it a return-on-leave
         * trigger bound to the land.
         *
         * The return rider ("when it dies or is exiled, return it tapped") rides
         * `looksBack: true` — the trigger stays bound to the land (sourceInstanceId
         * = land) but fires its ONE posthumous LEFT_BATTLEFIELD pass after the land
         * has left (self = the land, located in its new zone), then the sweep
         * auto-removes it in the same settle (naturally one-shot). Filtered to
         * `toField ∈ {graveyard, exile}` so a bounce to hand does NOT return it.
         * The returned land is a fresh object: the earthbend_shift animation was
         * swept when the land left (source gone), so it comes back a plain land.
         */
export const badgermole_cub = {
            id: 'badgermole_cub', name: 'Badgermole Cub', types: ['creature'], manaCost: '1G',
            text: 'When this creature enters, earthbend 1. (Target land you control becomes a 0/0 creature with haste that\'s still a land. Put a +1/+1 counter on it. When it dies or is exiled, return it to the battlefield tapped.)\nWhenever you tap a creature for mana, add an additional {G}.',
            colors: ['G'], subtypes: ['Badger', 'Mole'], power: 2, toughness: 2,
            manaProductionBonus: { whenCreature: true, add: 'G' },
            triggers: {
                earthbend: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasLand = (state.fields.battlefield[controller] || []).some(c =>
                            currentTypes(state, c).includes('land') && !isCreatureNow(state, c));
                        if (!hasLand) return [];
                        return postChoice(state, choiceTemplateId('badgermole_cub', 'earthbend'), controller, {}, self.id);
                    },
                },
                // Bound to the animated land by the earthbend choice; `looksBack`
                // lets it fire the one posthumous pass when the land dies/exiles.
                // `dynamicOnly` so it is NOT auto-registered on the Badgermole at
                // entry — only the earthbend choice anchors it (onto the LAND). A
                // Badgermole that dies must NOT return itself tapped (that rider
                // rides the earthbended land, per the oracle reminder text).
                earthbend_return: {
                    on: 'LEFT_BATTLEFIELD',
                    looksBack: true,
                    dynamicOnly: true,
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const toField = action.payload?.toField as string | undefined;
                        if (toField !== 'graveyard' && toField !== 'exile') return []; // dies or is exiled only
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName === 'battlefield') return [];
                        const card = loc.entity as MtgCardInstance;
                        const owner = (card.owner as string | undefined) ?? loc.playerId!;
                        return [
                            ...enterBattlefield(state, card, owner),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'tapped', operation: 'set', value: true }),
                        ];
                    },
                },
            },
            choices: {
                earthbend: {
                    name: 'Badgermole: earthbend a land you control (0/0 Elemental with haste, +1/+1 counter)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <land you control> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== chooserId) return `'${t}' is not a permanent you control.`;
                        if (!currentTypes(state, loc.entity as MtgCardInstance).includes('land')) return `'${(loc.entity as MtgCardInstance).name}' is not a land.`;
                        return true;
                    },
                    resolveChoice: (state, _choice, answer, _chooserId) => {
                        const t = (answer as { target: string }).target;
                        const { base: seq, bump } = mintFromSeq(state, 2);
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 }),
                            bump,
                            addModifier({ modifier: {
                                instanceId: `earthbend_shift_${t}_${seq}`,
                                sourceInstanceId: t, sourceTemplateId: 'badgermole_cub',
                                modifierKey: 'earthbend_shift', layer: 0, targetId: t,
                                counters: { grantSeq: seq },
                            } }),
                            addTrigger({ trigger: {
                                instanceId: `earthbend_return_${t}_${seq + 1}`,
                                sourceInstanceId: t, sourceTemplateId: 'badgermole_cub',
                                triggerKey: 'earthbend_return', order: 0,
                            } }),
                        ];
                    },
                },
            },
            modifiers: {
                earthbend_shift: {
                    layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    modifySubtypes: (subtypes) => subtypes.includes('Elemental') ? subtypes : [...subtypes, 'Elemental'],
                    calculatePower: () => 0,
                    calculateToughness: () => 0,
                    grantKeywords: ['haste'],
                },
            },
        } satisfies MtgCardDef;
