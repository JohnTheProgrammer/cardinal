import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Goblin Welder — {R} 1/1. "{T}: Choose target artifact a player
         * controls and target artifact card in that player's graveyard. If both
         * targets are still legal as this ability resolves, that player
         * simultaneously sacrifices the artifact and returns the artifact card
         * to the battlefield." A two-target {T} ability whose targets share one
         * owner; the both-or-nothing "if both still legal" is the ordinary
         * fizzle (validateTargets re-runs at resolution and fails if either is
         * gone). The swap is one action batch: sacrifice (CREATURE_DIED for an
         * artifact creature, else a plain move) + enterBattlefield-from-graveyard.
         */
export const goblin_welder = {
            id: 'goblin_welder', name: 'Goblin Welder', types: ['creature'], manaCost: 'R',
            text: "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield.",
            colors: ['R'], subtypes: ['Goblin', 'Artificer'], power: 1, toughness: 1,
            abilities: {
                weld: {
                    tapCost: true,
                    targetArity: { min: 2, max: 2 }, // 'target artifact ... and target artifact card' — both composed client-side
                    validateTargets: (state, targets) => {
                        if (targets.length !== 2) return "Choose target artifact on the battlefield and target artifact card in that player's graveyard.";
                        const bfLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!bfLoc || bfLoc.fieldName !== 'battlefield' || !getCardBehavior(getMtgDsl(), bfLoc.entity as MtgCardInstance).types.includes('artifact')) {
                            return `'${targets[0]}' is not an artifact on the battlefield.`;
                        }
                        const owner = bfLoc.playerId!;
                        const gyCard = (state.fields.graveyard[owner] || []).find(c => c.id === targets[1]);
                        if (!gyCard || !getCardBehavior(getMtgDsl(), gyCard).types.includes('artifact')) {
                            return `'${targets[1]}' is not an artifact card in that player's graveyard.`;
                        }
                        return true;
                    },
                    resolveEffect: (state, _instance, _controllerId, targets) => {
                        const bfLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        const owner = bfLoc?.playerId;
                        if (!bfLoc || bfLoc.fieldName !== 'battlefield' || !owner) return [];
                        const gyCard = (state.fields.graveyard[owner] || []).find(c => c.id === targets[1]);
                        if (!gyCard) return []; // "if both targets are still legal" — else nothing
                        const artifact = bfLoc.entity as MtgCardInstance;
                        const sac = getCardBehavior(getMtgDsl(), artifact).types.includes('creature')
                            ? [{ type: 'CREATURE_DIED', payload: { entityId: targets[0]!, toZone: 'graveyard', controllerId: owner, permanentType: 'creature' } } as GameAction]
                            : [moveEntity({ entityId: targets[0]!, toField: 'graveyard', toPlayerId: (artifact.owner as string | undefined) ?? owner })];
                        return [...sac, ...enterBattlefield(state, gyCard, owner)];
                    },
                },
            },
        } satisfies MtgCardDef;
