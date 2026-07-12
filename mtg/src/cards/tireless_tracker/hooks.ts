/** Bespoke hooks for tireless_tracker — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                snoop: landfallTrigger((state, self, controller, _landId, index) =>
                    mintAbilityOnStack(state, abilityTemplateId('tireless_tracker', 'investigate'), self.id, controller, [], index)),
                trophies: {
                    on: ['ACTIVATE_ABILITY', 'SPELL_CAST'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const candidates = [
                            action.payload?.sourceId as string | undefined,
                            ...(((action.payload?.payment as { sacrifice?: string[] } | undefined)?.sacrifice) ?? []),
                        ].filter((x): x is string => typeof x === 'string');
                        let clues = 0;
                        for (const id of candidates) {
                            for (const p of state.players) {
                                const c = (state.fields.graveyard[p] || []).find(x => x.id === id);
                                if (c && c.entityId === 'clue_token') clues++;
                            }
                        }
                        return clues > 0
                            ? [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: clues })] : [];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                investigate: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) =>
                        mintCreatureTokens(state, 'clue_token', (instance.counters?.controller as string | undefined) ?? controllerId, 1),
                },
            };
