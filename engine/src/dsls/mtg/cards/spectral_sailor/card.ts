import { MtgCardDef } from '../../types.js';

/**
         * Spectral Sailor — the first creature. A 1/1 with FLASH: it overrides
         * the creature cardType's sorcery-speed gatekeeper with instant timing —
         * castable in response to a spell or on an opponent's turn, resolving
         * onto the battlefield mid-exchange. Flash is a per-card hook override,
         * not new machinery — exactly what validateCast was designed for.
         *
         */
        /** Spectral Sailor — Flash, Flying, "{3}{U}: Draw a card." Complete. */
export const spectral_sailor = {
            id: 'spectral_sailor', name: 'Spectral Sailor', types: ['creature'], manaCost: 'U',
            text: 'Flash. Flying. {3}{U}: Draw a card.',
            subtypes: ['Spirit', 'Pirate'],
            power: 1, toughness: 1, flying: true,
            validateCast: () => true, // Flash
            abilities: {
                draw: {
                    name: 'Spectral Sailor: draw a card',
                    text: '{3}{U}: Draw a card.',
                    manaCost: '3U',
                    resolveEffect: (_state, _instance, controllerId) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                    ],
                },
            },
        } satisfies MtgCardDef;
