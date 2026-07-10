import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { becameTargeted, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const leovold_emissary_of_trest = {
            id: 'leovold_emissary_of_trest', name: 'Leovold, Emissary of Trest', types: ['creature'], manaCost: 'BGU',
            text: "Each opponent can't draw more than one card each turn. Whenever you or a permanent you control becomes the target of a spell or ability an opponent controls, you may draw a card.",
            supertypes: ['Legendary'], subtypes: ['Elf', 'Advisor'], power: 3, toughness: 3,
            replacements: ['draw_limit'],
            triggers: {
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
            },
            choices: {
                may_draw: {
                    name: 'Leovold: draw a card? (or decline)',
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { draw?: unknown })?.draw === 'boolean'
                            ? true : 'Answer must be { draw: boolean }.',
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        (answer as { draw: boolean }).draw
                            ? [{ type: 'DRAW_CARD', payload: { playerId: chooserId } }] : [],
                },
            },
        } satisfies MtgCardDef;
