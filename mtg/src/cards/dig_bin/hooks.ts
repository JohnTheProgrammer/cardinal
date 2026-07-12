/** Bespoke hooks for dig_bin — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { digMatches } from '../shared/builders.js';

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
                const c = (answer as { card?: unknown })?.card;
                if (c === null || c === undefined) return true; // decline — "you may"
                if (typeof c !== 'string') return 'Answer must be { card } or { card: null }.';
                const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                if (!ids.includes(c)) return `'${c}' was not among the revealed cards.`;
                const card = (state.fields.deck[chooserId] || []).find(x => x.id === c);
                if (!card) return `'${c}' is no longer in your library.`;
                return digMatches(state, card, choice.counters!.filter as string)
                    ? true : `'${card.name}' does not match.`;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                const bonus = (choice.counters!.bonus as string) || '';
                const picked = (answer as { card?: string | null }).card || null;
                const actions: GameAction[] = [];
                for (const id of ids) {
                    const card = (state.fields.deck[chooserId] || []).find(x => x.id === id);
                    if (!card) continue;
                    if (id === picked) {
                        actions.push(moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId }));
                        if (bonus && getCardBehavior(getMtgDsl(), card).subtypes?.includes(bonus)) {
                            actions.push(...gainLife(state, chooserId, 2));
                        }
                    } else {
                        actions.push(moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: chooserId }));
                    }
                }
                // Retract the dig-time reveal for the whole revealed set — the
                // binned cards are moot (graveyard is public) but the picked one
                // moves to (private) hand, and an un-concealed reveal there is a
                // standing leak.
                if (ids.length) actions.push(concealEntity({ entityIds: ids }));
                return actions;
            };
