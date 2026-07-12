/** Bespoke hooks for deathrite_shaman — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { addFloatingMana, gainLife, postChoice } from '../../utils.js';
import { modifyCounter } from '../../writes.js';
import { exileGraveyardCard, graveyardCardTarget } from '../shared/builders.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                attune: {
                    name: 'Deathrite Shaman: exile a land from a graveyard, add one mana of any color',
                    tapCost: true,
                    validateTargets: (state, targets) => graveyardCardTarget(state, targets, b => b.types.includes('land'), 'land'),
                    resolveEffect: (state, instance, controllerId, targets) => [
                        ...exileGraveyardCard(state, targets[0]!),
                        ...postChoice(state, choiceTemplateId('deathrite_shaman', 'anycolor'), controllerId, {}, instance.id),
                    ],
                },
                drain: {
                    name: 'Deathrite Shaman: exile an instant/sorcery, each opponent loses 2 life',
                    manaCost: 'B', tapCost: true,
                    validateTargets: (state, targets) => graveyardCardTarget(state, targets,
                        b => b.types.includes('instant') || b.types.includes('sorcery'), 'instant or sorcery'),
                    resolveEffect: (state, _i, controllerId, targets) => [
                        ...exileGraveyardCard(state, targets[0]!),
                        ...state.players.filter(p => p !== controllerId).map(p =>
                            modifyCounter({ counterId: 'health', playerId: p, operation: 'add', value: -2 })),
                    ],
                },
                feast: {
                    name: 'Deathrite Shaman: exile a creature card, gain 2 life',
                    manaCost: 'G', tapCost: true,
                    validateTargets: (state, targets) => graveyardCardTarget(state, targets, b => b.types.includes('creature'), 'creature'),
                    resolveEffect: (state, _i, controllerId, targets) => [
                        ...exileGraveyardCard(state, targets[0]!),
                        ...gainLife(state, controllerId, 2),
                    ],
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                anycolor: {
                    name: 'Deathrite Shaman: add one mana of any color',
                    validateAnswer: (_state, _choice, answer) => {
                        const c = (answer as { color?: unknown })?.color;
                        return typeof c === 'string' && c.length === 1 && 'WUBRG'.includes(c)
                            ? true : 'Answer must be { color: W|U|B|R|G }.';
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        addFloatingMana(chooserId, (answer as { color: string }).color),
                    ],
                },
            };
