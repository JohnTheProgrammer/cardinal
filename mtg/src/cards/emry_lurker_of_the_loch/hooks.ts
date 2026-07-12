/** Bespoke hooks for emry_lurker_of_the_loch — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, stampGrantedCast } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const reduceCost: NonNullable<MtgCardDef['reduceCost']> = (state, _card, casterId) =>
                (state.fields.battlefield[casterId] || []).filter(c =>
                    getCardBehavior(getMtgDsl(), c).types.includes('artifact')).length;

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                dredge: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return (state.fields.deck[controller] || []).slice(0, 4).map(c =>
                            moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: (c.owner as string | undefined) ?? controller }));
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                unearth: {
                    name: 'Emry: you may cast target artifact card from your graveyard this turn',
                    tapCost: true,
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 1) return 'Requires one target artifact card in your graveyard.';
                        const card = (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]);
                        if (!card) return `'${targets[0]}' is not in your graveyard.`;
                        return getCardBehavior(getMtgDsl(), card).types.includes('artifact')
                            ? true : `'${card.name}' is not an artifact card.`;
                    },
                    resolveEffect: (state, _instance, _controller, targets) => {
                        const t = targets[0]!;
                        let found = false;
                        for (const p of state.players) {
                            if ((state.fields.graveyard[p] || []).some(c => c.id === t)) found = true;
                        }
                        if (!found) return [];
                        let printed = '';
                        for (const p of state.players) {
                            const c = (state.fields.graveyard[p] || []).find(x => x.id === t);
                            if (c) printed = getCardBehavior(getMtgDsl(), c).manaCost ?? '';
                        }
                        // "You still pay its costs" — the granted cost IS the printed cost.
                        return stampGrantedCast(t, printed, state.turnState.turnNumber);
                    },
                },
            };
