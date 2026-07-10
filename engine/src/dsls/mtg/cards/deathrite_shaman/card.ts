import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { addFloatingMana, gainLife, postChoice } from '../../utils.js';
import { modifyCounter } from '../../writes.js';
import { exileGraveyardCard, graveyardCardTarget } from '../shared/builders.js';

/** Deathrite Shaman — its FIRST ability targets a graveyard card, so
         *  per CR 605.1a it is NOT a mana ability: all three abilities use the
         *  stack (ACTIVATE_ABILITY) and resolve. "Add one mana of any color"
         *  is a resolution-time color pick (the shared `attune` inline-choice
         *  shape, from The Legend of Roku). Graveyard targeting reuses the
         *  reanimation validator shape (graveyardCardTarget); enumTargetUniverse
         *  now includes graveyard cards, so these targets ARE enumerated (as are
         *  reanimation spells' and Agatha's Soul Cauldron's). */
export const deathrite_shaman = {
            id: 'deathrite_shaman', name: 'Deathrite Shaman', types: ['creature'], manaCost: '(BG)',
            text: '{T}: Exile target land card from a graveyard. Add one mana of any color.\n{B}, {T}: Exile target instant or sorcery card from a graveyard. Each opponent loses 2 life.\n{G}, {T}: Exile target creature card from a graveyard. You gain 2 life.',
            colors: ['B', 'G'], subtypes: ['Elf', 'Shaman'], power: 1, toughness: 2,
            abilities: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
