import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const appa_steadfast_guardian = {
            id: 'appa_steadfast_guardian', name: 'Appa, Steadfast Guardian', types: ['creature'], manaCost: '2WW',
            text: 'Flash. Flying. When Appa enters, airbend any number of other target nonland permanents you control. Whenever you cast a spell from exile, create a 1/1 white Ally creature token.',
            supertypes: ['Legendary'], subtypes: ['Bison', 'Ally'], power: 3, toughness: 4, flying: true,
            validateCast: () => true, // Flash
            triggers: {
                airbend: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const any = (state.fields.battlefield[controller] || []).some(c =>
                            c.id !== self.id && !currentTypes(state, c).includes('land'));
                        if (!any) return [];
                        return postChoice(state, choiceTemplateId('appa_steadfast_guardian', 'lift'), controller, { appa: self.id }, index);
                    },
                },
                rally: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || cast.counters?.fromZone !== 'exile') return [];
                        return mintCreatureTokens(state, 'ally_token', controller, 1, { uniq: index });
                    },
                },
            },
            choices: {
                lift: {
                    name: 'Appa: airbend which of your other nonland permanents? (any number, or none)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const ids = (answer as { targets?: unknown })?.targets;
                        if (ids === null || ids === undefined) return true;
                        if (!Array.isArray(ids) || ids.some(t => typeof t !== 'string') || new Set(ids).size !== ids.length) {
                            return 'Answer must be { targets: [ids] } or { targets: null }.';
                        }
                        for (const t of ids as string[]) {
                            if (t === choice.counters!.appa) return 'Other permanents only.';
                            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                            if (!perm || currentTypes(state, perm).includes('land')) return `'${t}' is not a nonland permanent you control.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const ids = ((answer as { targets?: string[] | null }).targets ?? []);
                        const actions: GameAction[] = [];
                        for (const t of ids) {
                            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                            if (!perm) continue;
                            actions.push(moveEntity({ entityId: t, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? chooserId }));
                            // Airbend: castable from exile for {2} (a standing
                            // granted cost — no turn bound).
                            actions.push(modifyEntityCounter({ entityId: t, counterKey: 'grantedCastCost', operation: 'set', value: '2' }));
                            // impulseTurn (not grantedCastTurn): the standing
                            // grant must be locatable on ANY later turn —
                            // grantedCastActive is single-turn (latent gap
                            // found by Aang's recast test).
                            actions.push(modifyEntityCounter({ entityId: t, counterKey: 'impulseTurn', operation: 'set', value: 9999 }));
                            actions.push(modifyEntityCounter({ entityId: t, counterKey: 'impulsePlayableBy', operation: 'set', value: chooserId }));
                        }
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
