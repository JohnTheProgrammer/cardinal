import { addTrigger, findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { reanimateAndAttach, targetCreatureCardInGraveyard } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Necromancy — {2}{B} Enchantment. Same reanimation-attach body as
         * Animate Dead (no stat penalty), plus flash and the instant-speed
         * downside: cast when a sorcery couldn't be (CAST_SPELL stamps
         * castAtInstantSpeed), the dynamicOnly `necro_doom` trigger is armed and
         * sacrifices Necromancy at the next end step (≈ the printed cleanup —
         * nothing in-pool distinguishes them). Sacrificing Necromancy then drags
         * the creature down via sacrificeHostOnLeave. Statically an Aura (it
         * "becomes an Aura" on entering).
         */
export const necromancy = {
            id: 'necromancy', name: 'Necromancy', types: ['enchantment'], manaCost: '2B',
            text: "You may cast this spell as though it had flash. If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step. When Necromancy enters, if it's on the battlefield, it becomes an Aura with \"enchant creature put onto the battlefield with Necromancy.\" Put target creature card from a graveyard onto the battlefield under your control and attach this enchantment to it. When Necromancy leaves the battlefield, that creature's controller sacrifices it.",
            colors: ['B'], subtypes: ['Aura'],
            validateCast: () => true, // "as though it had flash"
            sacIfInstantSpeed: true,
            sacrificeHostOnLeave: true,
            validateTargets: targetCreatureCardInGraveyard(),
            resolveEffect: (state, instance, controllerId, targets) => [
                ...reanimateAndAttach(state, instance.id, controllerId, targets[0]!),
                ...(instance.counters?.castAtInstantSpeed
                    ? [addTrigger({ trigger: { instanceId: `necro_doom_${instance.id}`,
                        sourceInstanceId: instance.id, sourceTemplateId: 'necromancy', triggerKey: 'necro_doom', order: 0 } })]
                    : []),
            ],
            triggers: {
                necro_doom: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [moveEntity({ entityId: self.id, toField: 'graveyard', toPlayerId: (self.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            },
        } satisfies MtgCardDef;
