/** Bespoke hooks for brazen_borrower — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, currentTypes, enterBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId, self) => {
                if (self?.method !== 'adventure') return true;
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield' || loc.playerId === casterId) {
                    return 'Petty Theft targets a nonland permanent an opponent controls.';
                }
                return currentTypes(state, loc.entity as MtgCardInstance).includes('land')
                    ? `'${(loc.entity as MtgCardInstance).name}' is a land.` : true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
                if (chosenMethod(instance) !== 'adventure' || !targets[0]) return [];
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                return [moveEntity({ entityId: perm.id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
            };

export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, _targets) =>
                chosenMethod(instance) === 'adventure'
                    ? [
                        moveEntity({ entityId: instance.id, toField: 'exile', toPlayerId: (instance.owner as string | undefined) ?? controllerId }),
                        modifyEntityCounter({ entityId: instance.id, counterKey: 'adventurePlayableBy', operation: 'set', value: controllerId }),
                    ]
                    : enterBattlefield(state, instance, controllerId);
