import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, impulseExile } from '../../utils.js';

/** Laelia — attack impulse from your own library + a coupled +1/+1
         *  (the "cards exiled from your library/graveyard → counter" clause,
         *  approximated to its own self-exile since no zone-exile event exists). */
export const laelia_the_blade_reforged = {
            id: 'laelia_the_blade_reforged', name: 'Laelia, the Blade Reforged', types: ['creature'], manaCost: '2R',
            text: 'Haste\nWhenever Laelia attacks, exile the top card of your library. You may play that card this turn.\nWhenever one or more cards are put into exile from your library and/or your graveyard, put a +1/+1 counter on Laelia.',
            supertypes: ['Legendary'], subtypes: ['Spirit', 'Warrior'], power: 2, toughness: 2, haste: true,
            triggers: {
                charge: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        if (!top) return [];
                        // The counter is NOT added here: the exile move emits
                        // CARD_PUT_INTO_EXILE, and the `hoard` trigger below
                        // counts it — her attack-exile is just one instance of
                        // the general oracle condition.
                        return impulseExile(state, top.id, controller);
                    },
                },
                hoard: {
                    // "Whenever one or more cards are put into exile from your
                    // library and/or your graveyard, put a +1/+1 counter on
                    // Laelia." ANY source (her attack, delve, opponents' grave
                    // hate, impulse effects) — previously only her own
                    // attack-exile counted (retrospective G3). One counter per
                    // BATCH (coalesceBatch), per the "one or more" wording.
                    on: 'CARD_PUT_INTO_EXILE',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        const qualifies = batch.some(a => {
                            const p = a.payload as { fromField?: string; fromPlayerId?: string };
                            return p.fromPlayerId === controller
                                && (p.fromField === 'deck' || p.fromField === 'graveyard');
                        });
                        return qualifies
                            ? [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })]
                            : [];
                    },
                },
            },
        } satisfies MtgCardDef;
