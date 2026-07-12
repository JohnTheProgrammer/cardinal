/** Bespoke hooks for thopter_foundry — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { gainLife, mintCreatureTokens } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                forge: {
                    name: 'Thopter Foundry: sacrifice a nontoken artifact, make a Thopter', manaCost: '1',
                    costComponents: { sacrifice: { count: 1, type: 'artifact', nontoken: true } },
                    resolveEffect: (state, instance, controllerId, _targets) => [
                        ...mintCreatureTokens(state, 'thopter_token', controllerId, 1),
                        ...gainLife(state, controllerId, 1),
                    ],
                },
            };
