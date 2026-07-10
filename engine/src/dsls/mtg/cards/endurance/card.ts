import { findEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const endurance = {
            id: 'endurance', name: 'Endurance', types: ['creature'], manaCost: '1GG',
            text: 'Flash. Reach. When this creature enters, up to one target player puts all the cards from their graveyard on the bottom of their library in a random order. Evoke—Exile a green card from your hand.',
            subtypes: ['Elemental', 'Incarnation'], power: 3, toughness: 4, reach: true,
            validateCast: () => true, // Flash
            alternateCosts: {
                evoke: { name: 'Evoke — exile a green card from your hand', cost: { exileFromHand: { colors: ['G'], count: 1 } } },
            },
            triggers: {
                etb_bottom: {
                    on: 'PERMANENT_ENTERED',
                    label: 'put a graveyard on the bottom of its library',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('endurance', 'bottom'), controller, {}, index);
                    },
                },
                evoke_sac: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self) !== 'evoke') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('endurance', 'sacrifice'), self.id, controller, [], index);
                    },
                },
            },
            choices: {
                bottom: {
                    name: 'Endurance: which player bottoms their graveyard (random order)? (or decline)',
                    // "up to one target player": offer each player + a decline.
                    // An authored enumerateAnswers also removes this choice from
                    // the generic-answer soup (index.ts) that was surfacing
                    // illegal {target:<permanent>} / {sacrifice:<id>} buttons.
                    enumerateAnswers: (state) => [...state.players.map(p => ({ player: p })), { player: null }],
                    validateAnswer: (state, _choice, answer) => {
                        const a = (answer ?? {}) as Record<string, unknown>;
                        const p = a.player;
                        // Fail CLOSED: only { player: <a player> } or the decline
                        // { player: null } / {}. Reject foreign-shaped answers so
                        // the soup's { target } / { sacrifice } can't pose as a decline.
                        if (p === null || p === undefined) {
                            return Object.keys(a).every(k => k === 'player') ? true : 'Answer must be { player } or { player: null }.';
                        }
                        return typeof p === 'string' && state.players.includes(p) ? true : 'Answer must be { player } or { player: null }.';
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const p = (answer as { player?: string | null }).player;
                        if (!p) return [];
                        const gy = state.fields.graveyard[p] || [];
                        if (gy.length === 0) return [];
                        const ids = gy.map(c => c.id);
                        const actions: GameAction[] = ids.map(id => moveEntity({ entityId: id, toField: 'deck', toPlayerId: p }));
                        if (ids.length > 1) actions.push(shuffleFieldAction({ field: 'deck', playerId: p, entityIds: ids }));
                        return actions;
                    },
                },
            },
            abilities: {
                sacrifice: {
                    activated: false,
                    name: 'Evoke: sacrifice this creature',
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: source, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            },
        } satisfies MtgCardDef;
