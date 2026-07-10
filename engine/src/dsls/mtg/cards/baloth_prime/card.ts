import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife, mintCreatureTokens } from '../../utils.js';

/**
         * Baloth Prime — {3}{G} 10/10 Beast. Enters tapped with six STUN counters
         * (NEW: a general untap replacement in replaceAction — a MODIFY_ENTITY_COUNTER
         * setting tapped→false on a permanent with `stun > 0` instead removes one
         * stun counter, so it covers the untap step and any untap effect). "Enters
         * with six stun counters" rides the NEW `entersWithCounters` def flag.
         * Sacrificing a land (detected the Tireless Tracker way — payment.sacrifice
         * / sourceId on ACTIVATE_ABILITY/SPELL_CAST) makes a tapped 4/4 Beast and
         * untaps Baloth (which, while stunned, just peels a stun counter).
         */
export const baloth_prime = {
            id: 'baloth_prime', name: 'Baloth Prime', types: ['creature'], manaCost: '3G',
            text: 'This creature enters tapped with six stun counters on it. (If a permanent with a stun counter would become untapped, remove one from it instead.)\nWhenever you sacrifice a land, create a tapped 4/4 green Beast creature token and untap this creature.\n{4}, Sacrifice a land: You gain 2 life.',
            colors: ['G'], subtypes: ['Beast'], power: 10, toughness: 10,
            entersTapped: true, entersWithCounters: { stun: 6 },
            triggers: {
                stampede: {
                    on: ['ACTIVATE_ABILITY', 'SPELL_CAST'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const candidates = [
                            action.payload?.sourceId as string | undefined,
                            ...(((action.payload?.payment as { sacrifice?: string[] } | undefined)?.sacrifice) ?? []),
                        ].filter((x): x is string => typeof x === 'string');
                        let lands = 0;
                        for (const id of candidates) {
                            for (const p of state.players) {
                                const c = (state.fields.graveyard[p] || []).find(x => x.id === id);
                                if (c && getCardBehavior(getMtgDsl(), c).types.includes('land')) lands++;
                            }
                        }
                        if (lands === 0) return [];
                        return [
                            ...mintCreatureTokens(state, 'beast_token_44', controller, lands, { uniq: index, enterCounters: { tapped: true } }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'tapped', operation: 'set', value: false }), // stun-gated by the replacement
                        ];
                    },
                },
            },
            abilities: {
                forage: {
                    name: 'Baloth Prime: {4}, Sacrifice a land: gain 2 life',
                    manaCost: '4',
                    costComponents: { sacrifice: { type: 'land', count: 1 } },
                    resolveEffect: (state, _instance, controllerId) => gainLife(state, controllerId, 2),
                },
            },
        } satisfies MtgCardDef;
