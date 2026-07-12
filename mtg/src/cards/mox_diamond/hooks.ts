/** Bespoke hooks for mox_diamond — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, _targets) => {
                const owner = (instance.owner as string | undefined) ?? controllerId;
                const hasLand = (state.fields.hand[controllerId] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('land'));
                if (!hasLand) {
                    return [moveEntity({ entityId: instance.id, toField: 'graveyard', toPlayerId: owner })];
                }
                return postChoice(state, choiceTemplateId('mox_diamond', 'pay'), controllerId, { source: instance.id }, instance.id);
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pay: {
                    name: 'Mox Diamond: discard a land card to keep it? (decline → graveyard)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true; // decline
                        if (typeof t !== 'string') return 'Answer must be { card: <land card id> } or { card: null }.';
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your hand.`;
                        if (!getCardBehavior(getMtgDsl(), card).types.includes('land')) return `'${card.name}' is not a land card.`;
                        return true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const src = choice.counters!.source as string;
                        const mox = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src)?.entity as MtgCardInstance | undefined;
                        const owner = (mox?.owner as string | undefined) ?? chooserId;
                        const t = (answer as { card: string | null }).card;
                        if (!t || !mox) return [moveEntity({ entityId: src, toField: 'graveyard', toPlayerId: owner })];
                        const land = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        return [
                            moveEntity({ entityId: t, toField: 'graveyard', toPlayerId: (land?.owner as string | undefined) ?? chooserId }),
                            ...enterBattlefield(state, mox, chooserId),
                        ];
                    },
                },
            };
