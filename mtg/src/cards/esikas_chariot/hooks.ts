/** Bespoke hooks for esikas_chariot — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, postChoice, registerModifier } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                crew: {
                    name: 'Crew 4', costComponents: { tapCreatures: { totalPower: 4 } },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? registerModifier(state, { key: 'crewed', sourceTemplateId: 'esikas_chariot', sourceInstanceId: source, targetId: source })
                            : [];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                crewed: { untilEndOfTurn: true, modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'] },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                kittens: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? mintCreatureTokens(state, 'cat_token', controller, 2, { uniq: index }) : [];
                    },
                },
                parade: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (!(state.fields.battlefield[controller] || []).some(c => c.isToken === true)) return [];
                        return postChoice(state, choiceTemplateId('esikas_chariot', 'copycat'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                copycat: {
                    name: "Esika's Chariot: copy which token you control?",
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: (state, _choice, chooserId) =>
                        (state.fields.battlefield[chooserId] || []).filter(c => c.isToken === true).map(c => ({ target: c.id })),
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <token id you control> }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        return perm && perm.isToken === true ? true : `'${t}' is not a token you control.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target: string }).target;
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        if (!perm) return [];
                        // A copy token: same template + the token's own
                        // printed-value overrides (Three Steps precedent).
                        const overrides: Record<string, unknown> = {};
                        for (const key of ['power', 'toughness', 'subtypes', 'name'] as const) {
                            const own = (perm as unknown as Record<string, unknown>)[key];
                            if (own !== undefined) overrides[key] = own;
                        }
                        return mintCreatureTokens(state, perm.entityId, chooserId, 1, { overrides });
                    },
                },
            };
