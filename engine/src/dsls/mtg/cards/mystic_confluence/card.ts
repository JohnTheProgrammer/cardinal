import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenModeTargets, chosenModes, isCreatureNow, postPayOrCounter, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Mystic Confluence — {3}{U}{U} Instant: "Choose three. You may choose
         * the same mode more than once. • Counter target spell unless its
         * controller pays {3}. • Return target creature to its owner's hand. •
         * Draw a card." First client of the repeated-modal seam (`modal` +
         * `validateModal`): the three picks ride index-parallel `modes`/
         * `modeTargets`. Sibling draws would collide on the top card, so the
         * `draw` picks are aggregated into ONE counted DRAW_CARD; counters and
         * bounces run per-selection (distinct targets, no collision).
         */
export const mystic_confluence = {
            id: 'mystic_confluence', name: 'Mystic Confluence', types: ['instant'], manaCost: '3UU',
            text: 'Choose three. You may choose the same mode more than once.\n• Counter target spell unless its controller pays {3}.\n• Return target creature to its owner\'s hand.\n• Draw a card.',
            modal: {
                count: 3,
                options: {
                    counter: { name: 'Counter target spell unless its controller pays {3}', targeted: true },
                    bounce: { name: "Return target creature to its owner's hand", targeted: true },
                    draw: { name: 'Draw a card' },
                },
            },
            validateModal: (state, _card, casterId, modes, modeTargets) => {
                for (let i = 0; i < modes.length; i++) {
                    const t = modeTargets[i];
                    if (modes[i] === 'counter') {
                        const spell = t ? state.fields.stack.find(c => c.id === t) : undefined;
                        if (!spell) return `Counter mode: '${t}' is not a spell on the stack.`;
                        if (getCardBehavior(getMtgDsl(), spell).types.includes('ability')) {
                            return `Counter mode: '${spell.name}' is an ability, not a spell.`;
                        }
                    } else if (modes[i] === 'bounce') {
                        const r = targetCreature('target creature')(state, t ? [t] : [], casterId);
                        if (r !== true) return `Bounce mode: ${r}`;
                    }
                }
                return true;
            },
            // Flat union check (drives protection/ward/fizzle): each target is a
            // stack spell or a battlefield creature.
            validateTargets: (state, targets) => {
                for (const t of targets) {
                    const onStack = state.fields.stack.some(c => c.id === t);
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    const creature = loc?.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance);
                    if (!onStack && !creature) return `'${t}' is not a legal target.`;
                }
                return true;
            },
            resolveEffect: (state, instance, controllerId) => {
                const modes = chosenModes(instance);
                const mt = chosenModeTargets(instance);
                const actions: GameAction[] = [];
                // Printed mode order: counters, then bounces, then the draw.
                for (let i = 0; i < modes.length; i++) {
                    if (modes[i] !== 'counter') continue;
                    const spell = mt[i] ? state.fields.stack.find(c => c.id === mt[i]) : undefined;
                    if (spell) actions.push(...postPayOrCounter(state, spell, 3));
                }
                for (let i = 0; i < modes.length; i++) {
                    if (modes[i] !== 'bounce') continue;
                    const loc = mt[i] ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, mt[i]!) : null;
                    if (loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)) {
                        actions.push(moveEntity({ entityId: mt[i]!, toField: 'hand', toPlayerId: ((loc.entity as MtgCardInstance).owner as string | undefined) ?? loc.playerId! }));
                    }
                }
                const draws = modes.filter(m => m === 'draw').length;
                if (draws > 0) actions.push({ type: 'DRAW_CARD', payload: { playerId: controllerId, count: draws } });
                return actions;
            },
        } satisfies MtgCardDef;
