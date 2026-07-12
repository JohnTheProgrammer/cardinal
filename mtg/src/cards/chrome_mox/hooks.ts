/** Bespoke hooks for chrome_mox — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { cardColors, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                imprint: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // Nothing eligible → no choice (totality: don't post an
                        // unanswerable "exile a card" with an empty hand-pool).
                        const eligible = (state.fields.hand[controller] || []).some(c => {
                            const t = getCardBehavior(getMtgDsl(), c).types;
                            return !t.includes('artifact') && !t.includes('land');
                        });
                        if (!eligible) return [];
                        return postChoice(state, choiceTemplateId('chrome_mox', 'imprint'), controller, { source: self.id }, self.id);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                imprint: {
                    name: 'Chrome Mox: exile a nonartifact nonland card from your hand? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true; // decline
                        if (typeof t !== 'string') return 'Answer must be { card: <hand card id> } or { card: null }.';
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your hand.`;
                        const types = getCardBehavior(getMtgDsl(), card).types;
                        if (types.includes('artifact') || types.includes('land')) return `'${card.name}' must be a nonartifact, nonland card.`;
                        return true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { card: string | null }).card;
                        if (!t) return [];
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        if (!card) return [];
                        const colors = cardColors(getCardBehavior(getMtgDsl(), card)).join('');
                        return [
                            moveEntity({ entityId: t, toField: 'exile', toPlayerId: (card.owner as string | undefined) ?? chooserId }),
                            modifyEntityCounter({ entityId: choice.counters!.source as string, counterKey: 'imprintedColors', operation: 'set', value: colors }),
                        ];
                    },
                },
            };

export const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = (() => {
                const imp = (color: string) => (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, perm: MtgCardInstance) =>
                    ((perm.counters?.imprintedColors as string | undefined) ?? '').includes(color);
                return {
                    w: { produces: 'W', availableIf: imp('W') }, u: { produces: 'U', availableIf: imp('U') },
                    b: { produces: 'B', availableIf: imp('B') }, r: { produces: 'R', availableIf: imp('R') },
                    g: { produces: 'G', availableIf: imp('G') },
                };
            })();
