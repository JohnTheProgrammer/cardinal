// Per-card oracle test for Guardian Scalelord. Oracle:
//   Backup 1 (When this creature enters, put a +1/+1 counter on target creature.
//     If that's another creature, it gains the following abilities until end of
//     turn.)
//   Flying
//   Whenever this creature attacks, return target nonland permanent card with
//     mana value X or less from your graveyard to the battlefield, where X is
//     this creature's power.
// Backup fires on the REAL entry path (cast so registerPrintedAbilities runs);
// the attack trigger is seeded by hand (hand-built boards skip registration).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const bf = (s: MState, pid: string, id: string) => (s.fields.battlefield[pid] || []).find(c => c.id === id);
const plunderRow = (id: string) => ({ instanceId: `plunder_${id}`, sourceInstanceId: id, sourceTemplateId: 'guardian_scalelord',
                                      kind: 'trigger' as const, key: 'plunder', order: 0 });
const withRows = (s: MState, ...rows: NonNullable<MState['effects']>): MState => ({ ...s, effects: [...(s.effects ?? []), ...rows] });

describe('Guardian Scalelord', () => {
    describe('Backup 1 (ETB) + Flying', () => {
        it('enters with flying and, targeting itself, just takes the +1/+1 counter (no ability grant)', () => {
            let s = makeState({ floating: { player_1: 'CCCCW' }, hand: { player_1: [mtgCard('gs', 'guardian_scalelord')] } });
            const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gs' });
            expect(cast.error).toBeUndefined();
            s = drainStack(cast.state); // resolves onto battlefield → backup posts its choice
            const pick = s.fields.pending_choices[0]!;
            expect(pick.entityId).toBe('guardian_scalelord_back');
            expect(hasKeyword(s, bf(s, 'player_1', 'gs') as MtgCardInstance, 'flying')).toBe(true);

            const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'gs' } });
            expect(done.error).toBeUndefined();
            s = done.state;
            const gs = bf(s, 'player_1', 'gs') as MtgCardInstance;
            expect(calculatePower(s, gs)).toBe(4);   // 3 + 1
            expect(calculateToughness(s, gs)).toBe(5); // 4 + 1
        });

        it('targeting ANOTHER creature grants it flying + the attack trigger until end of turn, plus the counter', () => {
            let s = makeState({
                floating: { player_1: 'CCCCW' },
                hand: { player_1: [mtgCard('gs', 'guardian_scalelord')] },
                battlefield: { player_1: [readyCreature('ally', 'grizzly_bears')] },
            });
            s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gs' }).state);
            expect(s.fields.pending_choices[0]!.entityId).toBe('guardian_scalelord_back');
            const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ally' } });
            expect(done.error).toBeUndefined();
            s = done.state;
            const ally = bf(s, 'player_1', 'ally') as MtgCardInstance;
            expect(calculatePower(s, ally)).toBe(3);  // 2 + 1
            expect(hasKeyword(s, ally, 'flying')).toBe(true); // gained flying
            // It also gained the plunder attack trigger (registered on the ally).
            expect((s.effects ?? []).some(e => e.key === 'plunder' && e.sourceInstanceId === 'ally')).toBe(true);
        });

        it('the Backup target must be a creature (a non-creature id is rejected)', () => {
            let s = makeState({
                floating: { player_1: 'CCCCW' },
                hand: { player_1: [mtgCard('gs', 'guardian_scalelord')] },
                battlefield: { player_1: [{ ...mtgCard('ring', 'sol_ring'), counters: { tapped: false } } as MtgCardInstance] },
            });
            s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gs' }).state);
            expect(s.fields.pending_choices[0]!.entityId).toBe('guardian_scalelord_back');
            expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ring' } }).error).toBeDefined();
        });
    });

    describe('Attack trigger — reanimate a nonland permanent MV ≤ power', () => {
        it('returns a chosen nonland permanent card (MV ≤ 3) from your graveyard to the battlefield', () => {
            let s = withRows(makeState({
                phaseId: 'combat_attackers',
                battlefield: { player_1: [readyCreature('gs', 'guardian_scalelord')], player_2: [] },
                graveyard: { player_1: [mtgCard('gb', 'grizzly_bears'), mtgCard('land', 'island')] },
            }), plunderRow('gs'));
            s = drainStack(declareAttackers(s, 'player_1', ['gs']).state); // stops at the raise choice
            const raise = s.fields.pending_choices[0]!;
            expect(raise.entityId).toBe('guardian_scalelord_raise');
            expect(raise.counters!.x).toBe(3); // X = power

            s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'gb' } }).state;
            s = drainStack(s); // the plunder ability resolves
            expect(bf(s, 'player_1', 'gb')).toBeDefined();                          // back on the battlefield
            expect(s.fields.graveyard.player_1!.some(c => c.id === 'gb')).toBe(false);
        });

        it('raise legality: a land, an over-cost card, and a foreign-graveyard card are all rejected', () => {
            let s = withRows(makeState({
                phaseId: 'combat_attackers',
                battlefield: { player_1: [readyCreature('gs', 'guardian_scalelord')], player_2: [] },
                graveyard: {
                    player_1: [mtgCard('gb', 'grizzly_bears'), mtgCard('land', 'island'), mtgCard('big', 'guardian_scalelord')],
                    player_2: [mtgCard('foreign', 'grizzly_bears')],
                },
            }), plunderRow('gs'));
            s = drainStack(declareAttackers(s, 'player_1', ['gs']).state);
            expect(s.fields.pending_choices[0]!.entityId).toBe('guardian_scalelord_raise');
            expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'land' } }).error).toMatch(/nonland/i);
            expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'big' } }).error).toMatch(/more than 3/i); // MV5 > 3
            expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'foreign' } }).error).toMatch(/graveyard/i);
        });

        it('totality: an empty/ineligible graveyard posts no trigger at all', () => {
            let s = withRows(makeState({
                phaseId: 'combat_attackers',
                battlefield: { player_1: [readyCreature('gs', 'guardian_scalelord')], player_2: [] },
                graveyard: { player_1: [mtgCard('land', 'island'), mtgCard('big', 'guardian_scalelord')] }, // only a land + an over-cost card
            }), plunderRow('gs'));
            s = drainStack(declareAttackers(s, 'player_1', ['gs']).state);
            expect(s.fields.pending_choices.some(c => c.entityId === 'guardian_scalelord_raise')).toBe(false);
        });

        it('BATCHED: two Scalelords attacking in ONE declaration each mint+target independently (§4.1a, no id collision)', () => {
            let s = withRows(makeState({
                phaseId: 'combat_attackers',
                battlefield: { player_1: [readyCreature('s1', 'guardian_scalelord'), readyCreature('s2', 'guardian_scalelord')], player_2: [] },
                graveyard: { player_1: [mtgCard('gb1', 'grizzly_bears'), mtgCard('gb2', 'grizzly_bears')] },
            }), plunderRow('s1'), plunderRow('s2'));
            const decl = declareAttackers(s, 'player_1', ['s1', 's2']);
            expect(decl.error).toBeUndefined();
            s = decl.state;

            // Two plunder triggers → two raise choices; assign each a distinct
            // target (FIFO stamping — spec §4.1a) and resolve everything.
            const used = new Set<string>();
            s = drainStack(s, (st, pc) => {
                if (pc.entityId === 'guardian_scalelord_raise') {
                    const cand = ['gb1', 'gb2'].find(id => !used.has(id))!;
                    used.add(cand);
                    const r = act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: cand } });
                    expect(r.error).toBeUndefined();
                    return r.state;
                }
                return null;
            });
            // Both nonland permanents returned; nothing left in the graveyard.
            expect(bf(s, 'player_1', 'gb1')).toBeDefined();
            expect(bf(s, 'player_1', 'gb2')).toBeDefined();
            expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        });
    });
});
