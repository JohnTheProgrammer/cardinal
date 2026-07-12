// ─── Interaction-shape conformance suite: TOTALITY + HONESTY ─────────────────
// The shared suite body (see the engine test file for the original rationale):
//
//   TOTALITY — every `types:['choice']` template carries an `answerShape`.
//   HONESTY  — (a) every declared shape is structurally well-formed;
//              (b) an exercised `enumerable:true` composable template produces
//                  at least one answer consistent with its declared shape;
//              (c) the enumeration path never stalls (STALL == 0).
//
// Each workspace instantiates this over ITS games (engine: HS+GA;
// @cardinal/mtg: the cube), so the laws follow a game to its owning workspace.

import {
    INTERACTION_SHAPE_KINDS, answerKeysOf,
    type InteractionShape, type InteractionShapeKind,
} from '@cardinal/protocol';
import { runCampaign, type CampaignMatch, type CampaignSpec, type Census } from './campaign.js';

interface ChoiceTemplate { id: string; shape?: InteractionShape }

export interface ShapeConformanceGame {
    game: string;
    dsl: { cards?: Record<string, unknown> };
    /** Seeded fuzz matches driving the dynamic HONESTY axes. */
    matches: CampaignMatch[];
}

function choiceTemplates(dsl: { cards?: Record<string, unknown> }): ChoiceTemplate[] {
    const out: ChoiceTemplate[] = [];
    for (const def of Object.values(dsl.cards ?? {}) as Record<string, any>[]) {
        const t: unknown = def.types ?? (def.type ? [def.type] : []);
        const isChoice = Array.isArray(t) ? t.includes('choice') : t === 'choice';
        if (isChoice) out.push({ id: def.id, shape: def.answerShape });
    }
    return out;
}

/** Returns null when the shape is well-formed, else a reason string. */
function shapeDefect(shape: InteractionShape): string | null {
    if (!(INTERACTION_SHAPE_KINDS as readonly string[]).includes(shape.kind)) {
        return `unknown kind '${shape.kind}'`;
    }
    const keys = answerKeysOf(shape);
    switch (shape.kind) {
        case 'immediate':
        case 'enumerable':
            break;
        case 'scalar':
            if (typeof shape.min !== 'number') return 'scalar.min must be a number';
            if (typeof shape.max !== 'number' && shape.max !== 'dynamic') return 'scalar.max must be number|dynamic';
            break;
        case 'pick-n':
            if (typeof shape.min !== 'number') return 'pick-n.min must be a number';
            break;
        case 'partition':
            if (shape.bins.length < 2) return 'partition needs ≥2 bins';
            break;
        case 'division':
            if (typeof shape.total !== 'number' && shape.total !== 'dynamic') return 'division.total must be number|dynamic';
            break;
        case 'compose-declaration':
            if (!shape.schema) return 'compose-declaration needs a schema';
            break;
        case 'palette':
            if (shape.symbols.length === 0) return 'palette needs symbols';
            break;
        default:
            break;
    }
    // Every composable kind must name at least one answer key (where the client
    // writes its answer); the two markers legitimately name none.
    if (shape.kind !== 'immediate' && shape.kind !== 'enumerable') {
        if (keys.length === 0 || keys.some(k => !k)) return `${shape.kind} must declare non-empty answer key(s)`;
    }
    return null;
}

function templateIdFromChoiceId(choiceId: string, known: Set<string>): string | undefined {
    const body = choiceId.startsWith('choice_') ? choiceId.slice('choice_'.length) : choiceId;
    let best: string | undefined;
    for (const id of known) {
        if ((body === id || body.startsWith(id + '_')) && (best === undefined || id.length > best.length)) best = id;
    }
    return best;
}

/** Does an observed answer object CONFORM to a declared shape? An empty answer
 *  is always a legal decline; otherwise it must share ≥1 of the shape's answer
 *  keys (markers accept anything). */
function conforms(shape: InteractionShape, answer: unknown): boolean {
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return false;
    const keys = Object.keys(answer as Record<string, unknown>);
    if (keys.length === 0) return true; // decline
    const expected = answerKeysOf(shape);
    if (expected.length === 0) return true; // enumerable / immediate
    return keys.some(k => expected.includes(k));
}

