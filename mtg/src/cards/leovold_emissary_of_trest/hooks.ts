/** Bespoke hooks for leovold_emissary_of_trest — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { becameTargeted, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                trest_taxes: {
                    // Spells, activated abilities, AND triggered abilities
                    // (the targeted-trigger pattern's ABILITY_TARGETED event).
                    on: ['SPELL_CAST', 'ACTIVATE_ABILITY', 'ABILITY_TARGETED'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // You or a permanent you control, targeted by an OPPONENT.
                        const hitsUs = becameTargeted(state, self, action, {
                            by: 'opponents',
                            match: (s, id, ctrl) => id === ctrl
                                || (s.fields.battlefield[ctrl] || []).some(c => c.id === id),
                        }).length > 0;
                        if (!hitsUs) return [];
                        // "You MAY draw a card." uniq = firing index: several
                        // opponent targetings in one batch each fire trest_taxes;
                        // a self.id uniq would collide the may_draw choice ids
                        // across those sibling firings (spec §4.1a).
                        return postChoice(state, choiceTemplateId('leovold_emissary_of_trest', 'may_draw'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                may_draw: {
                    name: 'Leovold: draw a card? (or decline)',
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { draw?: unknown })?.draw === 'boolean'
                            ? true : 'Answer must be { draw: boolean }.',
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        (answer as { draw: boolean }).draw
                            ? [{ type: 'DRAW_CARD', payload: { playerId: chooserId } }] : [],
                },
            };
