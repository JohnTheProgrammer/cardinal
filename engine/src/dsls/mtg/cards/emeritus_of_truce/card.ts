import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield, gainLife, isCreatureNow, mintCreatureTokens, postChoice, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Emeritus of Truce — ETB gives a target player an Inkling, then
         *  conditionally becomes prepared; the back face is Swords to Plowshares. */
export const emeritus_of_truce = {
            id: 'emeritus_of_truce', name: 'Emeritus of Truce', types: ['creature'], manaCost: '1WW',
            text: 'When this creature enters, target player creates a 1/1 white and black Inkling creature token with flying. Then if an opponent controls more creatures than you, this creature becomes prepared. (While it\'s prepared, you may cast a copy of its spell. Doing so unprepares it.)',
            subtypes: ['Cat', 'Cleric'], power: 3, toughness: 3,
            triggers: {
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
            },
            choices: {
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
            },
            spellFace: {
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
            },
        } satisfies MtgCardDef;
