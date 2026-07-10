import { modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';

export const grim_monolith = {
            id: 'grim_monolith', name: 'Grim Monolith', types: ['artifact'], manaCost: '2',
            producesMana: 'CCC', skipsUntap: true,
            text: "Grim Monolith doesn't untap during your untap step. {T}: Add {C}{C}{C}. {4}: Untap Grim Monolith.",
            abilities: {
                untap: {
                    name: 'Grim Monolith: untap', text: '{4}: Untap Grim Monolith.', manaCost: '4',
                    resolveEffect: (_state, instance, _controller, _targets) => [
                        modifyEntityCounter({ entityId: instance.counters!.source as string, counterKey: 'tapped', operation: 'set', value: false }),
                    ],
                },
            },
        } satisfies MtgCardDef;
