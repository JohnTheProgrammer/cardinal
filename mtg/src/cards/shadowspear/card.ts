import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';
import { equipmentDef } from '../shared/builders.js';

const shadowspearBase = equipmentDef({
            id: 'shadowspear', name: 'Shadowspear', manaCost: '1', equipCost: '2',
            text: 'Equipped creature gets +1/+1 and has trample and lifelink. {1}: Permanents your opponents control lose hexproof and indestructible until end of turn. Equip {2}',
            power: 1, toughness: 1, grants: ['trample', 'lifelink'],
            extra: { supertypes: ['Legendary'] },
            abilities: {
                unveil: {
                    name: 'Shadowspear: opponents\' permanents lose hexproof and indestructible', manaCost: '1',
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? registerModifier(state, { key: 'unveil', sourceTemplateId: 'shadowspear', sourceInstanceId: source })
                            : [];
                    },
                },
            },
        });

// `unveil` must NOT be a printed static ability (equipmentDef's `opts.modifiers`
// auto-adds every key to `staticAbilities`, which registers it permanently at
// ETB — stripping opponents' hexproof/indestructible for free the instant
// Shadowspear enters, without ever paying {1}). It's only ever registered
// on demand by the `unveil` ABILITY's resolveEffect above, so it's merged
// into `modifiers` here directly, bypassing equipmentDef's auto-static wiring.
export const shadowspear = {
            ...shadowspearBase,
            modifiers: {
                ...shadowspearBase.modifiers,
                unveil: {
                    aura: true, untilEndOfTurn: true,
                    matchTarget: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, source: { id: string }, target: { id: string }) => {
                        const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id);
                        const tgtLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        return !!srcLoc && !!tgtLoc && tgtLoc.fieldName === 'battlefield' && srcLoc.playerId !== tgtLoc.playerId;
                    },
                    removeKeywords: ['hexproof', 'indestructible'],
                },
            },
        } satisfies MtgCardDef;
