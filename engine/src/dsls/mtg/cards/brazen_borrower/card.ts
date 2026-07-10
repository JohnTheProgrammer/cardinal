import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, currentTypes, enterBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const brazen_borrower = {
            id: 'brazen_borrower', name: 'Brazen Borrower', types: ['creature'], manaCost: '1UU',
            text: "Flash. Flying. This creature can block only creatures with flying. // Petty Theft {1}{U}: Return target nonland permanent an opponent controls to its owner's hand.",
            subtypes: ['Faerie', 'Rogue'], power: 3, toughness: 1, flying: true, adventure: true,
            canBlockOnlyKeyword: 'flying',
            validateCast: () => true, // Flash (both faces)
            alternateCosts: {
                adventure: { name: "Petty Theft {1}{U} — bounce an opponent's nonland permanent", cost: { mana: '1U' } },
            },
            validateTargets: (state, targets, casterId, self) => {
                if (self?.method !== 'adventure') return true;
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield' || loc.playerId === casterId) {
                    return 'Petty Theft targets a nonland permanent an opponent controls.';
                }
                return currentTypes(state, loc.entity as MtgCardInstance).includes('land')
                    ? `'${(loc.entity as MtgCardInstance).name}' is a land.` : true;
            },
            resolveEffect: (state, instance, _c, targets) => {
                if (chosenMethod(instance) !== 'adventure' || !targets[0]) return [];
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                return [moveEntity({ entityId: perm.id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
            },
            resolveSpell: (state, instance, controllerId, _targets) =>
                chosenMethod(instance) === 'adventure'
                    ? [
                        moveEntity({ entityId: instance.id, toField: 'exile', toPlayerId: (instance.owner as string | undefined) ?? controllerId }),
                        modifyEntityCounter({ entityId: instance.id, counterKey: 'adventurePlayableBy', operation: 'set', value: controllerId }),
                    ]
                    : enterBattlefield(state, instance, controllerId),
        } satisfies MtgCardDef;
