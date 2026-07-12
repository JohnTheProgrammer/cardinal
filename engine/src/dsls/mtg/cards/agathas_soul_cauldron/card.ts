import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Agatha's Soul Cauldron — three interlocking clauses (all pure DSL):
         *  1. "Spend mana as any color to activate abilities of creatures you
         *     control" — the declarative `anyColorForAbilities:{sourceTypes:['creature']}`
         *     flag (mtg/types.ts), consulted by the ACTIVATE_ABILITY mana path via
         *     `spendAnyColorForAbility` when the source is a creature you control and
         *     you control a live flag-source.
         *  2. "Creatures you control WITH +1/+1 COUNTERS have all activated
         *     abilities of all creature cards exiled with Agatha" — the GRAFT, the
         *     declarative `graftsExiledAbilities` flag ({donorTypes:['creature'],
         *     recipientTypes:['creature'], recipientCounter:'plus1'}).
         *     Resolution-time, not a stored effect: ACTIVATE_ABILITY (via the
         *     `grantedFrom` payload) and `manaOptionsFor` fold in the abilities of
         *     the donor cards (creature cards whose `exiledWith` names a live
         *     flag-source you control), resolving each against the DONOR's lifted
         *     template with the RECIPIENT as source.
         *  3. "{T}: Exile target card from a graveyard. When a creature card is
         *     exiled this way, put a +1/+1 counter on target creature you
         *     control." — the def below. The exile stamps `exiledWith:<cauldronId>`
         *     so clause 2 can find its donor pool; the reflexive counter is the
         *     Faebloom targeted-trigger pattern (only put on the stack when the
         *     exiled card was a creature AND you have a creature to receive it).
         */
export const agathas_soul_cauldron = {
            id: 'agathas_soul_cauldron', name: "Agatha's Soul Cauldron", types: ['artifact'], manaCost: '2',
            text: "You may spend mana as though it were mana of any color to activate abilities of creatures you control.\nCreatures you control with +1/+1 counters on them have all activated abilities of all creature cards exiled with Agatha's Soul Cauldron.\n{T}: Exile target card from a graveyard. When a creature card is exiled this way, put a +1/+1 counter on target creature you control.",
            supertypes: ['Legendary'],
            // Clause 1 + clause 2 as declarative behavior flags (consulted generically
            // by core via getCardBehavior; see mtg/types.ts for the full contract).
            anyColorForAbilities: { sourceTypes: ['creature'] },
            graftsExiledAbilities: { donorTypes: ['creature'], recipientTypes: ['creature'], recipientCounter: 'plus1' },
            abilities: {
                harvest: {
                    name: "Agatha's Soul Cauldron: exile a card from a graveyard",
                    tapCost: true,
                    validateTargets: (state, targets) => {
                        if (targets.length !== 1) return 'Requires exactly one target card in a graveyard.';
                        return state.players.some(p => (state.fields.graveyard[p] || []).some(c => c.id === targets[0]))
                            ? true : `'${targets[0]}' is not in a graveyard.`;
                    },
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const t = targets[0];
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'graveyard') return []; // target left the graveyard → fizzle
                        const card = loc.entity as MtgCardInstance;
                        const owner = (card.owner as string | undefined) ?? loc.playerId ?? controllerId;
                        const cauldronId = instance.counters?.source as string | undefined;
                        const actions: GameAction[] = [
                            moveEntity({ entityId: t, toField: 'exile', toPlayerId: owner }),
                        ];
                        // Tag the exiled card so clause 2 can find its donor pool.
                        // (A card exiled by a Cauldron that later leaves stays
                        // tagged, but the grant reads only LIVE Cauldrons — CR: a
                        // new Cauldron doesn't inherit another object's exiles.)
                        if (cauldronId) actions.push(modifyEntityCounter({ entityId: t, counterKey: 'exiledWith', operation: 'set', value: cauldronId }));
                        // Reflexive "when a creature card is exiled this way" — only
                        // creature cards trigger it, and only when a legal recipient
                        // exists (else it's never put on the stack, CR 603.3b).
                        const isCreatureCard = getCardBehavior(getMtgDsl(), card).types.includes('creature');
                        const hasRecipient = (state.fields.battlefield[controllerId] || []).some(c => isCreatureNow(state, c));
                        if (isCreatureCard && hasRecipient) {
                            actions.push(...mintAbilityOnStack(state, abilityTemplateId('agathas_soul_cauldron', 'grant'), cauldronId ?? instance.id, controllerId, [], instance.id, { targetsPending: true }));
                            actions.push(...postChoice(state, choiceTemplateId('agathas_soul_cauldron', 'grant_target'), controllerId, {}, instance.id));
                        }
                        return actions;
                    },
                },
                // The reflexive +1/+1: a stamped-target ability (Faebloom `snap`).
                grant: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 })]
                            : [];
                    },
                },
            },
            choices: {
                grant_target: {
                    targeted: true,
                    name: "Agatha's Soul Cauldron: put a +1/+1 counter on target creature you control",
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const tgt = (answer as { target?: unknown })?.target;
                        if (typeof tgt !== 'string') return 'Answer must be { target: <a creature you control> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, tgt);
                        return loc && loc.fieldName === 'battlefield' && loc.playerId === chooserId
                            && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${tgt}' is not a creature you control.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('agathas_soul_cauldron', 'grant'), [(answer as { target: string }).target]),
                },
            },
        } satisfies MtgCardDef;
