/** Bespoke hooks for basking_rootwalla — split from card.ts by migrate-cards-to-json.mjs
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
                    name: 'Basking Rootwalla: +2/+2', manaCost: '1G', oncePerTurn: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        registerModifier(state, { key: 'bask', sourceTemplateId: 'basking_rootwalla', sourceInstanceId: instance.counters!.source as string, targetId: instance.counters!.source as string }),
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                bask: { calculatePower: (b) => b + 2, calculateToughness: (b) => b + 2, untilEndOfTurn: true },
            };
