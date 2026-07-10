import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Mox Diamond — {0} Legendary artifact with an ENTRY REPLACEMENT that can
         * PREVENT its own entry: "if it would enter, you may discard a land card
         * instead; if you do it enters, else it's binned." A choice can't ride the
         * synchronous replaceAction chokepoint, so this lives in a `resolveSpell`
         * override (the resolution-time seam where choices ARE postable): with no
         * land in hand it goes straight to the graveyard; otherwise it posts the
         * `pay` choice and LINGERS on the stack under the choice-freeze until the
         * answer moves it (kept → battlefield, so it never touches the graveyard;
         * declined → graveyard). Any-color mana = the 5-key `manaAbilities` shape.
         */
export const mox_diamond = {
            id: 'mox_diamond', name: 'Mox Diamond', types: ['artifact'], manaCost: '0',
            text: "If this artifact would enter, you may discard a land card instead. If you do, put this artifact onto the battlefield. If you don't, put it into its owner's graveyard.\n{T}: Add one mana of any color.",
            resolveSpell: (state, instance, controllerId, _targets) => {
                const owner = (instance.owner as string | undefined) ?? controllerId;
                const hasLand = (state.fields.hand[controllerId] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('land'));
                if (!hasLand) {
                    return [moveEntity({ entityId: instance.id, toField: 'graveyard', toPlayerId: owner })];
                }
                return postChoice(state, choiceTemplateId('mox_diamond', 'pay'), controllerId, { source: instance.id }, instance.id);
            },
            choices: {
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
            },
            manaAbilities: { w: { produces: 'W' }, u: { produces: 'U' }, b: { produces: 'B' }, r: { produces: 'R' }, g: { produces: 'G' } },
        } satisfies MtgCardDef;
