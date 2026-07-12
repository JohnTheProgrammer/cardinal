/** Bespoke hooks for urza_construct_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { artifactsControlled } from '../shared/builders.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                artifact_cda: {
                    layer: '7c',
                    calculatePower: (base, state, target) => base + artifactsControlled(state, target),
                    calculateToughness: (base, state, target) => base + artifactsControlled(state, target),
                },
            };
