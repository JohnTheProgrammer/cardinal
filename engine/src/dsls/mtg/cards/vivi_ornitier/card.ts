import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield } from '../../utils.js';

/**
         * Vivi Ornitier — {1}{U}{R} 0/3 Legendary Wizard. "{0}: Add X mana in any
         * combination of {U} and/or {R}, where X is Vivi's power. Only during your
         * turn, once each turn." A DYNAMIC-AMOUNT + CHOOSEABLE-SPLIT mana ability:
         * `producesDynamic` reads the activation payload's `uCount` (how many of
         * the X are {U}, the rest {R}) — the NEW payload-aware `producesDynamic`
         * signature. `noTap` ({0} cost), `oncePerTurn` (NEW mana-ability latch),
         * and your-turn-only via `availableIf`. Cast-a-noncreature-spell trigger:
         * a +1/+1 counter (which GROWS X) + 1 damage to each opponent.
         */
export const vivi_ornitier = {
            id: 'vivi_ornitier', name: 'Vivi Ornitier', types: ['creature'], manaCost: '1UR',
            text: '{0}: Add X mana in any combination of {U} and/or {R}, where X is Vivi Ornitier\'s power. Activate only during your turn and only once each turn.\nWhenever you cast a noncreature spell, put a +1/+1 counter on Vivi Ornitier and it deals 1 damage to each opponent.',
            supertypes: ['Legendary'], colors: ['U', 'R'], subtypes: ['Wizard'], power: 0, toughness: 3,
            manaAbilities: {
                surge: {
                    produces: '', noTap: true, oncePerTurn: true,
                    availableIf: (state, perm) =>
                        state.turnState.activePlayerId === findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, perm.id)?.playerId,
                    producesDynamic: (state, controllerId, payload) => {
                        const vivi = (state.fields.battlefield[controllerId] || []).find(c => c.entityId === 'vivi_ornitier');
                        if (!vivi) return '';
                        const x = calculatePower(state, vivi);
                        if (x <= 0) return '';
                        const u = Math.max(0, Math.min(x, Number((payload as { uCount?: unknown } | undefined)?.uCount ?? x)));
                        return 'U'.repeat(u) + 'R'.repeat(x - u);
                    },
                },
            },
            triggers: {
                spark: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || getCardBehavior(getMtgDsl(), cast).types.includes('creature')) return [];
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 }),
                            ...state.players.filter(p => p !== controller).map(p =>
                                ({ type: 'DAMAGE_TARGET', payload: { targetId: p, amount: 1, sourceId: self.id } } as GameAction)),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
