import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent, mintCreatureTokens } from '../../utils.js';

export const pest_infestation = {
            id: 'pest_infestation', name: 'Pest Infestation', types: ['sorcery'], manaCost: 'XXG',
            text: 'Destroy up to X target artifacts and/or enchantments. Create twice X 1/1 black and green Pest creature tokens with "When this token dies, you gain 1 life."',
            independentTargets: true, // CR 608.2b/c — survivors are still destroyed; the Pests still come
            targetArity: { max: 'x' }, // "up to X targets" — client composes the multi-target cast
            validateTargets: (state, targets, _casterId, _card) => {
                // "Up to X": X isn't visible to the cast-time guard (it rides
                // payload.x), so the guard validates TYPES and resolution
                // enforces the count (targets.slice(0, x)).
                for (const t of targets) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                    if (!b.types.includes('artifact') && !b.types.includes('enchantment')) {
                        return `'${(loc.entity as MtgCardInstance).name}' is not an artifact or enchantment.`;
                    }
                }
                return true;
            },
            resolveEffect: (state, instance, controllerId, targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                return [
                    ...targets.slice(0, Math.max(x, 0)).flatMap(t => destroyPermanent(state, t)),
                    ...(x > 0 ? mintCreatureTokens(state, 'pest_token', controllerId, 2 * x) : []),
                ];
            },
        } satisfies MtgCardDef;
