import { addEffect, findEntity, getCardBehavior, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId, primaryType } from '../../types.js';
import { canForceSacrifice, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Emrakul, the Aeons Torn — {15} Legendary Creature — Eldrazi 15/15.
         * "This spell can't be countered. When you cast this spell, take an
         * extra turn after this one. Flying, protection from spells that are one
         * or more colors, annihilator 6. When Emrakul is put into a graveyard
         * from anywhere, its owner shuffles their graveyard into their library."
         *
         *  - `uncounterable` (targetStackSpell honors it) + `extraTurnOnCast`
         *    (the CAST_SPELL cast-rider bumps extra_turns) are pure def flags.
         *  - `flying` is the printed keyword.
         *  - `grant_protection` (a PERMANENT_ENTERED trigger, The One Ring's
         *    shelter shape) registers a `protection_from_colored_spells`
         *    permission row on entry — a NEW qualifier honored by the targeting
         *    check (colored SPELL can't target it) and the damage check (colored
         *    SPELL damage prevented), deliberately NARROWER than the plain
         *    protection_from color path (which would wrongly stop colored
         *    CREATURE combat damage). Swept when Emrakul leaves the battlefield.
         *  - `annihilator` (a DECLARE_ATTACKERS trigger) posts the multi-select
         *    `annihilate` choice to the defending player (the opponent in
         *    2-player): sacrifice min(6, permanents controlled), any type.
         *  - `shuffle_home` (a CARD_PUT_INTO_GRAVEYARD self-trigger fired by the
         *    companion pass — shared capability A) mints the lifted
         *    `shuffle_home` ability, whose resolve moves the owner's whole
         *    graveyard to their library and shuffles (the Time Spiral shape).
         */
export const emrakul_the_aeons_torn = {
            id: 'emrakul_the_aeons_torn', name: 'Emrakul, the Aeons Torn', types: ['creature'], manaCost: '15',
            text: "This spell can't be countered.\nWhen you cast this spell, take an extra turn after this one.\nFlying, protection from spells that are one or more colors, annihilator 6.\nWhen Emrakul is put into a graveyard from anywhere, its owner shuffles their graveyard into their library.",
            supertypes: ['Legendary'], subtypes: ['Eldrazi'], power: 15, toughness: 15,
            flying: true, uncounterable: true, extraTurnOnCast: true,
            triggers: {
                // Static "protection from spells that are one or more colors":
                // register the permission row on entry (idempotent), targeting
                // Emrakul itself. Swept when it leaves the battlefield.
                grant_protection: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if ((state.effects ?? []).some(e => e.kind === 'permission'
                            && e.key === 'protection_from_colored_spells' && e.targetId === self.id)) return [];
                        return [addEffect({ effect: {
                            instanceId: `emrakul_prot_${self.id}`,
                            sourceInstanceId: self.id, sourceTemplateId: 'emrakul_the_aeons_torn',
                            kind: 'permission', key: 'protection_from_colored_spells', order: 0,
                            targetId: self.id,
                        } })];
                    },
                },
                // Annihilator 6 (CR 702.85): whenever Emrakul attacks, the
                // defending player sacrifices six permanents.
                annihilator: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // Defending player: the opponent in 2-player.
                        const defender = state.players.find(p => p !== controller);
                        if (!defender) return [];
                        // Nothing to sacrifice → no choice (the totality law); a
                        // Tamiyo-shielded defender can't be forced to sacrifice.
                        if ((state.fields.battlefield[defender] || []).length === 0
                            || !canForceSacrifice(state, defender, controller)) return [];
                        return postChoice(state, choiceTemplateId('emrakul_the_aeons_torn', 'annihilate'), defender, { n: 6 }, index);
                    },
                },
                // "When Emrakul is put into a graveyard from anywhere, its owner
                // shuffles their graveyard into their library." Fired by the
                // companion buried-card pass (shared capability A); self-scoped
                // by the entityId guard. Mints the shuffle_home ability onto the
                // stack under the owner's control (respondable → a reanimation
                // response leaves Emrakul out of the graveyard, so it isn't
                // shuffled — correct).
                shuffle_home: {
                    on: 'CARD_PUT_INTO_GRAVEYARD',
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const owner = action.payload?.toPlayerId as string | undefined;
                        if (!owner) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('emrakul_the_aeons_torn', 'shuffle_home'),
                            self.id, owner, [], index);
                    },
                },
            },
            abilities: {
                // Resolution of shuffle_home: move EVERY card currently in the
                // owner's graveyard into their library, then shuffle it (the
                // Time Spiral whole-zone-to-deck + shuffleField shape).
                shuffle_home: {
                    name: 'Emrakul, the Aeons Torn: shuffle graveyard into library',
                    // Trigger-minted ONLY (batch 9 G: without this the battlefield
                    // enumerator offered it as a free click-to-shuffle activation).
                    activated: false,
                    resolveEffect: (state, instance, controllerId, _t) => [
                        ...(state.fields.graveyard[controllerId] || []).map(c =>
                            moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: controllerId })),
                        shuffleFieldAction({ field: 'deck', playerId: controllerId }),
                    ],
                },
            },
            choices: {
                // Annihilator's forced sacrifice: exactly min(6, permanents you
                // control) distinct permanents of ANY type, chosen by the
                // defender. Self-contained (does NOT yet route through the
                // consolidated forced-sacrifice helper — capability B, a later
                // card — but is shaped to fold into it: a filter-less,
                // count-bounded, owner-chosen sacrifice).
                annihilate: {
                    name: 'Annihilator 6: sacrifice six permanents',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const sac = (answer as { sacrifice?: unknown })?.sacrifice;
                        if (!Array.isArray(sac) || sac.some(s => typeof s !== 'string')) return 'Answer must be { sacrifice: string[] }.';
                        const controlled = state.fields.battlefield[chooserId] || [];
                        const required = Math.min(choice.counters!.n as number, controlled.length);
                        if (new Set(sac).size !== sac.length) return 'Sacrifices must be distinct.';
                        if (sac.length !== required) return `You must sacrifice exactly ${required} permanent(s) you control.`;
                        for (const id of sac as string[]) {
                            if (!controlled.some(c => c.id === id)) return `'${id}' is not a permanent you control.`;
                        }
                        return true;
                    },
                    enumerateAnswers: (state, choice, chooserId) => {
                        const controlled = (state.fields.battlefield[chooserId] || []).map(c => c.id);
                        const required = Math.min(choice.counters!.n as number, controlled.length);
                        return [{ sacrifice: controlled.slice(0, required) }];
                    },
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        (answer as { sacrifice: string[] }).sacrifice.map(id => {
                            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
                            return { type: 'CREATURE_DIED', payload: {
                                entityId: id, toZone: 'graveyard', controllerId: chooserId,
                                permanentType: perm ? primaryType(getCardBehavior(getMtgDsl(), perm)) : 'creature',
                            } } as GameAction;
                        }),
                },
            },
        } satisfies MtgCardDef;
