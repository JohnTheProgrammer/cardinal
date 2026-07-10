import { GameAction } from "../../engine/types.js";
import { HSEntityDef } from "./types.js";
import { modifyCounter } from "./writes.js";

export const hearthstoneEntities: Record<string, HSEntityDef> = {
    hero: {
      id: "hero",
      name: "Hero",
      interceptDamage: (state, instance, amount) => {
        const ownerId = state.players.find(
          p => (state.fields.hero[p] || []).some(h => h.id === instance.id)
        );
        if (!ownerId) return [];

        // RELATIVE writes ('add'), not absolute 'set': two hero hits in one
        // batch each subtract their own amount instead of last-writer-wins
        // overwriting each other. (Health may go below zero — the win check
        // reads `> 0`, and true concurrent hero hits are themselves a
        // simultaneity-law smell; the armor split still reads at-execute
        // state, so dependent hits must be chained.)
        const currentArmor = state.counters.armor[ownerId] ?? 0;
        const absorbed = Math.min(currentArmor, amount);
        const actions: GameAction[] = [];
        if (absorbed > 0) {
          actions.push(modifyCounter({ counterId: "armor", playerId: ownerId, operation: "add", value: -absorbed }));
        }
        if (amount - absorbed > 0) {
          actions.push(modifyCounter({ counterId: "health", playerId: ownerId, operation: "add", value: -(amount - absorbed) }));
        }
        return actions;
      },
    },
};
