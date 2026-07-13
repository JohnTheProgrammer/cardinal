/** Bespoke hooks for cascade — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, modifyEntityCounter, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { moveEntity } from '../../writes.js';
import { cardColors, enumerateWindowCasts, targetingRestrictionError, windowCastActions } from '../../utils.js';

            // Authored enumeration (batch-5 pool sweep): 'cast' is not a
            // soup-brewable boolean key — latent-unanswerable until here.
export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, choice, chooserId) => {
                const hit = choice.counters?.hit as string | undefined;
                if (!hit) return [{ cast: false }];
                // Cast shapes carry targets (a cascaded removal spell aims in
                // the window — the strict CR 702.85a cast-now-or-never).
                return [{ cast: false }, ...enumerateWindowCasts(state, chooserId, [hit])
                    .map((sh: Record<string, unknown>) => ({ cast: true, ...(sh.targets !== undefined ? { targets: sh.targets } : {}) }))];
            };

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
                const a = answer as { cast?: unknown; targets?: unknown };
                if (typeof a?.cast !== 'boolean') return 'Answer must be { cast: boolean, targets?: string[] }.';
                const hit = choice.counters?.hit as string | undefined;
                if (a.cast && !hit) return 'Cascade exiled no castable card — you must decline.';
                if (!a.cast) return true;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, hit!);
                if (!loc || loc.fieldName !== 'exile') return 'The cascaded card is no longer in exile.';
                const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                const targets = (a.targets ?? []) as string[];
                if (!Array.isArray(targets) || targets.some(t => typeof t !== 'string')) return 'targets must be string[].';
                if (b.targetArity) {
                    const { min, max } = b.targetArity;
                    if (min !== undefined && targets.length < min) return `Requires at least ${min} target(s).`;
                    if (typeof max === 'number' && targets.length > max) return `Takes at most ${max} target(s).`;
                }
                if (b.validateTargets) {
                    const r = b.validateTargets(state, targets, chooserId, { id: hit! });
                    if (r !== true) return r;
                    const restricted = targetingRestrictionError(state, targets, chooserId, cardColors(b), b.types);
                    if (restricted) return restricted;
                }
                return true;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                const hit = choice.counters?.hit as string | undefined;
                const a = answer as { cast: boolean; targets?: string[] };
                const casting = a.cast && hit;
                const actions: GameAction[] = [];
                const bottomed: string[] = [];
                for (const id of ids) {
                    if (!(state.fields.exile[chooserId] || []).some(c => c.id === id)) continue;
                    if (casting && id === hit) {
                        // STRICT (CR 702.85a): the cast happens as cascade
                        // resolves, or not at all — the during-resolution
                        // window, targets riding the answer. Declining leaves
                        // the hit to be bottomed with the rest; there is no
                        // lingering cast-it-later permission.
                        actions.push(...windowCastActions(state, chooserId, id, { targets: a.targets ?? [] }));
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
