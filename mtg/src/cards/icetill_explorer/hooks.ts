/** Bespoke hooks for icetill_explorer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, abilityTemplateId } from '../../types.js';
import { mintAbilityOnStack } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { landfallTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                // Mint a stack ability so the self-mill's top-of-library read
                // resolves against LIVE state (CR 603.3). Two lands entering in
                // one batch fire two landfall triggers that resolve one at a time,
                // each milling the then-current top — two DISTINCT cards (a
                // fire-time `deck[0]` read against one shared snapshot re-milled
                // the same card, a no-op the second time).
                delve: landfallTrigger((state, self, controller, _landId, index) =>
                    mintAbilityOnStack(state, abilityTemplateId('icetill_explorer', 'delve_resolve'), self.id, controller, [], index)),
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                delve_resolve: {
                    name: 'Icetill Explorer: landfall — mill a card',
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        if (!controller) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        return top ? [moveEntity({ entityId: top.id, toField: 'graveyard', toPlayerId: (top.owner as string | undefined) ?? controller })] : [];
                    },
                },
            };
