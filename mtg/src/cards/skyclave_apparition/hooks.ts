/** Bespoke hooks for skyclave_apparition — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield, manaValue, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
