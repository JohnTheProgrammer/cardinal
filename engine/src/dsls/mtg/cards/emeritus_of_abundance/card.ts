import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Emeritus of Abundance — enters prepared; attacking with eight+ lands
         *  re-prepares. Back face is Regrowth. */
export const emeritus_of_abundance = {
            id: 'emeritus_of_abundance', name: 'Emeritus of Abundance', types: ['creature'], manaCost: '2G',
            text: 'Vigilance\nThis creature enters prepared.\nWhenever this creature attacks, if you control eight or more lands, this creature becomes prepared.',
            subtypes: ['Elf', 'Druid'], power: 3, toughness: 4, vigilance: true,
            entersPrepared: true,
            triggers: {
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
            },
            spellFace: {
                name: 'Regrowth', types: ['sorcery'], manaCost: '1G',
                text: 'Return target card from your graveyard to your hand.',
                validateTargets: (state, targets, casterId) =>
                    targets.length === 1 && (state.fields.graveyard[casterId] || []).some(c => c.id === targets[0])
                        ? true : 'Regrowth targets a card in your graveyard.',
                resolveEffect: (_state, _instance, controllerId, targets) =>
                    [moveEntity({ entityId: targets[0]!, toField: 'hand', toPlayerId: controllerId })],
            },
        } satisfies MtgCardDef;
