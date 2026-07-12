/** Bespoke hooks for time_spiral — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

            // "Exile Time Spiral." — the terminal zone override. This MUST be a
            // resolveSpell (the executor that decides where the card goes after
            // its effect), NOT a stackDestination counter written in
            // resolveEffect: RESOLVE_TOP_OF_STACK computes the terminal zone from
            // the card's counters BEFORE resolveEffect's writes apply, so a
            // resolveEffect-time stackDestination set is stale and the spell
            // would still fall to the graveyard.
export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (_state, instance, controllerId, _t) => [
                moveEntity({ entityId: instance.id, toField: 'exile', toPlayerId: controllerId }),
            ];

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _t) => [
                ...state.players.flatMap(pid => [
                    ...[...(state.fields.hand[pid] || []), ...(state.fields.graveyard[pid] || [])].map(c =>
                        moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: pid })),
                    shuffleFieldAction({ field: 'deck', playerId: pid }),
                    { type: 'DRAW_CARD', payload: { playerId: pid, count: 7 } } as GameAction,
                ]),
                ...((state.fields.battlefield[controllerId] || []).some(c => currentTypes(state, c).includes('land') && c.counters?.tapped)
                    ? postChoice(state, choiceTemplateId('time_spiral', 'unwind'), controllerId, {}, instance.id)
                    : []),
            ];

export const choices: NonNullable<MtgCardDef['choices']> = {
                unwind: {
                    name: 'Time Spiral: untap up to six lands (or decline)',
                    validateAnswer: (state, _choice, answer, _chooserId) => {
                        const lands = (answer as { lands?: unknown })?.lands;
                        if (lands === null || lands === undefined) return true;
                        if (!Array.isArray(lands) || lands.some(l => typeof l !== 'string')
                            || lands.length > 6 || new Set(lands).size !== lands.length) {
                            return 'Answer must be { lands: [up to six land ids] } or { lands: null }.';
                        }
                        for (const id of lands as string[]) {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
                            if (!loc || loc.fieldName !== 'battlefield'
                                || !currentTypes(state, loc.entity as MtgCardInstance).includes('land')) {
                                return `'${id}' is not a land on the battlefield.`;
                            }
                        }
                        return true;
                    },
                    resolveChoice: (_state, _choice, answer) =>
                        ((answer as { lands?: string[] | null }).lands ?? []).map(id =>
                            modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: false })),
                },
            };
