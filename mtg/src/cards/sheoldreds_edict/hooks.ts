/** Bespoke hooks for sheoldreds_edict — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, primaryType } from '../../types.js';
import { chosenOptions, forceSacrifice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const mode = chosenOptions(instance)[0]!;
                const qualifies = (_s: typeof state, c: MtgCardInstance) => {
                    const b = getCardBehavior(getMtgDsl(), c);
                    if (mode === 'nontoken') return b.types.includes('creature') && c.isToken !== true;
                    if (mode === 'token') return b.types.includes('creature') && c.isToken === true;
                    return b.types.includes('planeswalker');
                };
                // THE consolidated edict path: forceSacrifice enforces
                // canForceSacrifice (Tamiyo) + the totality law inside.
                return state.players.filter(pl => pl !== controllerId).flatMap(opp =>
                    forceSacrifice(state, opp, { causer: controllerId, mode, qualifies, uniq: opp }));
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pick: {
                    name: "Sheoldred's Edict: choose a permanent to sacrifice",
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: (state, _choice, chooserId) =>
                        (state.fields.battlefield[chooserId] || []).map(c => ({ sacrifice: c.id })),
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { sacrifice?: unknown })?.sacrifice;
                        if (typeof t !== 'string') return 'Answer must be { sacrifice: <permanent id> }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        if (!perm) return `'${t}' is not a permanent you control.`;
                        const b = getCardBehavior(getMtgDsl(), perm);
                        const isCreature = b.types.includes('creature');
                        const mode = choice.counters!.mode as string;
                        // Fail CLOSED: every mode names an explicit permanent class.
                        // An unrecognized mode REJECTS rather than accepting any
                        // permanent — the old `return true` default is what let
                        // Liliana's edict (mode 'nontoken_or_token') sacrifice a
                        // LAND. Any new forceSacrifice mode must be added here.
                        switch (mode) {
                            case 'nontoken': return isCreature && perm.isToken !== true ? true : `'${perm.name}' is not a nontoken creature.`;
                            case 'token': return isCreature && perm.isToken === true ? true : `'${perm.name}' is not a creature token.`;
                            case 'nontoken_or_token': return isCreature ? true : `'${perm.name}' is not a creature.`;
                            case 'planeswalker': return b.types.includes('planeswalker') ? true : `'${perm.name}' is not a planeswalker.`;
                            case 'enchantment': return b.types.includes('enchantment') ? true : `'${perm.name}' is not an enchantment.`;
                            default: return `Unknown sacrifice mode '${mode}'.`;
                        }
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        // permanentType must match the sacrificed permanent (the
                        // planeswalker mode bins a planeswalker) so death watchers
                        // filtering on it don't misfire — CREATURE_DIED is the
                        // generic left-battlefield event keyed by permanentType.
                        const id = (answer as { sacrifice: string }).sacrifice;
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
                        const permanentType = perm ? primaryType(getCardBehavior(getMtgDsl(), perm)) : 'creature';
                        return [{ type: 'CREATURE_DIED', payload: { entityId: id, toZone: 'graveyard', controllerId: chooserId, permanentType } }];
                    },
                },
            };
