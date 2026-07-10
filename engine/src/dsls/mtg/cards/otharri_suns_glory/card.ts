import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/**
         * Otharri, Suns' Glory — {3}{R}{W} 3/3 Legendary Phoenix (flying,
         * lifelink, haste). Attack trigger: gain an EXPERIENCE counter (the NEW
         * per-player persistent counter, wired like `energy`), THEN mint one
         * tapped-and-attacking 2/2 red Rebel PER experience counter you have —
         * the token count reads the POST-increment total (computed once against
         * the trigger's snapshot, so a batch of two Otharri attacks each mint
         * against their own incremented count is out of scope: single-firing
         * here, one attacker). Graveyard-recursion ability on the shared
         * `activateFromGraveyard` seam: {2}{R}{W} + tap an untapped Rebel you
         * control (NEW `tapPermanents` cost kind) returns Otharri from the
         * graveyard to the battlefield TAPPED.
         */
export const otharri_suns_glory = {
            id: 'otharri_suns_glory', name: "Otharri, Suns' Glory", types: ['creature'], manaCost: '3RW',
            text: 'Flying, lifelink, haste\nWhenever Otharri attacks, you get an experience counter. Then create a 2/2 red Rebel creature token that\'s tapped and attacking for each experience counter you have.\n{2}{R}{W}, Tap an untapped Rebel you control: Return this card from your graveyard to the battlefield tapped.',
            supertypes: ['Legendary'], colors: ['R', 'W'], subtypes: ['Phoenix'],
            power: 3, toughness: 3, flying: true, lifelink: true, haste: true,
            triggers: {
                sunrise: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // "for each experience counter you have" — AFTER the +1.
                        const newExp = (state.counters.experience[controller] ?? 0) + 1;
                        return [
                            modifyCounter({ counterId: 'experience', playerId: controller, operation: 'add', value: 1 }),
                            ...mintCreatureTokens(state, 'rebel_token', controller, newExp, { uniq: index,
                                enterCounters: { tapped: true, attacking: true, attackTarget: '' },
                            }),
                        ];
                    },
                },
            },
            abilities: {
                rekindle: {
                    name: "Otharri: return from graveyard tapped",
                    manaCost: '2RW', activateFromGraveyard: true,
                    costComponents: { tapPermanents: { subtype: 'Rebel', count: 1 } },
                    resolveEffect: (state, instance, controllerId, _t) => {
                        const src = instance.counters!.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src);
                        if (!loc || loc.fieldName !== 'graveyard') return [];
                        const card = loc.entity as MtgCardInstance;
                        return [
                            ...enterBattlefield(state, card, controllerId),
                            modifyEntityCounter({ entityId: src, counterKey: 'tapped', operation: 'set', value: true }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
