/** Bespoke hooks for emeritus_of_abundance — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                cultivate: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const lands = (state.fields.battlefield[controller] || []).filter(c => getCardBehavior(getMtgDsl(), c).types.includes('land')).length;
                        if (lands < 8) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'prepared', operation: 'set', value: true })];
                    },
                },
            };

export const spellFace: NonNullable<MtgCardDef['spellFace']> = {
                name: 'Regrowth', types: ['sorcery'], manaCost: '1G',
                text: 'Return target card from your graveyard to your hand.',
                validateTargets: (state, targets, casterId) =>
                    targets.length === 1 && (state.fields.graveyard[casterId] || []).some(c => c.id === targets[0])
                        ? true : 'Regrowth targets a card in your graveyard.',
                resolveEffect: (_state, _instance, controllerId, targets) =>
                    [moveEntity({ entityId: targets[0]!, toField: 'hand', toPlayerId: controllerId })],
            };
