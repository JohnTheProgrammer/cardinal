import { findEntity, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { mintEmblem, postChoice, targetCreature } from '../../utils.js';
import { surveil_bin } from '../surveil_bin/card.js';

/**
         * Kaito, Bane of Nightmares — {2}{U}{B} Legendary Planeswalker, Loyalty 4:
         *   "Ninjutsu {1}{U}{B}.
         *    During your turn, as long as Kaito has one or more loyalty counters
         *    on him, he's a 3/4 Ninja creature and has hexproof.
         *    +1: You get an emblem with 'Ninjas you control get +1/+1.'
         *    0: Surveil 2. Then draw a card for each opponent who lost life this turn.
         *    −2: Tap target creature. Put two stun counters on it."
         *
         * The becomes-a-creature CDA is a self-static (aura) gated by matchTarget
         * — active ONLY on its controller's turn with loyalty ≥ 1, so the whole
         * bundle (creature/Ninja type, 3/4, hexproof) blinks on and off with the
         * condition (Celestial Colonnade's animation body, but conditional instead
         * of until-EOT). Ninjutsu rides the shared NINJUTSU action; the 0 ability
         * reads the new `life_lost_this_turn` tracker.
         */
export const kaito_bane_of_nightmares = {
            id: 'kaito_bane_of_nightmares', name: 'Kaito, Bane of Nightmares', types: ['planeswalker'], manaCost: '2UB',
            text: 'Ninjutsu {1}{U}{B} ({1}{U}{B}, Return an unblocked attacker you control to hand: Put this card onto the battlefield from your hand tapped and attacking.)\nDuring your turn, as long as Kaito has one or more loyalty counters on him, he\'s a 3/4 Ninja creature and has hexproof.\n+1: You get an emblem with "Ninjas you control get +1/+1."\n0: Surveil 2. Then draw a card for each opponent who lost life this turn.\n−2: Tap target creature. Put two stun counters on it.',
            supertypes: ['Legendary'], subtypes: ['Kaito'], colors: ['U', 'B'], loyalty: 4,
            ninjutsu: { cost: '1UB' },
            staticAbilities: ['kaito_creature'],
            modifiers: {
                kaito_creature: {
                    aura: true, layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    modifySubtypes: (subtypes) => subtypes.includes('Ninja') ? subtypes : [...subtypes, 'Ninja'],
                    calculatePower: () => 3,
                    calculateToughness: () => 4,
                    grantKeywords: ['hexproof'],
                    // The whole CDA is gated here (Krang rule: no live-type reads —
                    // only the active player and the loyalty counter): Kaito's own
                    // turn, loyalty ≥ 1. Off-condition → a plain planeswalker.
                    matchTarget: (state, source, target) => {
                        if (target.id !== source.id) return false;
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        if (!ctrl || state.turnState.activePlayerId !== ctrl) return false;
                        return ((target.counters?.loyalty as number | undefined) ?? 0) >= 1;
                    },
                },
            },
            abilities: {
                emblem: {
                    name: 'Kaito +1: Ninja anthem emblem',
                    loyaltyCost: 1,
                    resolveEffect: (state, _instance, controllerId) =>
                        mintEmblem(state, controllerId, 'kaito_emblem'),
                },
                surveil_draw: {
                    name: 'Kaito 0: surveil 2, then draw per opponent who lost life',
                    loyaltyCost: 0,
                    resolveEffect: (state, instance, controllerId) => {
                        const draw = state.players.filter(p => p !== controllerId
                            && (state.counters.life_lost_this_turn[p] ?? 0) > 0).length;
                        const n = Math.min(2, (state.fields.deck[controllerId] || []).length);
                        if (n === 0) {
                            return draw > 0 ? [{ type: 'DRAW_CARD', payload: { playerId: controllerId, count: draw } }] : [];
                        }
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                            ...postChoice(state, choiceTemplateId('kaito_bane_of_nightmares', 'surveil'), controllerId, { n, draw }, instance.id),
                        ];
                    },
                },
                tap_stun: {
                    name: 'Kaito −2: tap and double-stun a creature',
                    loyaltyCost: -2,
                    validateTargets: targetCreature('target creature'),
                    resolveEffect: (state, _instance, _controllerId, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [
                            modifyEntityCounter({ entityId: targets[0]!, counterKey: 'tapped', operation: 'set', value: true }),
                            modifyEntityCounter({ entityId: targets[0]!, counterKey: 'stun', operation: 'add', value: 2 }),
                        ];
                    },
                },
            },
            choices: {
                // Surveil 2 with the "then draw" rider. The surveil itself reuses
                // the shared surveil_bin partition logic (single source of truth —
                // delegated, not copied). The draw is folded into the continuation
                // because it MUST follow the surveil (it reads the post-surveil top
                // of library; order matters). We can't post surveil_bin directly —
                // it carries no draw rider and is out of this card's edit scope — so
                // this thin wrapper appends the draw on top of its resolution. Keyed
                // 'surveil' (not 'surveil_draw') — the ability already owns that key
                // and abilities/choices share the lift namespace.
                surveil: {
                    name: 'Kaito: surveil 2 (bin some, order the rest on top), then draw',
                    validateAnswer: (state, choice, answer, chooserId) =>
                        surveil_bin.validateAnswer(state, choice, answer, chooserId),
                    // Delegate the partition enumeration to the shared surveil_bin def
                    // (single source of truth — the draw rider is folded in at resolve).
                    enumerateAnswers: (state, choice, chooserId) =>
                        surveil_bin.enumerateAnswers!(state, choice, chooserId),
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const draw = (choice.counters!.draw as number) ?? 0;
                        return [
                            ...surveil_bin.resolveChoice(state, choice, answer, chooserId),
                            ...(draw > 0 ? [{ type: 'DRAW_CARD', payload: { playerId: chooserId, count: draw } } as GameAction] : []),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
