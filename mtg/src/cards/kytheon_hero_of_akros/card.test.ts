// Divergence pin (dogfood batch 13): "it and at least two other creatures
// attacked this combat" is attack HISTORY — an attacker that DIED to a
// blocker still counts toward Kytheon's flip.
import { MState, mtgCard, makeState, act, drainStack, declareAttackers, declareBlockers, readyCreature, MtgCardInstance } from '../../tests/harness.js';

const seedProven = (s: MState): MState =>
  ({ ...s, effects: [...(s.effects ?? []), {
    instanceId: 'kyth_row', sourceInstanceId: 'kyth', sourceTemplateId: 'kytheon_hero_of_akros',
    kind: 'trigger' as const, key: 'proven', order: 0,
  }] }) as MState;

const run = (s: MState, blocks: { blockerId: string; attackerId: string }[]): MState => {
  s = declareAttackers(s, 'player_1', ['kyth', 'a1', 'a2']).state;
  s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
  s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
  s = declareBlockers(s, 'player_2', blocks).state;
  s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
  s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // combat damage
  s = drainStack(s);
  // walk to combat_end (the flip window)
  for (let i = 0; i < 8 && s.turnState.phaseId !== 'main2'; i++) {
    const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
    if (r.error) break;
    s = drainStack(r.state);
  }
  return s;
};
const board = () => ({
  player_1: [
    readyCreature('kyth', 'kytheon_hero_of_akros'),
    readyCreature('a1', 'doomed_traveler'),
    readyCreature('a2', 'doomed_traveler'),
  ],
  player_2: [readyCreature('wall', 'sunspine_lynx')], // 5/4 — eats a 1/1 blocker-side
});

describe('Kytheon — the flip counts declared attackers, not survivors', () => {
  it('flips even when one of the other attackers DIES in combat', () => {
    let s = seedProven(makeState({ phaseId: 'combat_attackers', battlefield: board() }));
    // The 5/4 blocks (and kills) a 1/1 — at end of combat only two of the
    // three declared attackers are alive. History still says three attacked.
    s = run(s, [{ blockerId: 'wall', attackerId: 'a1' }]);
    const kyth = s.fields.battlefield.player_1!.find(c => c.id === 'kyth')!;
    expect(kyth.entityId).toBe('gideon_battle_forged');
  });

  it('does NOT flip with only two total attackers', () => {
    let s = seedProven(makeState({
      phaseId: 'combat_attackers',
      battlefield: {
        player_1: [readyCreature('kyth', 'kytheon_hero_of_akros'), readyCreature('a1', 'doomed_traveler')],
        player_2: [],
      },
    }));
    s = declareAttackers(s, 'player_1', ['kyth', 'a1']).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    s = declareBlockers(s, 'player_2', []).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    s = drainStack(s);
    for (let i = 0; i < 8 && s.turnState.phaseId !== 'main2'; i++) {
      const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
      if (r.error) break;
      s = drainStack(r.state);
    }
    const kyth = s.fields.battlefield.player_1!.find(c => c.id === 'kyth')!;
    expect(kyth.entityId).toBe('kytheon_hero_of_akros');
  });
});
