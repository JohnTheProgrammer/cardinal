import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { cardTypeCountInGraveyards, expireSourceNotOnBattlefield, mintAbilityOnStack, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Ursine Monstrosity — combat-start: mill 1, then (2-player: the sole
         *  opponent, "at random" is a no-op) this creature must attack + gains
         *  indestructible + a live +1/+1-per-card-type buff until end of turn.
         *  The buff is a dynamically-registered self modifier (untilEndOfTurn),
         *  reading the controller's graveyard card-type count live. */
export const ursine_monstrosity = {
            id: 'ursine_monstrosity', name: 'Ursine Monstrosity', types: ['creature'], manaCost: '2G',
            text: 'Trample\nAt the beginning of combat on your turn, mill a card and choose an opponent at random. This creature attacks that player this combat if able. Until end of turn, this creature gains indestructible and gets +1/+1 for each card type among cards in your graveyard.',
            subtypes: ['Bear', 'Mutant'], power: 3, toughness: 3, trample: true,
            triggers: {
                // Mint a stack ability so the self-mill's top-of-library read
                // happens at RESOLUTION against LIVE state (CR 603.3). Two
                // Monstrosities firing off ONE COMBAT_BEGAN mint two abilities
                // that resolve one at a time, each reading the then-current top,
                // so they mill two DISTINCT cards (a fire-time `deck[0]` read
                // against one shared snapshot captured — and re-milled — the same
                // card twice, a no-op the second time).
                maul: {
                    on: 'COMBAT_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('ursine_monstrosity', 'maul_resolve'), self.id, controller, [], index);
                    },
                },
            },
            abilities: {
                maul_resolve: {
                    name: 'Ursine Monstrosity: mill a card, gain indestructible and the graveyard-scaling buff',
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const source = instance.counters?.source as string | undefined;
                        if (!controller || !source) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        return [
                            ...(top ? [moveEntity({ entityId: top.id, toField: 'graveyard', toPlayerId: (top.owner as string | undefined) ?? controller })] : []),
                            ...registerModifier(state, { key: 'feral', sourceTemplateId: 'ursine_monstrosity', sourceInstanceId: source, targetId: source }),
                        ];
                    },
                },
            },
            modifiers: {
                feral: {
                    untilEndOfTurn: true,
                    layer: '7c',
                    calculatePower: (base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return base + (controller ? cardTypeCountInGraveyards(state, [controller]) : 0);
                    },
                    calculateToughness: (base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return base + (controller ? cardTypeCountInGraveyards(state, [controller]) : 0);
                    },
                    grantKeywords: ['indestructible', 'mustAttack'],
                },
            },
        } satisfies MtgCardDef;
