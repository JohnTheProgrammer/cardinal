import { MtgCardDef } from '../../types.js';

export const serra_paragon = {
            id: 'serra_paragon', name: 'Serra Paragon', types: ['creature'], manaCost: '2WW',
            text: 'Flying. Once during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value 3 or less from your graveyard. If you do, it gains "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life."',
            subtypes: ['Angel'], power: 3, toughness: 4, flying: true,
            // Recast permission is the generic `graveyardRecast` flag (method
            // 'paragon', permanents MV≤3, `playLand` for the graveyard land play,
            // `rider` for the exile-and-gain-2-life) — consulted by core via
            // availableGraveyardRecast(ers) / availableGraveyardLandRecaster, no
            // entityId. The once-per-turn `activations_paragon` latch (your turn)
            // is SHARED by the spell recast and PLAY_LAND's viaParagon branch.
            // Both stamp the `paragonRider` counter (survives resolution); the
            // exile-and-gain-2-life rider is granted at the entry chokepoint
            // (enterBattlefield reads the `paragonRider` stamp) rather than a
            // trigger here — it must fire for a permanent ENTERING via Serra's
            // recast, and a PERMANENT_ENTERED watcher on Serra does not.
            graveyardRecast: { method: 'paragon', maxManaValue: 3, playLand: true, rider: true },
        } satisfies MtgCardDef;
