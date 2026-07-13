// Shared land-card factories — the parameterized shapes many nonbasic lands
// share (fetchlands, duals, shocks, fastlands, surveil lands, verges, triomes,
// horizon lands). Extracted from cards.ts so each land card can be a thin
// wrapper over the factory that builds it. Pure DSL data + the shared choice
// templates (fetch_land_search, shockland_entry, surveil).

import { MtgCardDef, MtgCounters, MtgFields, MtgEntityDef } from '../../types.js';
import { findEntity, getCardBehavior, revealEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { postLibrarySearch, expireSourceNotOnBattlefield, postChoice, registerModifier, scryActions, scryChoiceDef } from '../../utils.js';

/** One fetchland def ("{T}, Pay 1 life, Sacrifice ~: Search your library for
 *  a[n] A or B card, put it onto the battlefield, then shuffle") — 10 duals +
 *  Prismatic Vista share the shape; the search rides the SHARED
 *  `fetch_land_search` choice template, parameterized by typed counters (the
 *  params-as-data middle path: one behavior, one template, no filter keys). */
export function fetchland(id: string, name: string, spec: { subtypes?: [string, string]; basicOnly?: boolean; life?: number }): MtgCardDef {
    const filterText = spec.basicOnly ? 'basic land' : `${spec.subtypes![0]} or ${spec.subtypes![1]}`;
    return {
        id, name, types: ['land'],
        text: `{T}, ${spec.life !== 0 ? 'Pay 1 life, ' : ''}Sacrifice ${name}: Search your library for a ${filterText} card, put it onto the battlefield, then shuffle.`,
        abilities: {
            fetch: {
                name: `${name}: fetch`, tapCost: true, sacrificeSourceCost: true,
                ...(spec.life !== 0 ? { costComponents: { life: 1 } } : {}),
                resolveEffect: (state, instance, controllerId, _targets) =>
                    postLibrarySearch(state, 'fetch_land_search', controllerId, {
                        ...(spec.subtypes ? { subtypes: JSON.stringify(spec.subtypes) } : {}),
                        ...(spec.basicOnly ? { basicOnly: true } : {}),
                        source: (instance.counters?.source as string | undefined) ?? instance.id,
                    }, instance.id),
            },
        },
    };
}

const BASIC_COLOR: Record<string, string> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };
const abilityKeyOf: Record<string, string> = { W: 'w', U: 'u', B: 'b', R: 'r', G: 'g' };

/** Untapped dual with two basic land types (the original duals — fetchable
 *  via those subtypes, one mana ability per type's color). */
export function dualLand(id: string, name: string, subtypes: [string, string], extra: Partial<MtgCardDef> = {}): MtgCardDef {
    const [c1, c2] = subtypes.map(st => BASIC_COLOR[st]!);
    return {
        id, name, types: ['land'], subtypes: [...subtypes],
        manaAbilities: { [abilityKeyOf[c1!]!]: { produces: c1! }, [abilityKeyOf[c2!]!]: { produces: c2! } },
        ...extra,
        text: `({T}: Add {${c1}} or {${c2}}.)${extra.text ?? ''}`,
    };
}

/** Shockland: a dual + the shared as-enters choice ("you may pay 2 life; if
 *  you don't, it enters tapped" — modeled as an entry trigger posting the
 *  shared `shockland_entry` choice; the pending-choice freeze makes the
 *  moment atomic in practice). */
export function shockland(id: string, name: string, subtypes: [string, string]): MtgCardDef {
    return dualLand(id, name, subtypes, {
        text: " / As this land enters, you may pay 2 life. If you don't, it enters tapped.",
        triggers: {
            shock: {
                on: 'PERMANENT_ENTERED',
                isExpired: expireSourceNotOnBattlefield,
                handle: (state, self, action, index) => {
                    if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                    const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                    if (!controller) return [];
                    return postChoice(state, 'shockland_entry', controller, { land: self.id }, index);
                },
            },
        },
    });
}

/** Fastland: a dual that enters tapped unless its controller has two or
 *  fewer OTHER lands (evaluated pre-entry — self is not yet on the field). */
export function fastland(id: string, name: string, subtypesColors: [string, string]): MtgCardDef {
    const [c1, c2] = subtypesColors;
    return {
        id, name, types: ['land'],
        text: `This land enters tapped unless you control two or fewer other lands. {T}: Add {${c1}} or {${c2}}.`,
        entersTappedIf: (state, controllerId) =>
            (state.fields.battlefield[controllerId] || [])
                .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('land')).length > 2,
        manaAbilities: { [abilityKeyOf[c1]!]: { produces: c1 }, [abilityKeyOf[c2]!]: { produces: c2 } },
    };
}

