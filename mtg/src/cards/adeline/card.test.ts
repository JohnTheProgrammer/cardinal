// Divergence pin (dogfood batch 13): a token entering "tapped and attacking"
// chooses its objective when the defender controls a planeswalker
// (CR 508.4a) — the attacker_objective choice from the token chokepoint.
import { MState, mtgCard, makeState, act, drainStack, declareAttackers, readyCreature, MtgCardInstance } from '../../tests/harness.js';

describe('Adeline — attacking tokens pick their objective', () => {
  it('the minted Human can attack the PLANESWALKER instead of the player', () => {
    let s = makeState({
      phaseId: 'combat_attackers',
      battlefield: {
        player_1: [readyCreature('adel', 'adeline')],
        player_2: [{ ...mtgCard('gid', 'gideon_battle_forged'), counters: { loyalty: 4, activations_loyalty: 0 } } as MtgCardInstance],
      },
    });
    s = { ...s, effects: [...(s.effects ?? []), {
      instanceId: 'adel_row', sourceInstanceId: 'adel', sourceTemplateId: 'adeline',
      kind: 'trigger' as const, key: 'muster', order: 0,
    }] } as MState;
    const r = declareAttackers(s, 'player_1', ['adel']);
    if (r.error) throw new Error(r.error);
    s = drainStack(r.state);
    // The token minted attacking; the objective choice is pending.
    const pc = (s.fields.pending_choices ?? []).find(c => c.entityId === 'attacker_objective')!;
    expect(pc).toBeDefined();
    const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { target: 'gid' } });
    if (sub.error) throw new Error(sub.error);
    s = drainStack(sub.state);
    const token = s.fields.battlefield.player_1!.find(c => c.isToken && c.counters?.attacking)!;
    expect(token.counters?.attackTarget).toBe('gid');
  });

  it("SPECIFIED aim (myriad-class): the pick is that opponent + THEIR planeswalkers — the controller's own battle is NOT offered", () => {
    let s = makeState({
      phaseId: 'combat_attackers',
      battlefield: {
        player_1: [readyCreature('adel', 'adeline'),
          { ...mtgCard('inv', 'invasion_of_gobakhan'), counters: { defense: 3 } } as MtgCardInstance],
        player_2: [{ ...mtgCard('gid', 'gideon_battle_forged'), counters: { loyalty: 4, activations_loyalty: 0 } } as MtgCardInstance],
      },
    });
    s = { ...s, effects: [...(s.effects ?? []), {
      instanceId: 'adel_row', sourceInstanceId: 'adel', sourceTemplateId: 'adeline',
      kind: 'trigger' as const, key: 'muster', order: 0,
    }] } as MState;
    const r = declareAttackers(s, 'player_1', ['adel']);
    if (r.error) throw new Error(r.error);
    s = drainStack(r.state);
    const pc = (s.fields.pending_choices ?? []).find(c => c.entityId === 'attacker_objective')!;
    expect(pc).toBeDefined();
    // The battle (P1's own) is NOT a legal aim for a SPECIFIED-target token.
    const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { target: 'inv' } });
    expect(bad.error).toBeTruthy();
    const ok = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { target: 'gid' } });
    expect(ok.error).toBeUndefined();
  });

  it('with no planeswalker or battle, no choice posts (the player is the only objective)', () => {
    let s = makeState({
      phaseId: 'combat_attackers',
      battlefield: { player_1: [readyCreature('adel', 'adeline')], player_2: [] },
    });
    s = { ...s, effects: [...(s.effects ?? []), {
      instanceId: 'adel_row', sourceInstanceId: 'adel', sourceTemplateId: 'adeline',
      kind: 'trigger' as const, key: 'muster', order: 0,
    }] } as MState;
    const r = declareAttackers(s, 'player_1', ['adel']);
    if (r.error) throw new Error(r.error);
    s = drainStack(r.state);
    expect((s.fields.pending_choices ?? []).some(c => c.entityId === 'attacker_objective')).toBe(false);
    const token = s.fields.battlefield.player_1!.find(c => c.isToken && c.counters?.attacking)!;
    expect(token).toBeDefined();
  });
});
