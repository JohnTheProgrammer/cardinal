import { concealEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { digMatches } from '../shared/builders.js';

/** Shared "reveal top N, may take one matching a filter to hand, rest
         *  to graveyard" dig (Satyr Wayfinder, Town Greeter, Malevolent Rumble).
         *  counters: ids (the revealed top-N ids, comma-joined), filter
         *  ('land'|'permanent'|…, see digMatches), bonus (a subtype whose take
         *  gains 2 life — Town Greeter; '' for none). */
export const dig_bin = {
            id: 'dig_bin', name: 'Dig: take one to hand, bin the rest', types: ['choice'],
            validateAnswer: (state, choice, answer, chooserId) => {
                const c = (answer as { card?: unknown })?.card;
                if (c === null || c === undefined) return true; // decline — "you may"
                if (typeof c !== 'string') return 'Answer must be { card } or { card: null }.';
                const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                if (!ids.includes(c)) return `'${c}' was not among the revealed cards.`;
                const card = (state.fields.deck[chooserId] || []).find(x => x.id === c);
                if (!card) return `'${c}' is no longer in your library.`;
                return digMatches(state, card, choice.counters!.filter as string)
                    ? true : `'${card.name}' does not match.`;
            },
            resolveChoice: (state, choice, answer, chooserId) => {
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
            },
        } satisfies MtgCardDef;
