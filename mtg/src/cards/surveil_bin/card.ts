import { concealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { enumerateIdSubsets } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Surveil N (shared, Pattern A) — the scry shape with a graveyard arm:
         * params `n`; answer partitions the top n into `{bin, top}` (top in
         * chosen order, top[0] topmost). Clients: Master of Death, Twilight
         * Diviner (surveil 2), Dragon's Rage Channeler (N=1), and Kaito (whose
         * lifted choice DELEGATES to this def's validateAnswer/resolveChoice,
         * appending its draw rider — see patterns.md, surveil). The `surveil`
         * template remains the dedicated surveil-1 (N=1) boolean form; this
         * `surveil_bin` is the surveil-2+ (N>=2) partition form.
         */
export const surveil_bin = {
            id: 'surveil_bin', name: 'Surveil: bin some, order the rest on top', types: ['choice'],
            validateAnswer: (state, choice, answer, chooserId) => {
                const a = answer as { bin?: unknown; top?: unknown };
                const actual = choice.counters!.n as number;
                const seen = (state.fields.deck[chooserId] || []).slice(0, actual).map(c => c.id);
                const bin = Array.isArray(a.bin) ? a.bin as string[] : null;
                const top = Array.isArray(a.top) ? a.top as string[] : null;
                if (!bin || !top || [...bin, ...top].sort().join() !== [...seen].sort().join()) {
                    return `Answer must be { bin: [...], top: [...] } — a partition of the top ${actual} card ids.`;
                }
                return true;
            },
            // `{bin: [...], top: [...]}` partitions the surveilled top-n — an id-array
            // pair the generic soup never brews. Enumerate: each subset goes to the
            // graveyard bin, its complement stays on top (index order); the client
            // composes the top ordering.
            enumerateAnswers: (state, choice, chooserId) => {
                const n = choice.counters!.n as number;
                const seen = (state.fields.deck[chooserId] || []).slice(0, n).map(c => c.id);
                const out: unknown[] = [];
                for (const bin of enumerateIdSubsets(seen, 0, seen.length)) {
                    const binned = new Set(bin);
                    out.push({ bin, top: seen.filter(id => !binned.has(id)) });
                    if (out.length >= 50) break;
                }
                return out;
            },
            resolveChoice: (state, _choice, answer, chooserId) => {
                const a = answer as { bin: string[]; top: string[] };
                return [
                    ...a.bin.map(id => moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: chooserId })),
                    ...a.top.slice().reverse().map(id => moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId, index: 0 })),
                    // Retract the surveil-time reveal for everything — `bin` is
                    // moot (graveyard is public) but `top` stays on the (private)
                    // library, and an un-concealed reveal there is a standing leak.
                    ...(a.bin.length || a.top.length ? [concealEntity({ entityIds: [...a.bin, ...a.top] })] : []),
                ];
            },
        } satisfies MtgCardDef;
