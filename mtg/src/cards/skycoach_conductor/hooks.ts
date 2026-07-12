/** Bespoke hooks for skycoach_conductor — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes, enterBattlefield, isCreatureNow } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

export const spellFace: NonNullable<MtgCardDef['spellFace']> = {
                name: 'All Aboard', types: ['instant'], manaCost: 'U',
                text: 'Exile target non-Pilot creature you control, then return that card to the battlefield under its owner\'s control.',
                validateTargets: (state, targets, casterId) => {
                    if (targets.length !== 1) return 'All Aboard requires one target creature you control.';
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                    if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== casterId
                        || !isCreatureNow(state, loc.entity as MtgCardInstance)
                        || currentSubtypes(state, loc.entity as MtgCardInstance).includes('Pilot')) {
                        return `'${targets[0]}' is not a non-Pilot creature you control.`;
                    }
                    return true;
                },
                resolveEffect: (state, _instance, _controllerId, targets) => {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                    if (!loc || loc.fieldName !== 'battlefield') return [];
                    const perm = loc.entity as MtgCardInstance;
                    const owner = (perm.owner as string | undefined) ?? loc.playerId!;
                    return [
                        moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: owner }),
                        ...enterBattlefield(state, perm, owner),
                    ];
                },
            };
