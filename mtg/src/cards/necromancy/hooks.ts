/** Bespoke hooks for necromancy — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addTrigger, findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { reanimateAndAttach } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => [
                ...reanimateAndAttach(state, instance.id, controllerId, targets[0]!),
                ...(instance.counters?.castAtInstantSpeed
                    ? [addTrigger({ trigger: { instanceId: `necro_doom_${instance.id}`,
                        sourceInstanceId: instance.id, sourceTemplateId: 'necromancy', triggerKey: 'necro_doom', order: 0 } })]
                    : []),
            ];

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                necro_doom: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [moveEntity({ entityId: self.id, toField: 'graveyard', toPlayerId: (self.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            };
