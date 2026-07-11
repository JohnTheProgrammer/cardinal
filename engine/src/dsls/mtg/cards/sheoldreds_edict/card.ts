import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, primaryType } from '../../types.js';
import { chosenOptions, forceSacrifice } from '../../utils.js';

/** Sheoldred's Edict — each opponent sacrifices a qualifying permanent
         *  OF THEIR CHOICE: the mode rides the cast, the pick is the
         *  opponent's pending choice. */
export const sheoldreds_edict = {
            id: 'sheoldreds_edict', name: "Sheoldred's Edict", types: ['instant'], manaCost: '1B',
            text: 'Choose one — • Each opponent sacrifices a nontoken creature of their choice. • Each opponent sacrifices a creature token of their choice. • Each opponent sacrifices a planeswalker of their choice.',
            optionalCosts: {
                min: 1, max: 1,
                options: {
                    nontoken: { cost: '0', name: 'Each opponent sacrifices a nontoken creature' },
                    token: { cost: '0', name: 'Each opponent sacrifices a creature token' },
                    planeswalker: { cost: '0', name: 'Each opponent sacrifices a planeswalker' },
                },
            },
            resolveEffect: (state, instance, controllerId, _targets) => {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
