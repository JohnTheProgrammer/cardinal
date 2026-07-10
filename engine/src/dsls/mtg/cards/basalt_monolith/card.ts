import { modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';

/** Both monoliths: skipsUntap def data + a self-untap activated
         *  ability — the untap resolves through the stack (it is NOT a mana
         *  ability: it doesn't produce mana, CR 605.1a). */
export const basalt_monolith = {
            id: 'basalt_monolith', name: 'Basalt Monolith', types: ['artifact'], manaCost: '3',
            producesMana: 'CCC', skipsUntap: true,
            text: "Basalt Monolith doesn't untap during your untap step. {T}: Add {C}{C}{C}. {3}: Untap Basalt Monolith.",
            abilities: {
                untap: {
                    name: 'Basalt Monolith: untap', text: '{3}: Untap Basalt Monolith.', manaCost: '3',
                    resolveEffect: (_state, instance, _controller, _targets) => [
                        modifyEntityCounter({ entityId: instance.counters!.source as string, counterKey: 'tapped', operation: 'set', value: false }),
                    ],
                },
            },
        } satisfies MtgCardDef;
