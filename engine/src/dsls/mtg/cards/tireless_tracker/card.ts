import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

/** Tireless Tracker — landfall investigate (STACKED mint: two Trackers
         *  on one land must not collide on entity_seq) + "whenever you
         *  sacrifice a Clue": both sacrifice avenues ride player actions —
         *  a Clue's own crack (sacrificeSourceCost ⇒ payload.sourceId) or a
         *  sacrifice payment list (payload.payment.sacrifice) — and the
         *  sacrificed token is still in the graveyard when triggers collect
         *  (the token SBA sweeps it in the same settle). Additive counter ⇒
         *  reflexive is batch-safe. */
export const tireless_tracker = {
            id: 'tireless_tracker', name: 'Tireless Tracker', types: ['creature'], manaCost: '2G',
            text: 'Landfall — Whenever a land you control enters, investigate.\nWhenever you sacrifice a Clue, put a +1/+1 counter on this creature.',
            subtypes: ['Human', 'Scout'], power: 3, toughness: 2,
            triggers: {
                snoop: landfallTrigger((state, self, controller, _landId, index) =>
                    mintAbilityOnStack(state, abilityTemplateId('tireless_tracker', 'investigate'), self.id, controller, [], index)),
                trophies: {
                    on: ['ACTIVATE_ABILITY', 'SPELL_CAST'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const candidates = [
                            action.payload?.sourceId as string | undefined,
                            ...(((action.payload?.payment as { sacrifice?: string[] } | undefined)?.sacrifice) ?? []),
                        ].filter((x): x is string => typeof x === 'string');
                        let clues = 0;
                        for (const id of candidates) {
                            for (const p of state.players) {
                                const c = (state.fields.graveyard[p] || []).find(x => x.id === id);
                                if (c && c.entityId === 'clue_token') clues++;
                            }
                        }
                        return clues > 0
                            ? [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: clues })] : [];
                    },
                },
            },
            abilities: {
                investigate: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) =>
                        mintCreatureTokens(state, 'clue_token', (instance.counters?.controller as string | undefined) ?? controllerId, 1),
                },
            },
        } satisfies MtgCardDef;