/** Surveil land: tapped dual with basic types + the shared entry surveil. */
export function surveilLand(id: string, name: string, subtypes: [string, string]): MtgCardDef {
    return dualLand(id, name, subtypes, {
        text: ' / This land enters tapped. / When this land enters, surveil 1.',
        entersTapped: true,
        triggers: {
            peek: {
                on: 'PERMANENT_ENTERED',
                isExpired: expireSourceNotOnBattlefield,
                handle: (state, self, action, index) => {
                    if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                    const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                    if (!controller) return [];
                    const top = (state.fields.deck[controller] || [])[0];
                    if (!top) return [];
                    return [
                        revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: 1, toPlayers: [controller] }),
                        // Name the surveilled card in the choice params (decision-
                        // information completeness — the guard asserts it is visible to
                        // the chooser; the reveal above is what makes it so).
                        ...postChoice(state, 'surveil', controller, { cardId: top.id }, index),
                    ];
                },
            },
        },
    });
}

/** Verge: two mana abilities, the SECOND legal only while controlling one of
 *  two basic types. No basic types of its own (not fetchable). */
export function vergeLand(id: string, name: string, main: string, cond: string, condSubtypes: [string, string]): MtgCardDef {
    return {
        id, name, types: ['land'],
        text: `{T}: Add {${main}}. {T}: Add {${cond}}. Activate only if you control a ${condSubtypes[0]} or a ${condSubtypes[1]}.`,
        manaAbilities: {
            [abilityKeyOf[main]!]: { produces: main },
            [abilityKeyOf[cond]!]: { produces: cond, onlyIfControlsSubtype: [...condSubtypes] },
        },
    };
}

/** Painland (Brushland / Llanowar Wastes cycle): {T}: Add {C} freely;
 *  {T}: Add one of two colors with "this land deals 1 damage to you" — the
 *  selfDamage mana-ability rider (Ancient Tomb's slot). Pure def data. */
export function painland(id: string, name: string, colors: [string, string]): MtgCardDef {
    const [c1, c2] = colors;
    return {
        id, name, types: ['land'],
        text: `{T}: Add {C}. {T}: Add {${c1}} or {${c2}}. This land deals 1 damage to you.`,
        manaAbilities: {
            c: { produces: 'C' },
            [abilityKeyOf[c1]!]: { produces: c1, selfDamage: 1 },
            [abilityKeyOf[c2]!]: { produces: c2, selfDamage: 1 },
        },
    };
}

/** Slowland (Deserted Beach cycle): dual that enters tapped unless its
 *  controller has two or more OTHER lands — fastland's pre-entry count,
 *  inverted. */
export function slowland(id: string, name: string, colors: [string, string]): MtgCardDef {
    const [c1, c2] = colors;
    return {
        id, name, types: ['land'],
        text: `This land enters tapped unless you control two or more other lands. {T}: Add {${c1}} or {${c2}}.`,
        entersTappedIf: (state, controllerId) =>
            (state.fields.battlefield[controllerId] || [])
                .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('land')).length < 2,
        manaAbilities: { [abilityKeyOf[c1]!]: { produces: c1 }, [abilityKeyOf[c2]!]: { produces: c2 } },
    };
}

/** Checkland (Glacial Fortress cycle): dual that enters tapped unless its
 *  controller has a land with one of two BASIC land types (pre-entry scan of
 *  battlefield behaviors' subtypes). */
export function checkland(id: string, name: string, colors: [string, string], checkTypes: [string, string]): MtgCardDef {
    const [c1, c2] = colors;
    return {
        id, name, types: ['land'],
        text: `This land enters tapped unless you control a ${checkTypes[0]} or a${checkTypes[1] === 'Island' ? 'n' : ''} ${checkTypes[1]}. {T}: Add {${c1}} or {${c2}}.`,
        entersTappedIf: (state, controllerId) =>
            !(state.fields.battlefield[controllerId] || []).some(c => {
                const b = getCardBehavior(getMtgDsl(), c);
                return b.types.includes('land') && (b.subtypes ?? []).some(st => checkTypes.includes(st));
            }),
        manaAbilities: { [abilityKeyOf[c1]!]: { produces: c1 }, [abilityKeyOf[c2]!]: { produces: c2 } },
    };
}

/** Temple (Theros scry-temples): enters tapped; "When this land enters,
 *  scry 1" via the shared scry machinery (per-card inline choice, enumerable
 *  default shape — the aangs_iceberg reference path). */
