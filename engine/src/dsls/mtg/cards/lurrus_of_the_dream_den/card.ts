import { MtgCardDef } from '../../types.js';

export const lurrus_of_the_dream_den = {
            id: 'lurrus_of_the_dream_den', name: 'Lurrus of the Dream-Den', types: ['creature'], manaCost: '1(WB)(WB)',
            text: 'Companion — Each permanent card in your starting deck has mana value 2 or less. Lifelink. Once during each of your turns, you may cast a permanent spell with mana value 2 or less from your graveyard.',
            supertypes: ['Legendary'], subtypes: ['Cat', 'Nightmare'], power: 3, toughness: 2, lifelink: true,
            // The graveyard-recast mechanic is the generic `graveyardRecast`
            // flag (method 'dreamden', permanents MV≤2), consulted by core via
            // availableGraveyardRecast(ers) — no entityId. The once-per-turn
            // latch rides this instance as `activations_dreamden` (activations_
            // prefix — cleanup resets it).
            graveyardRecast: { method: 'dreamden', maxManaValue: 2 },
        } satisfies MtgCardDef;
