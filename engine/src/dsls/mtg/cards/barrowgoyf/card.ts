import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { cardTypeCountInGraveyards, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const barrowgoyf = {
            id: 'barrowgoyf', name: 'Barrowgoyf', types: ['creature'], manaCost: '2B',
            text: "Deathtouch, lifelink. Barrowgoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1. Whenever this creature deals combat damage to a player, you may mill that many cards. If you do, you may put a creature card from among them into your hand.",
            subtypes: ['Lhurgoyf'], power: 0, toughness: 1, deathtouch: true, lifelink: true,
            staticAbilities: ['goyf_cda'],
            modifiers: {
                goyf_cda: {
                    layer: '7a',
                    calculatePower: (_b, state) => cardTypeCountInGraveyards(state, state.players),
                    calculateToughness: (_b, state) => cardTypeCountInGraveyards(state, state.players) + 1,
                },
            },
            triggers: {
                plunder: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const p = action.payload as { targetId: string; amount: number; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || (state.fields.deck[controller] || []).length === 0) return [];
                        return postChoice(state, choiceTemplateId('barrowgoyf', 'plunder'), controller, { n: p.amount }, index);
                    },
                },
            },
            choices: {
                plunder: {
                    name: 'Barrowgoyf: mill that many cards? (a creature among them may go to your hand)',
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { mill?: unknown })?.mill === 'boolean'
                            ? true : 'Answer must be { mill: boolean }.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if (!(answer as { mill: boolean }).mill) return [];
                        const n = Math.min(choice.counters!.n as number, (state.fields.deck[chooserId] || []).length);
                        const milled = (state.fields.deck[chooserId] || []).slice(0, n);
                        const actions: GameAction[] = milled.map(c =>
                            moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: chooserId }));
                        if (milled.some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))) {
                            actions.push(...postChoice(state, choiceTemplateId('barrowgoyf', 'salvage'), chooserId, {
                                milled: JSON.stringify(milled.map(c => c.id)),
                            }, choice.id));
                        }
                        return actions;
                    },
                },
                salvage: {
                    name: 'Barrowgoyf: put a milled creature card into your hand? (or decline)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card: <milled creature id> } or { card: null }.';
                        const milled = JSON.parse(choice.counters!.milled as string) as string[];
                        if (!milled.includes(t)) return `'${t}' was not among the milled cards.`;
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        if (!card || !getCardBehavior(getMtgDsl(), card).types.includes('creature')) {
                            return `'${t}' is not a creature card in your graveyard.`;
                        }
                        return true;
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        return t ? [moveEntity({ entityId: t, toField: 'hand', toPlayerId: chooserId })] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
