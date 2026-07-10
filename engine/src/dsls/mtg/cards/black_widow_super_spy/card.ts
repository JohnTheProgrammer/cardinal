import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Black Widow — combat damage makes the victim exile from the top until
         *  a nonland; then you choose a +1/+1 counter OR to impulse-cast that
         *  nonland (the any-color rider is not modeled — minor). */
export const black_widow_super_spy = {
            id: 'black_widow_super_spy', name: 'Black Widow, Super Spy', types: ['creature'], manaCost: '1B',
            text: 'Menace\nWhenever Black Widow deals combat damage to a player, that player exiles cards from the top of their library until they exile a nonland card. You may put a +1/+1 counter on Black Widow. If you don\'t, you may cast the exiled nonland card until end of turn and mana of any type can be spent to cast that spell.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Spy', 'Hero'], power: 2, toughness: 1, menace: true,
            triggers: {
                infiltrate: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || p.targetId === controller) return [];
                        const lib = state.fields.deck[p.targetId] || [];
                        // Walk from the top, collecting up to (and including) the
                        // first nonland card.
                        const exileIds: string[] = [];
                        let nonland: string | undefined;
                        for (const c of lib) {
                            exileIds.push(c.id);
                            if (!getCardBehavior(getMtgDsl(), c).types.includes('land')) { nonland = c.id; break; }
                        }
                        if (exileIds.length === 0) return [];
                        return [
                            // Cards exile to the VICTIM's (owner's) exile pile, not the
                            // controller's — a card in exile is owned by its owner (CR
                            // 108.3 / 400.3). The impulse-cast permission crosses owners
                            // via the impulsePlayableBy stamp below (same cross-owner exile
                            // cast branch Etali uses — see primal_bounty).
                            ...exileIds.map(id => moveEntity({ entityId: id, toField: 'exile', toPlayerId: p.targetId })),
                            ...postChoice(state, choiceTemplateId('black_widow_super_spy', 'spoils'), controller,
                                { source: self.id, ...(nonland ? { nonland } : {}) }, index),
                        ];
                    },
                },
            },
            choices: {
                spoils: {
                    name: 'Black Widow: put a +1/+1 counter, or cast the exiled nonland?',
                    validateAnswer: (_s, _c, answer) =>
                        typeof (answer as { counter?: unknown })?.counter === 'boolean' ? true : 'Answer must be { counter: boolean }.',
                    enumerateAnswers: booleanAnswers('counter'),
                    resolveChoice: (state, choice, answer, chooser) => {
                        if ((answer as { counter: boolean }).counter) {
                            return [modifyEntityCounter({ entityId: choice.counters!.source as string, counterKey: 'plus1', operation: 'add', value: 1 })];
                        }
                        const nonland = choice.counters?.nonland as string | undefined;
                        if (!nonland) return [];
                        // Already in exile (the victim's exile[owner] pile — the walk
                        // moved it there) — just stamp the impulse permission naming the
                        // chooser (the resolveChoice param, identical to the
                        // sharedPostChoice-injected `choice.counters.chooser`); the
                        // cross-owner exile cast branch honours it. castAnyColor grants
                        // the oracle's "mana of any type" rider (CAST_SPELL reads it).
                        return [
                            modifyEntityCounter({ entityId: nonland, counterKey: 'impulsePlayableBy', operation: 'set', value: chooser }),
                            modifyEntityCounter({ entityId: nonland, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                            modifyEntityCounter({ entityId: nonland, counterKey: 'castAnyColor', operation: 'set', value: true }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
