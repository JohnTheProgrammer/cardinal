import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, enumerateIdSubsets, isCreatureNow, mintEmblem, postLibrarySearch, registerModifier } from '../../utils.js';

/**
         * Nissa, Who Shakes the World — {3}{G}{G} Legendary Planeswalker, loyalty 5.
         *   Static: "Whenever you tap a Forest for mana, add an additional {G}" —
         *     the NEW `manaProductionBonus` seam applied by ACTIVATE_MANA_ABILITY.
         *   +1: three +1/+1 counters on up to one target NONCREATURE land you
         *     control, untap it, and PERMANENTLY animate it into a 0/0 Elemental
         *     with vigilance + haste that's still a land (the Tezzeret-emblem
         *     three-counters-then-roboticize shape; animation is layer-'7b',
         *     NOT until-EOT, so it's a lasting man-land).
         *   −8: the indestructible-lands emblem + put ANY NUMBER of Forest cards
         *     from your library onto the battlefield tapped, then shuffle.
         */
export const nissa_who_shakes_the_world = {
            id: 'nissa_who_shakes_the_world', name: 'Nissa, Who Shakes the World', types: ['planeswalker'], manaCost: '3GG',
            text: 'Whenever you tap a Forest for mana, add an additional {G}.\n+1: Put three +1/+1 counters on up to one target noncreature land you control. Untap it. It becomes a 0/0 Elemental creature with vigilance and haste that\'s still a land.\n−8: You get an emblem with "Lands you control have indestructible." Search your library for any number of Forest cards, put them onto the battlefield tapped, then shuffle.',
            supertypes: ['Legendary'], subtypes: ['Nissa'], loyalty: 5, colors: ['G'],
            manaProductionBonus: { whenSubtype: 'Forest', add: 'G' },
            abilities: {
                terra: {
                    name: 'Nissa +1: animate a noncreature land you control (3 counters, untap, 0/0 Elemental)',
                    loyaltyCost: 1,
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length === 0) return true; // "up to one"
                        if (targets.length !== 1) return 'Target up to one noncreature land you control.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== casterId) return `'${targets[0]}' is not a permanent you control.`;
                        const perm = loc.entity as MtgCardInstance;
                        if (!getCardBehavior(getMtgDsl(), perm).types.includes('land')) return `'${perm.name}' is not a land.`;
                        if (isCreatureNow(state, perm)) return `'${perm.name}' is already a creature.`;
                        return true;
                    },
                    resolveEffect: (state, _instance, _controllerId, targets) => {
                        const t = targets[0];
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 3 }),
                            modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: false }),
                            ...registerModifier(state, { key: 'terra_shift', sourceTemplateId: 'nissa_who_shakes_the_world', sourceInstanceId: t, targetId: t }),
                        ];
                    },
                },
                cataclysm: {
                    name: 'Nissa −8: indestructible-lands emblem + fetch any number of Forests tapped',
                    loyaltyCost: -8,
                    resolveEffect: (state, instance, controllerId, _targets) => [
                        ...mintEmblem(state, controllerId, 'nissa_emblem'),
                        ...postLibrarySearch(state, choiceTemplateId('nissa_who_shakes_the_world', 'fetch_forests'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                    ],
                },
            },
            choices: {
                fetch_forests: {
                    name: 'Nissa −8: put any number of Forest cards from your library onto the battlefield tapped',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const cards = (answer as { cards?: unknown })?.cards;
                        if (!Array.isArray(cards) || cards.some(c => typeof c !== 'string')) return 'Answer must be { cards: string[] } — Forest card ids from your library.';
                        if (new Set(cards).size !== cards.length) return 'Duplicate card ids.';
                        const deck = state.fields.deck[chooserId] || [];
                        for (const id of cards as string[]) {
                            const card = deck.find(c => c.id === id);
                            if (!card) return `'${id}' is not in your library.`;
                            if (!(getCardBehavior(getMtgDsl(), card).subtypes ?? []).includes('Forest')) return `'${card.name}' is not a Forest card.`;
                        }
                        return true;
                    },
                    // `{cards: [any number of Forest library ids]}` — an id-array the
                    // generic soup never brews (not even the empty selection). The
                    // library is revealed to the searcher (postLibrarySearch), so
                    // enumerate a bounded slice of subsets of the Forest cards.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const forests = (state.fields.deck[chooserId] || [])
                            .filter(c => (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Forest'))
                            .map(c => c.id);
                        return enumerateIdSubsets(forests, 0, forests.length).map(cards => ({ cards }));
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const cards = (answer as { cards: string[] }).cards;
                        const deck = state.fields.deck[chooserId] || [];
                        const actions: GameAction[] = [];
                        for (const id of cards) {
                            const card = deck.find(c => c.id === id);
                            if (!card) continue;
                            actions.push(...enterBattlefield(state, card, chooserId));
                            actions.push(modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true }));
                        }
                        // The searcher saw the whole library — conceal what stays and shuffle.
                        const concealIds = deck.map(c => c.id).filter(id => !cards.includes(id));
                        if (concealIds.length > 0) actions.push(concealEntity({ entityIds: concealIds }));
                        actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId }));
                        return actions;
                    },
                },
            },
            modifiers: {
                terra_shift: {
                    layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    modifySubtypes: (subtypes) => subtypes.includes('Elemental') ? subtypes : [...subtypes, 'Elemental'],
                    calculatePower: () => 0,
                    calculateToughness: () => 0,
                    grantKeywords: ['vigilance', 'haste'],
                },
            },
        } satisfies MtgCardDef;
