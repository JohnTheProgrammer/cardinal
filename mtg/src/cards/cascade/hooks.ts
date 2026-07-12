/** Bespoke hooks for cascade — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, modifyEntityCounter, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

            // Authored enumeration (batch-5 pool sweep): 'cast' is not a
            // soup-brewable boolean key — latent-unanswerable until here.
export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (_state, choice) =>
                choice.counters?.hit ? [{ cast: true }, { cast: false }] : [{ cast: false }];

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (_state, choice, answer) => {
                const c = (answer as { cast?: unknown })?.cast;
                if (typeof c !== 'boolean') return 'Answer must be { cast: boolean }.';
                if (c && !choice.counters?.hit) return 'Cascade exiled no castable card — you must decline.';
                return true;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                const hit = choice.counters?.hit as string | undefined;
                const casting = (answer as { cast: boolean }).cast && hit;
                const actions: GameAction[] = [];
                const bottomed: string[] = [];
                for (const id of ids) {
                    if (!(state.fields.exile[chooserId] || []).some(c => c.id === id)) continue;
                    if (casting && id === hit) {
                        actions.push(
                            modifyEntityCounter({ entityId: id, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                            modifyEntityCounter({ entityId: id, counterKey: 'grantedCastMethod', operation: 'set', value: 'granted' }),
                            modifyEntityCounter({ entityId: id, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                            modifyEntityCounter({ entityId: id, counterKey: 'impulsePlayableBy', operation: 'set', value: chooserId }),
                        );
                    } else {
                        actions.push(moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId }));
                        bottomed.push(id);
                    }
                }
                if (bottomed.length > 1) actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId, entityIds: bottomed }));
                // Retract the cast-time reveal for the whole exiled set — the cast
                // hit is moot (exile is public) but bottomed cards go back to the
                // (private) library, and an un-concealed reveal there is a
                // standing leak (the caster would keep seeing their own library
                // forever after a cascade).
                if (ids.length) actions.push(concealEntity({ entityIds: ids }));
                return actions;
            };
