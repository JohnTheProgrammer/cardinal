import { addModifier, getCardBehavior } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

/** Toxic Deluge — "pay X life" additional cost + the first
         *  Effect.counters client: ONE -X/-X modifier per creature, each
         *  carrying its magnitude (all ids from a single seq read — the
         *  simultaneity law). */
export const toxic_deluge = {
            id: 'toxic_deluge', name: 'Toxic Deluge', types: ['sorcery'], manaCost: '2B',
            text: 'As an additional cost to cast this spell, pay X life. All creatures get -X/-X until end of turn.',
            additionalCost: { life: 'X' },
            resolveEffect: (state, instance, _c, _targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                if (x === 0) return [];
                const creatures = state.players.flatMap(pid =>
                    (state.fields.battlefield[pid] || [])
                        .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')));
                const { base: seq, bump } = mintFromSeq(state, creatures.length);
                return [bump, ...creatures.map((c, i) => addModifier({ modifier: {
                    instanceId: `deluge_${c.id}_${seq + i}`,
                    sourceInstanceId: instance.id, sourceTemplateId: 'toxic_deluge',
                    modifierKey: 'deluge_shrink', layer: 0, targetId: c.id,
                    counters: { x },
                } }))];
            },
            modifiers: {
                deluge_shrink: {
                    calculatePower: (base, _state, _target, effect) => base - ((effect?.counters?.x as number | undefined) ?? 0),
                    calculateToughness: (base, _state, _target, effect) => base - ((effect?.counters?.x as number | undefined) ?? 0),
                    untilEndOfTurn: true,
                },
            },
        } satisfies MtgCardDef;
