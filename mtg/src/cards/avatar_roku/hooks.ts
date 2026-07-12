/** Bespoke hooks for avatar_roku — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { addFloatingMana, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                firebend: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        // Firebending mana rides BOTH pools: the floating pool
                        // it is spent from, and the combat floor that step
                        // boundaries retain until end of combat (emptyManaPools).
                        return [
                            addFloatingMana(controller, 'RRRR'),
                            addFloatingMana(controller, 'RRRR', 'floating_mana_combat'),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                summon_dragon: {
                    name: 'Avatar Roku: create a Dragon', manaCost: '8',
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        mintCreatureTokens(state, 'dragon_token', controllerId, 1),
                },
            };
