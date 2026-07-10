import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield, manaValue, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const skyclave_apparition = {
            id: 'skyclave_apparition', name: 'Skyclave Apparition', types: ['creature'], manaCost: '1WW',
            text: "When this creature enters, exile up to one target nonland, nontoken permanent you don't control with mana value 4 or less. When this creature leaves the battlefield, the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card.",
            subtypes: ['Kor', 'Spirit'], power: 2, toughness: 2,
            triggers: {
                haunt: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return postChoice(state, choiceTemplateId('skyclave_apparition', 'seize'), controller, { skyclave: self.id }, index);
                    },
                },
                relinquish: {
                    on: 'LEFT_BATTLEFIELD',
                    looksBack: true,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const seizedId = (self as MtgCardInstance).counters?.seized as string | undefined;
                        if (!seizedId) return [];
                        for (const p of state.players) {
                            const card = (state.fields.exile[p] || []).find(c => c.id === seizedId);
                            if (!card) continue;
                            const x = manaValue(getCardBehavior(getMtgDsl(), card));
                            return x > 0
                                ? mintCreatureTokens(state, 'illusion_token', p, 1, { uniq: index, enterCounters: { plus1: x } })
                                : mintCreatureTokens(state, 'illusion_token', p, 1, { uniq: index });
                        }
                        return [];
                    },
                },
            },
            choices: {
                seize: {
                    name: 'Skyclave Apparition: exile which nonland, nontoken permanent (MV ≤ 4)? (or decline)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId === chooserId) return `'${t}' is not a permanent you don't control.`;
                        const perm = loc.entity as MtgCardInstance;
                        if (perm.isToken === true) return `'${perm.name}' is a token.`;
                        if (currentTypes(state, perm).includes('land')) return `'${perm.name}' is a land.`;
                        return manaValue(getCardBehavior(getMtgDsl(), perm)) <= 4 ? true : `'${perm.name}' has mana value greater than 4.`;
                    },
                    resolveChoice: (state, choice, answer, _chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [
                            moveEntity({ entityId: t, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                            modifyEntityCounter({ entityId: choice.counters!.skyclave as string, counterKey: 'seized', operation: 'set', value: t }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
