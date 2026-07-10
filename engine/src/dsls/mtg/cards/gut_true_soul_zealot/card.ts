import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Gut, True Soul Zealot — {2}{R} legendary 2/2. Whenever you attack you
         *  MAY sacrifice another creature or an artifact; if you do, make a 4/1
         *  menace Skeleton tapped and attacking (the Adeline seam). "Choose a
         *  Background" is deckbuilding flavor — text-only. */
export const gut_true_soul_zealot = {
            id: 'gut_true_soul_zealot', name: 'Gut, True Soul Zealot', types: ['creature'], manaCost: '2R',
            text: "Whenever you attack, you may sacrifice another creature or an artifact. If you do, create a 4/1 black Skeleton creature token with menace that's tapped and attacking.\nChoose a Background",
            supertypes: ['Legendary'], subtypes: ['Goblin', 'Shaman'], power: 2, toughness: 2,
            triggers: {
                raid: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        // Only offer the optional sacrifice when there's a legal
                        // one (another creature, or an artifact) — else the 'may'
                        // has no arm worth a prompt.
                        const eligible = (state.fields.battlefield[controller] || []).some(c =>
                            c.id !== self.id && (isCreatureNow(state, c) || getCardBehavior(getMtgDsl(), c).types.includes('artifact')));
                        if (!eligible) return [];
                        return postChoice(state, choiceTemplateId('gut_true_soul_zealot', 'raid'), controller, { source: self.id }, self.id);
                    },
                },
            },
            choices: {
                raid: {
                    name: 'Gut: sacrifice another creature or an artifact to create a 4/1 menace Skeleton tapped and attacking?',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = answer as { sacrifice?: unknown; decline?: unknown };
                        if (a.decline === true) return true;
                        if (typeof a.sacrifice !== 'string') return 'Answer must be { sacrifice: <id> } or { decline: true }.';
                        const gutId = choice.counters!.source as string;
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === a.sacrifice);
                        if (!perm) return `'${a.sacrifice}' is not a permanent you control.`;
                        if (perm.id === gutId) return 'You must sacrifice ANOTHER creature (or an artifact).';
                        if (!isCreatureNow(state, perm) && !getCardBehavior(getMtgDsl(), perm).types.includes('artifact')) {
                            return `'${perm.name}' is not a creature or an artifact.`;
                        }
                        return true;
                    },
                    enumerateAnswers: (state, choice) => {
                        const gutId = choice.counters!.source as string;
                        const chooserId = choice.counters!.chooser as string;
                        const eligible = (state.fields.battlefield[chooserId] || []).filter(c =>
                            c.id !== gutId && (isCreatureNow(state, c) || getCardBehavior(getMtgDsl(), c).types.includes('artifact')));
                        return [{ decline: true }, ...eligible.map(c => ({ sacrifice: c.id }))];
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const a = answer as { sacrifice?: string; decline?: boolean };
                        if (a.decline === true || !a.sacrifice) return [];
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === a.sacrifice);
                        if (!perm) return [];
                        const sac = isCreatureNow(state, perm)
                            ? { type: 'CREATURE_DIED', payload: { entityId: perm.id, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } }
                            : moveEntity({ entityId: perm.id, toField: 'graveyard', toPlayerId: (perm.owner as string | undefined) ?? chooserId });
                        return [
                            sac,
                            ...mintCreatureTokens(state, 'skeleton_token', chooserId, 1, {
                                enterCounters: { tapped: true, attacking: true, attackTarget: '' },
                            }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
