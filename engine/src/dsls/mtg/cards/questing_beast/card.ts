import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

/** Questing Beast — a keyword bundle + the power-gated block restriction
         *  (cantBeBlockedByPowerLE) + a combat-damage rider that also hits a
         *  planeswalker the damaged opponent controls. The "damage can't be
         *  prevented" clauses are vacuous in this pool (no prevention sources
         *  target combat damage / planeswalkers) and are left as text only. */
export const questing_beast = {
            id: 'questing_beast', name: 'Questing Beast', types: ['creature'], manaCost: '2GG',
            text: "Vigilance, deathtouch, haste\nQuesting Beast can't be blocked by creatures with power 2 or less.\nCombat damage that would be dealt by creatures you control can't be prevented.\nWhenever Questing Beast deals combat damage to an opponent, it deals that much damage to target planeswalker that player controls.",
            supertypes: ['Legendary'], subtypes: ['Beast'], power: 4, toughness: 4,
            vigilance: true, deathtouch: true, haste: true,
            cantBeBlockedByPowerLE: 2,
            triggers: {
                quest: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const p = action.payload as { targetId: string; amount: number; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || p.targetId === controller) return [];
                        // Only fire if the damaged opponent controls a planeswalker.
                        const pws = (state.fields.battlefield[p.targetId] || []).filter(c => currentTypes(state, c).includes('planeswalker'));
                        if (pws.length === 0) return [];
                        return postChoice(state, choiceTemplateId('questing_beast', 'strike'), controller,
                            { source: self.id, amount: p.amount, victim: p.targetId }, index);
                    },
                },
            },
            choices: {
                strike: {
                    name: 'Questing Beast: deal that much damage to a planeswalker the player controls',
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: (state, choice) =>
                        (state.fields.battlefield[choice.counters?.victim as string] || []).map(c => ({ target: c.id })),
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <planeswalker id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== choice.counters!.victim) {
                            return `'${t}' is not a planeswalker that player controls.`;
                        }
                        return currentTypes(state, loc.entity as MtgCardInstance).includes('planeswalker')
                            ? true : `'${t}' is not a planeswalker.`;
                    },
                    resolveChoice: (_state, choice, answer, _chooser) => [
                        { type: 'DAMAGE_TARGET', payload: {
                            targetId: (answer as { target: string }).target,
                            amount: choice.counters!.amount as number,
                            sourceId: choice.counters!.source,
                        } },
                    ],
                },
            },
        } satisfies MtgCardDef;
