import { concealEntity, getCardBehavior, revealEntity } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, choiceTemplateId } from '../../types.js';
import { booleanAnswers, enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Oath of Druids — {1}{G} Enchantment. At the beginning of EACH player's
         * upkeep (fires on UPKEEP_BEGAN for the upkeep player, no controller
         * filter — symmetric), if that player has an opponent controlling MORE
         * creatures, they MAY reveal from the top of their library until a
         * creature card, put it onto the battlefield, and bin the rest revealed.
         * The "reveal until" walk is Black Widow's scan; the yes/no is a boolean
         * choice (totality: always answerable). No player choice of WHICH creature
         * — it is the first one revealed (library order is state).
         */
export const oath_of_druids = {
            id: 'oath_of_druids', name: 'Oath of Druids', types: ['enchantment'], manaCost: '1G',
            text: "At the beginning of each player's upkeep, that player chooses target player who controls more creatures than they do and is their opponent. The first player may reveal cards from the top of their library until they reveal a creature card. If the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their graveyard.",
            colors: ['G'],
            triggers: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
