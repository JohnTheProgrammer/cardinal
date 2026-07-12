/** Bespoke hooks for oath_of_druids — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, getCardBehavior, revealEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, choiceTemplateId } from '../../types.js';
import { booleanAnswers, enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                oath: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const upkeepPlayer = action.payload?.playerId as string | undefined;
                        if (!upkeepPlayer) return [];
                        const creatures = (p: string) => (state.fields.battlefield[p] || []).filter(c => isCreatureNow(state, c)).length;
                        const mine = creatures(upkeepPlayer);
                        if (!state.players.some(p => p !== upkeepPlayer && creatures(p) > mine)) return []; // no opponent ahead → no trigger
                        return postChoice(state, choiceTemplateId('oath_of_druids', 'oath'), upkeepPlayer, {}, `${self.id}_${index}`);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                oath: {
                    name: 'Oath of Druids: reveal from the top of your library until a creature and put it onto the battlefield?',
                    validateAnswer: (_s, _c, answer) =>
                        typeof (answer as { reveal?: unknown })?.reveal === 'boolean' ? true : 'Answer must be { reveal: boolean }.',
                    enumerateAnswers: booleanAnswers('reveal'),
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        if (!(answer as { reveal: boolean }).reveal) return [];
                        const lib = state.fields.deck[chooserId] || [];
                        const revealed: string[] = [];
                        let creature: MtgCardInstance | undefined;
                        for (const c of lib) {
                            revealed.push(c.id);
                            if (getCardBehavior(getMtgDsl(), c).types.includes('creature')) { creature = c; break; }
                        }
                        if (!creature) return []; // no creature revealed → "if you do" fails, nothing happens
                        const others = revealed.filter(id => id !== creature!.id);
                        return [
                            ...revealed.map(id => revealEntity({ entityIds: [id], toPlayers: 'all' })),
                            ...enterBattlefield(state, creature, chooserId),
                            ...others.map(id => moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: chooserId })),
                            // Battlefield and graveyard are both public by default,
                            // so the moves above already make these visible to
                            // everyone — retract the now-moot reveals-store records
                            // (a no-op for visibility, tidy for the reveals store).
                            concealEntity({ entityIds: revealed }),
                        ];
                    },
                },
            };
