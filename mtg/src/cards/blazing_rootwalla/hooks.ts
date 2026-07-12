/** Bespoke hooks for blazing_rootwalla — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { grantedCastActive, registerModifier } from '../../utils.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                madness: {
                    name: 'Madness {0}', cost: { mana: '0' },
                    available: (state, card) => grantedCastActive(state, card)
                        && card.counters?.grantedCastMethod === 'madness'
                        ? true : 'Madness is only available from its discard window.',
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                pump: {
                    name: 'Blazing Rootwalla: +2/+0', manaCost: 'R', oncePerTurn: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        registerModifier(state, { key: 'blaze', sourceTemplateId: 'blazing_rootwalla', sourceInstanceId: instance.counters!.source as string, targetId: instance.counters!.source as string }),
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                blaze: { calculatePower: (b) => b + 2, untilEndOfTurn: true },
            };
