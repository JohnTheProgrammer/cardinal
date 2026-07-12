/** Bespoke hooks for spectral_sailor — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
export const abilities: NonNullable<MtgCardDef['abilities']> = {
                draw: {
                    name: 'Spectral Sailor: draw a card',
                    text: '{3}{U}: Draw a card.',
                    manaCost: '3U',
                    resolveEffect: (_state, _instance, controllerId) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                    ],
                },
            };
