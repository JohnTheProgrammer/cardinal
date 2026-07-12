/** Bespoke hooks for superior_spider_man — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { becomeCopyOf, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                mind_swap: {
                    on: 'PERMANENT_ENTERED',
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasCorpse = state.players.some(p => (state.fields.graveyard[p] || [])
                            .some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')));
                        if (!hasCorpse) return []; // nothing to copy → stays a 4/4
                        return postChoice(state, choiceTemplateId('superior_spider_man', 'mind_swap'), controller, { shell: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                mind_swap: {
                    name: 'Superior Spider-Man: enter as a copy of a creature card in a graveyard? (or decline)',
                    validateAnswer: (state, _choice, answer) => {
                        const a = answer as { decline?: boolean; card?: unknown };
                        if (a.decline === true) return true;
                        if (typeof a.card !== 'string') return 'Answer { card: <graveyard creature id> } or { decline: true }.';
                        for (const p of state.players) {
                            const c = (state.fields.graveyard[p] || []).find(x => x.id === a.card);
                            if (c) return getCardBehavior(getMtgDsl(), c).types.includes('creature') ? true : `'${c.name}' is not a creature card.`;
                        }
                        return `'${a.card}' is not a creature card in a graveyard.`;
                    },
                    enumerateAnswers: (state) => [
                        { decline: true },
                        ...state.players.flatMap(p => (state.fields.graveyard[p] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                            .map(c => ({ card: c.id }))),
                    ],
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = answer as { decline?: boolean; card?: string };
                        const shell = choice.counters!.shell as string;
                        // Every arm stamps asEntersResolved (see types.ts — the
                        // as-enters SBA exemption re-arms; stamp AFTER the copy,
                        // which rewrites counters wholesale). Enter-as-copy class
                        // audit, dogfood batch 3.
                        const resolved = { type: 'MODIFY_ENTITY_COUNTER' as const, payload: { entityId: shell, counterKey: 'asEntersResolved', operation: 'set' as const, value: true } };
                        if (a.decline === true || !a.card) return [resolved];
                        let corpse: MtgCardInstance | undefined;
                        for (const p of state.players) {
                            const c = (state.fields.graveyard[p] || []).find(x => x.id === a.card);
                            if (c) { corpse = c; break; }
                        }
                        if (!corpse) return [resolved];
                        const owner = (corpse.owner as string | undefined) ?? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, corpse.id)?.playerId;
                        return [
                            ...becomeCopyOf(state, shell, corpse, chooserId, {
                                keepName: 'Superior Spider-Man', power: 4, toughness: 4,
                                addSubtypes: ['Spider', 'Human', 'Hero'],
                            }),
                            resolved,
                            // "When you do, exile that card."
                            moveEntity({ entityId: corpse.id, toField: 'exile', toPlayerId: owner ?? chooserId }),
                        ];
                    },
                },
            };
