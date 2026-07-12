/** Bespoke hooks for toxic_deluge — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addModifier, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, _targets) => {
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
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                deluge_shrink: {
                    calculatePower: (base, _state, _target, effect) => base - ((effect?.counters?.x as number | undefined) ?? 0),
                    calculateToughness: (base, _state, _target, effect) => base - ((effect?.counters?.x as number | undefined) ?? 0),
                    untilEndOfTurn: true,
                },
            };