export function templeLand(id: string, name: string, colors: [string, string]): MtgCardDef {
    const [c1, c2] = colors;
    return {
        id, name, types: ['land'],
        text: `This land enters tapped. When this land enters, scry 1. {T}: Add {${c1}} or {${c2}}.`,
        entersTapped: true,
        manaAbilities: { [abilityKeyOf[c1]!]: { produces: c1 }, [abilityKeyOf[c2]!]: { produces: c2 } },
        triggers: {
            peek: {
                on: 'PERMANENT_ENTERED',
                isExpired: expireSourceNotOnBattlefield,
                handle: (state, self, action, index) => {
                    if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                    const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                    if (!controller) return [];
                    return scryActions(state, id, controller, 1, `${self.id}_${index}`);
                },
            },
        },
        choices: { scry: scryChoiceDef(1) },
    };
}

/** Creature-land ("animation land"): an activated ability turns the land into
 *  a creature until end of turn (layer 7b type add + stat set + optional
 *  keyword grants). PROMOTED from three identical hook sets — Celestial
 *  Colonnade, Creeping Tar Pit, Mutavault (the 3+-users rule); the Restless
 *  cycle lands here too. */
export function animationLand(id: string, name: string, opts: {
    /** Mana the land taps for, one ability key per color letter ('C' allowed). */
    produces: string[];
    entersTapped?: boolean;
    animate: {
        cost: string;
        power: number;
        toughness: number;
        subtypes: string[];
        keywords?: string[];
        /** Display line for the ability button. */
        label: string;
    };
}): MtgCardDef {
    const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = {};
    for (const c of opts.produces) {
        manaAbilities[c === 'C' ? 'c' : abilityKeyOf[c]!] = { produces: c };
    }
    return {
        id, name, types: ['land'],
        text: `${opts.entersTapped ? 'This land enters tapped. ' : ''}{T}: Add ${opts.produces.map(c => `{${c}}`).join(' or ')}. ${opts.animate.cost ? `{${opts.animate.cost}}` : ''}: ${opts.animate.label}`,
        ...(opts.entersTapped ? { entersTapped: true } : {}),
        manaAbilities,
        abilities: {
            animate: {
                name: `${name}: ${opts.animate.label}`, manaCost: opts.animate.cost,
                resolveEffect: (state, instance, _c, _targets) => {
                    const source = instance.counters!.source as string;
                    return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                        ? registerModifier(state, { key: 'animate_land', sourceTemplateId: id, sourceInstanceId: source, targetId: source })
                        : [];
                },
            },
        },
        modifiers: {
            animate_land: {
                untilEndOfTurn: true, layer: '7b',
                modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                modifySubtypes: (subtypes) => [...subtypes, ...opts.animate.subtypes],
                calculatePower: () => opts.animate.power,
                calculateToughness: () => opts.animate.toughness,
                ...(opts.animate.keywords?.length ? { grantKeywords: opts.animate.keywords } : {}),
            },
        },
    };
}

/** Triome: three basic types, enters tapped, cycling {3} — pure def data on
 *  Wave 0/1 machinery. */
export function triome(id: string, name: string, subtypes: [string, string, string]): MtgCardDef {
    const colors = subtypes.map(st => BASIC_COLOR[st]!);
    return {
        id, name, types: ['land'], subtypes: [...subtypes], entersTapped: true,
        cycling: { cost: '3' },
        text: `({T}: Add {${colors[0]}}, {${colors[1]}}, or {${colors[2]}}.) This land enters tapped. Cycling {3}`,
        manaAbilities: Object.fromEntries(colors.map(c => [abilityKeyOf[c]!, { produces: c }])),
    };
}

/** Horizon land: pay-1-life duals + "{1}, {T}, Sacrifice: draw a card". */
export function horizonLand(id: string, name: string, colors: [string, string]): MtgCardDef {
    const [c1, c2] = colors;
    return {
        id, name, types: ['land'],
        text: `{T}, Pay 1 life: Add {${c1}} or {${c2}}. {1}, {T}, Sacrifice this land: Draw a card.`,
        manaAbilities: {
            [abilityKeyOf[c1]!]: { produces: c1, lifeCost: 1 },
            [abilityKeyOf[c2]!]: { produces: c2, lifeCost: 1 },
        },
        abilities: {
            cash: {
                name: `${name}: sacrifice, draw a card`, manaCost: '1', tapCost: true, sacrificeSourceCost: true,
                resolveEffect: (_state, instance, _c, _targets) => [
                    { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } },
                ],
            },
        },
    };
}
