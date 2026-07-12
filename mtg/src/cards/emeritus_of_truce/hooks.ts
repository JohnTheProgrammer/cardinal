/** Bespoke hooks for emeritus_of_truce — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield, gainLife, isCreatureNow, mintCreatureTokens, postChoice, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                muster: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('emeritus_of_truce', 'inkling'), controller, { source: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                inkling: {
                    name: 'Emeritus of Truce: choose a player to create the Inkling',
                    enumerateAnswers: (state) => state.players.map(p => ({ player: p })),
                    validateAnswer: (state, _choice, answer) =>
                        state.players.includes((answer as { player?: unknown }).player as string)
                            ? true : 'Answer must be { player } naming a player.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const target = (answer as { player: string }).player;
                        const source = choice.counters!.source as string;
                        const mine = (state.fields.battlefield[chooserId] || []).filter(c => isCreatureNow(state, c)).length;
                        const opp = state.players.filter(p => p !== chooserId)
                            .reduce((n, p) => n + (state.fields.battlefield[p] || []).filter(c => isCreatureNow(state, c)).length, 0);
                        return [
                            ...mintCreatureTokens(state, 'inkling_token', target, 1),
                            ...(opp > mine ? [modifyEntityCounter({ entityId: source, counterKey: 'prepared', operation: 'set', value: true })] : []),
                        ];
                    },
                },
            };

export const spellFace: NonNullable<MtgCardDef['spellFace']> = {
                name: 'Swords to Plowshares', types: ['instant'], manaCost: 'W',
                text: 'Exile target creature. Its controller gains life equal to its power.',
                validateTargets: targetCreature('target creature'),
                resolveEffect: (state, _instance, _controllerId, targets) => {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                    if (!loc || loc.fieldName !== 'battlefield') return [];
                    const perm = loc.entity as MtgCardInstance;
                    const owner = (perm.owner as string | undefined) ?? loc.playerId!;
                    return [
                        moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: owner }),
                        ...gainLife(state, loc.playerId!, calculatePower(state, perm)),
                    ];
                },
            };
