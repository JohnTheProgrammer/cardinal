import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance } from '../../types.js';
import { enterBattlefield, mintCreatureTokens } from '../../utils.js';

export const mutagen_man = {
            id: 'mutagen_man', name: 'Mutagen Man, Living Ooze', types: ['creature'], manaCost: 'XGG',
            text: 'Trample\nActivated abilities of artifact tokens you control cost {1} less to activate.\nWhen Mutagen Man enters, create X Mutagen tokens. (They\'re artifacts with "{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery.")',
            supertypes: ['Legendary'], subtypes: ['Ooze', 'Mutant'], colors: ['G'], power: 2, toughness: 3, trample: true,
            // Scoped ability cost reduction — artifact TOKENS only. No floor
            // clause (abilityCostFloor unset), so a {1} token ability drops to {0}.
            reduceAbilityCostFor: (state, source) =>
                (getCardBehavior(getMtgDsl(), source).types.includes('artifact') && (source as MtgCardInstance).isToken === true) ? 1 : 0,
            // "Create X Mutagen tokens" at entry (X = the announced X, the Walking
            // Ballista resolveSpell shape reading counters.x).
            resolveSpell: (state, instance, controllerId) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(x > 0 ? mintCreatureTokens(state, 'mutagen_token', controllerId, x) : []),
                ];
            },
        } satisfies MtgCardDef;
