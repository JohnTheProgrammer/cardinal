import { addEffect, findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { becomeMonarch, mintCreatureTokens } from '../../utils.js';

/** Forth Eorlingas! — {X}{R}{W}: make X 2/2 trample+haste Knights, then a
         *  delayed until-EOT trigger crowns you when your creatures connect.
         *  "one or more creatures … deal combat damage" = ONE trigger per damage
         *  BATCH (coalesceBatch — the Ajani pattern): pre-fix it fired per
         *  connecting attacker, spamming N identical entries into the trigger-
         *  order screen (dogfood batch 3) even though CLAIM_MONARCH's
         *  idempotency kept the crowning itself single. */
export const forth_eorlingas = {
            id: 'forth_eorlingas', name: 'Forth Eorlingas!', types: ['sorcery'], manaCost: 'XRW',
            text: 'Create X 2/2 red Human Knight creature tokens with trample and haste.\nWhenever one or more creatures you control deal combat damage to one or more players this turn, you become the monarch.',
            resolveEffect: (state, instance, controllerId) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                const actions: GameAction[] = [];
                if (x > 0) actions.push(...mintCreatureTokens(state, 'knight_token', controllerId, x));
                // Player-anchored (sweep-proof, alwaysLiveAnchors) delayed trigger,
                // uniquely keyed on this spell instance so two copies don't collide;
                // self-expires at cleanup (untilEndOfTurn).
                actions.push(addEffect({ effect: {
                    instanceId: `eorlingas_monarch_${instance.id}`,
                    sourceInstanceId: controllerId,
                    sourceTemplateId: 'forth_eorlingas',
                    kind: 'trigger', key: 'eorlingas_monarch', order: 0,
                    counters: { untilEndOfTurn: true },
                } }));
                return actions;
            },
            triggers: {
                eorlingas_monarch: {
                    on: 'DAMAGE_DEALT',
                    dynamicOnly: true,
                    coalesceBatch: true,
                    handle: (state, self, action) => {
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        // self.id is the player-anchor (the controller): only YOUR
                        // creatures' combat damage to a player crowns you — and one
                        // qualifying hit anywhere in the batch is ONE crowning.
                        const qualifies = batch.some(a => {
                            const p = a.payload as { targetId?: string; sourceId?: string; combat?: boolean };
                            if (p.combat !== true || !p.targetId || !state.players.includes(p.targetId) || !p.sourceId) return false;
                            return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.sourceId)?.playerId === self.id;
                        });
                        return qualifies ? becomeMonarch(state, self.id) : [];
                    },
                },
            },
        } satisfies MtgCardDef;
