// ─── Interaction-shape conformance: TOTALITY + HONESTY ───────────────────────
//
// The seat contract's answer grammar (@cardinal/protocol) is only worth trusting
// if the DSL declarations are:
//
//   TOTALITY — every `types:['choice']` template in every game's registry carries
//     an `answerShape`. A new choice card that forgets to declare fails HERE,
//     before it can reach a seat with a shape the client can't render.
//
//   HONESTY — a template's REAL answers match the shape it advertises:
//     (a) every declared shape is structurally well-formed (valid kind, the
//         fields its kind requires, non-empty answer keys where composable);
//     (b) a composable template that also claims `enumerable:true` (the server
//         lists real-shaped answers) must, when a seat-blind fuzz campaign
//         exercises it, produce at least one answer CONSISTENT with the declared
//         shape — a lying "both" declaration fails here;
//     (c) the enumeration path yields a legal answer for every reachable choice
//         (the campaign's STALL count stays zero — the Playability-Law mirror
//         for `{kind:'enumerable'}` templates).
//
// Client-COMPOSED shapes (composable without `enumerable:true`) have their
// answer-building honesty covered by the browser client's own coverage test
// (client e2e/choice-coverage.test.ts) — the engine can't compose those answers,
// so their engine-side check is (a) structural only, by design.

import { mtgDsl } from '../dsls/mtg/index.js';
import { hearthstoneDsl } from '../dsls/hearthstone/index.js';
import { grandArchiveDsl } from '../dsls/grand-archive/index.js';
import {
  INTERACTION_SHAPE_KINDS, answerKeysOf,
  type InteractionShape, type InteractionShapeKind,
} from '@cardinal/protocol';
import { runCampaign, type CampaignSpec, type Census } from '../conformance/campaign.js';

// ─── enumerate each game's choice templates + declared shapes ────────────────

interface ChoiceTemplate { id: string; shape?: InteractionShape }

function choiceTemplates(dsl: { cards?: Record<string, any> }): ChoiceTemplate[] {
  const out: ChoiceTemplate[] = [];
  for (const def of Object.values(dsl.cards ?? {})) {
    const t: unknown = def.types ?? (def.type ? [def.type] : []);
    const isChoice = Array.isArray(t) ? t.includes('choice') : t === 'choice';
    if (isChoice) out.push({ id: def.id, shape: def.answerShape });
  }
  return out;
}

const GAMES: { game: string; templates: ChoiceTemplate[] }[] = [
  { game: 'mtg', templates: choiceTemplates(mtgDsl) },
  { game: 'hearthstone', templates: choiceTemplates(hearthstoneDsl) },
  { game: 'grand-archive', templates: choiceTemplates(grandArchiveDsl) },
];

// ─── structural well-formedness of one declared shape ────────────────────────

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

// ─── choiceId → template id (the campaign census keys answers by choiceId) ────

/** Recover the choice TEMPLATE id from a pending-choice INSTANCE id. postChoice
 *  ids look like `choice_<templateId>_<n>_…` or `<templateId>_opening_<pid>`
 *  (mulligan). We match the LONGEST known template id that the id starts with
 *  (after the optional `choice_` prefix), so multi-underscore template ids
 *  (`three_steps_ahead_discard`) resolve unambiguously. */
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

// ═══════════════════════════════════════════════════════════════════════════

describe('interaction-shape conformance', () => {
  // ── TOTALITY ───────────────────────────────────────────────────────────────
  describe('TOTALITY — every choice template declares an answerShape', () => {
    for (const { game, templates } of GAMES) {
      it(`${game}: no undeclared choice templates`, () => {
        const undeclared = templates.filter(t => !t.shape).map(t => t.id);
        expect({ game, undeclared }).toEqual({ game, undeclared: [] });
        expect(templates.length).toBeGreaterThan(0);
      });
    }
  });

  // ── HONESTY (a): static well-formedness ─────────────────────────────────────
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

  // ── HONESTY (b)+(c): dynamic, via a bounded seat-blind fuzz campaign ─────────
  describe('HONESTY (b)+(c) — real answers match the declared shape', () => {
    // Small + deterministic (mirrors seat-playability.fuzz.test.ts sizing).
    const SPEC: CampaignSpec = {
      stepCap: 500, probeAll: false,
      mtg: { deckSlices: 3, matchesPerSlice: 1 },
      hearthstone: { matches: 3 },
      grandArchive: { matches: 3 },
    };
    let census: Census;
    beforeAll(() => { census = runCampaign(SPEC); });

    // Any `enumerable:true` composable template that a future engine change makes
    // impossible to exercise-verify goes here WITH A REASON. Asserted to stay
    // short — an empty list today.
    const HONESTY_EXEMPT: Record<string, string> = {};

    it('(c) enumeration yields a legal answer for every reachable choice (STALL == 0)', () => {
      expect(census.totalViolations.STALL).toBe(0);
    });

    it('(b) exercised enumerable:true composable templates produce shape-consistent answers', () => {
      const shapeByGame = new Map(GAMES.map(g => [
        g.game,
        new Map(g.templates.filter(t => t.shape).map(t => [t.id, t.shape!] as const)),
      ]));
      const knownByGame = new Map(GAMES.map(g => [g.game, new Set(g.templates.map(t => t.id))]));

      // Collect observed answers per (game, templateId) from the shape census.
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

      // The campaign must actually reach SOME enumerable:true composable template
      // (declare_attackers, mulligan, glimpse, … all do) — else this proves nothing.
      expect(exercisedComposable.length).toBeGreaterThan(0);
      expect(mismatches).toEqual([]);
      expect(Object.keys(HONESTY_EXEMPT).length).toBeLessThanOrEqual(3);
    });
  });
});