export function interactionShapeConformanceSuite(
    games: ShapeConformanceGame[],
    opts: { stepCap?: number; honestyExempt?: Record<string, string> } = {},
): void {
    const GAMES = games.map(g => ({ game: g.game, templates: choiceTemplates(g.dsl) }));
    const HONESTY_EXEMPT = opts.honestyExempt ?? {};

    describe('interaction-shape conformance', () => {
        describe('TOTALITY — every choice template declares an answerShape', () => {
            for (const { game, templates } of GAMES) {
                it(`${game}: no undeclared choice templates`, () => {
                    const undeclared = templates.filter(t => !t.shape).map(t => t.id);
                    expect({ game, undeclared }).toEqual({ game, undeclared: [] });
                    expect(templates.length).toBeGreaterThan(0);
                });
            }
        });

        describe('HONESTY (a) — every declared shape is well-formed', () => {
            for (const { game, templates } of GAMES) {
                it(`${game}: no malformed shapes`, () => {
                    const defects = templates
                        .filter(t => t.shape)
                        .map(t => ({ id: t.id, defect: shapeDefect(t.shape!) }))
                        .filter(d => d.defect !== null);
                    expect({ game, defects }).toEqual({ game, defects: [] });
                });
            }
        });

        describe('HONESTY (b)+(c) — real answers match the declared shape', () => {
            const SPEC: CampaignSpec = {
                stepCap: opts.stepCap ?? 500, probeAll: false,
                matches: games.flatMap(g => g.matches),
            };
            let census: Census;
            beforeAll(() => { census = runCampaign(SPEC); });

            it('(c) enumeration yields a legal answer for every reachable choice (STALL == 0)', () => {
                expect(census.totalViolations.STALL).toBe(0);
            });

            it('(b) exercised enumerable:true composable templates produce shape-consistent answers', () => {
                const shapeByGame = new Map(GAMES.map(g => [
                    g.game,
                    new Map(g.templates.filter(t => t.shape).map(t => [t.id, t.shape!] as const)),
                ]));
                const knownByGame = new Map(GAMES.map(g => [g.game, new Set(g.templates.map(t => t.id))]));

                const observed = new Map<string, Map<string, unknown[]>>();
                for (const g of census.games) {
                    const known = knownByGame.get(g.game)!;
                    const perTemplate = new Map<string, unknown[]>();
                    for (const s of g.shapes) {
                        if (s.actionType !== 'SUBMIT_CHOICE') continue;
                        const payload = s.example.payload as { choiceId?: string; answer?: unknown } | undefined;
                        if (!payload?.choiceId) continue;
                        const tid = templateIdFromChoiceId(payload.choiceId, known);
                        if (!tid) continue;
                        (perTemplate.get(tid) ?? perTemplate.set(tid, []).get(tid)!).push(payload.answer);
                    }
                    observed.set(g.game, perTemplate);
                }

                const mismatches: { game: string; id: string; kind: InteractionShapeKind; answers: unknown[] }[] = [];
                const exercisedComposable: string[] = [];
                for (const g of census.games) {
                    const shapes = shapeByGame.get(g.game)!;
                    const perTemplate = observed.get(g.game)!;
                    for (const [tid, answers] of perTemplate) {
                        const shape = shapes.get(tid);
                        if (!shape || !('enumerable' in shape) || shape.enumerable !== true) continue;
                        if (answerKeysOf(shape).length === 0) continue; // marker — nothing to compose
                        exercisedComposable.push(`${g.game}/${tid}`);
                        if (!answers.some(a => conforms(shape, a))) {
                            if (HONESTY_EXEMPT[`${g.game}/${tid}`]) continue;
                            mismatches.push({ game: g.game, id: tid, kind: shape.kind, answers });
                        }
                    }
                }

                // The campaign must actually reach SOME enumerable:true composable
                // template — else this proves nothing.
                expect(exercisedComposable.length).toBeGreaterThan(0);
                expect(mismatches).toEqual([]);
                expect(Object.keys(HONESTY_EXEMPT).length).toBeLessThanOrEqual(3);
            });
        });
    });
}
