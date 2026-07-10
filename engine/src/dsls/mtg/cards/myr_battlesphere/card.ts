import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { Effect, GameState } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentSubtypes, enumerateIdSubsets, expireSourceNotOnBattlefield, mintCreatureTokens, postChoice, registerModifier } from '../../utils.js';

export const myr_battlesphere = {
            id: 'myr_battlesphere', name: 'Myr Battlesphere', types: ['artifact', 'creature'], manaCost: '7',
            text: 'When this creature enters, create four 1/1 colorless Myr artifact creature tokens.\nWhenever this creature attacks, you may tap X untapped Myr you control. If you do, this creature gets +X/+0 until end of turn and deals X damage to the player or planeswalker it\'s attacking.',
            colors: [], subtypes: ['Myr', 'Construct'], power: 4, toughness: 7,
            triggers: {
                assemble: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? mintCreatureTokens(state, 'myr_token', controller, 4, { uniq: index }) : [];
                    },
                },
                charge: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const anyMyr = (state.fields.battlefield[controller] || []).some(c =>
                            c.id !== self.id && !c.counters?.tapped && currentSubtypes(state, c).includes('Myr'));
                        if (!anyMyr) return []; // "may tap X" — nothing to offer, no choice posted
                        return postChoice(state, choiceTemplateId('myr_battlesphere', 'charge'), controller, { sphere: self.id }, index);
                    },
                },
            },
            choices: {
                charge: {
                    name: 'Myr Battlesphere: tap any number of untapped Myr → +X/+0 and X damage to the attack target',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const tap = (answer as { tap?: unknown })?.tap;
                        if (!Array.isArray(tap) || tap.some(t => typeof t !== 'string') || new Set(tap).size !== tap.length) {
                            return 'Answer must be { tap: [distinct untapped Myr ids] } (possibly empty).';
                        }
                        const sphere = choice.counters!.sphere as string;
                        for (const id of tap as string[]) {
                            if (id === sphere) return 'Myr Battlesphere is attacking (tapped) and cannot tap itself.';
                            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
                            if (!perm) return `'${id}' is not a permanent you control.`;
                            if (perm.counters?.tapped) return `'${perm.name}' is already tapped.`;
                            if (!currentSubtypes(state, perm).includes('Myr')) return `'${perm.name}' is not a Myr.`;
                        }
                        return true;
                    },
                    // `{tap: [any number of distinct untapped Myr ids]}` — an id-array
                    // the generic soup never brews (not even the empty decline);
                    // enumerate subsets of the chooser's untapped Myr (excluding the
                    // attacking sphere itself), bounded by the shared cap.
                    enumerateAnswers: (state, choice, chooserId) => {
                        const sphere = choice.counters!.sphere as string;
                        const myrs = (state.fields.battlefield[chooserId] || [])
                            .filter(c => c.id !== sphere && !c.counters?.tapped && currentSubtypes(state, c).includes('Myr'))
                            .map(c => c.id);
                        return enumerateIdSubsets(myrs, 0, myrs.length).map(tap => ({ tap }));
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const tap = (answer as { tap: string[] }).tap;
                        const x = tap.length;
                        if (x === 0) return []; // declined
                        const sphere = choice.counters!.sphere as string;
                        const sphereInst = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, sphere)?.entity as MtgCardInstance | undefined;
                        const defender = state.players.find(p => p !== chooserId)!;
                        const objective = (sphereInst?.counters?.attackTarget as string | undefined) || defender;
                        return [
                            ...tap.map(id => modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true })),
                            ...registerModifier(state, { key: 'battlesphere_pump', sourceTemplateId: 'myr_battlesphere', sourceInstanceId: sphere, targetId: sphere, counters: { x } }),
                            { type: 'DAMAGE_TARGET', payload: { targetId: objective, amount: x, sourceId: sphere } },
                        ];
                    },
                },
            },
            modifiers: {
                battlesphere_pump: {
                    untilEndOfTurn: true,
                    calculatePower: (b: number, _state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, _target: MtgCardInstance, eff?: Effect) =>
                        b + ((eff?.counters?.x as number | undefined) ?? 0),
                },
            },
        } satisfies MtgCardDef;
