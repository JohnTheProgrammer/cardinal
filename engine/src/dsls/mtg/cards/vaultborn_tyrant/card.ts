import { addModifier, findEntity, getCardBehavior } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, enterBattlefield, expireSourceNotOnBattlefield, gainLife, isCreatureNow } from '../../utils.js';
import { placeEntity } from '../../writes.js';

export const vaultborn_tyrant = {
            id: 'vaultborn_tyrant', name: 'Vaultborn Tyrant', types: ['creature'], manaCost: '5GG',
            text: 'Trample. Whenever this creature or another creature you control with power 4 or greater enters, you gain 3 life and draw a card. When this creature dies, if it\'s not a token, create a token that\'s a copy of it, except it\'s an artifact in addition to its other types.',
            subtypes: ['Dinosaur'], power: 6, toughness: 6, trample: true,
            triggers: {
                bounty: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const enteredId = action.payload?.entityId as string | undefined;
                        if (!enteredId) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, enteredId);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== controller) return [];
                        const entered = loc.entity as MtgCardInstance;
                        if (!isCreatureNow(state, entered) || calculatePower(state, entered) < 4) return [];
                        return [
                            ...gainLife(state, controller, 3),
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                        ];
                    },
                },
            },
            handleDeath: (state, instance) => {
                if (instance.isToken) return [];
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id);
                const controller = loc?.playerId ?? (instance.owner as string | undefined);
                if (!controller) return [];
                const types = getCardBehavior(getMtgDsl(), instance).types;
                const { base: seq, bump } = mintFromSeq(state, 2);
                // Sibling-mint disambiguator (spec §4.1a): handleDeath receives no
                // firing index (unlike a trigger handle), so two Tyrants dying to
                // one board wipe compute against ONE entity_seq snapshot and would
                // mint the SAME copy id. Fold the dying instance's (unique) id into
                // the token id — the per-source uniq the id scheme otherwise lacks.
                const copyId = `token_vaultborn_${controller}_${instance.id}_${seq}`;
                return [
                    bump,
                    placeEntity({
                        entity: { id: copyId, entityId: 'vaultborn_tyrant', name: 'Vaultborn Tyrant',
                            types: types.includes('artifact') ? types : [...types, 'artifact'], isToken: true, owner: controller } as { id: string; entityId: string } & Record<string, unknown>,
                        toField: 'battlefield', toPlayerId: controller,
                    }),
                    ...enterBattlefield(state, { id: copyId, entityId: 'vaultborn_tyrant' }, controller, { placed: true }),
                    // Layer-4 "artifact in addition" so rules read it as an artifact.
                    addModifier({ modifier: {
                        instanceId: `alsoart_${copyId}_${seq + 1}`,
                        sourceInstanceId: copyId, sourceTemplateId: 'vaultborn_tyrant',
                        modifierKey: 'also_artifact', layer: 4, targetId: copyId,
                    } }),
                ];
            },
            modifiers: {
                also_artifact: { modifyTypes: (types: string[]) => types.includes('artifact') ? types : [...types, 'artifact'] },
            },
        } satisfies MtgCardDef;
