// Divergence pin (dogfood batch 13): the untap leg must ALWAYS be offered in
// full — the old compound enumeration cap-starved the two-land arms, so a
// real game could draw+discard but never untap.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown>) =>
  ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const submit = (s: MState, pid: string, answer: unknown) => {
  const pc = (s.fields.pending_choices ?? [])[0]!;
  expect(pc).toBeDefined();
  const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
  if (r.error) throw new Error(`submit: ${r.error}`);
  return drainStack(r.state);
};

describe('Pore Over the Pages — chained exact picks', () => {
  it('with a WIDE board and hand, the two-land untap is still offered and works', () => {
    const lands = Array.from({ length: 6 }, (_, i) => onField(`l${i}`, 'island', { tapped: true }));
    let s = makeState({
      floating: { player_1: 'CCCUU', player_2: '' },
      hand: { player_1: [mtgCard('pp', 'pore_over_the_pages'), ...Array.from({ length: 5 }, (_, i) => mtgCard(`h${i}`, 'island'))], player_2: [] },
      deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp'), mtgCard('d3', 'forest')], player_2: [] },
      battlefield: { player_1: lands, player_2: [] },
    });
    const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pp' });
    if (r.error) throw new Error(r.error);
    s = drainStack(r.state);
    // The untap pick enumerates the PAIR arms even with 6 lands + 8 hand cards.
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc.entityId).toBe('pore_over_the_pages_untap');
    s = submit(s, 'player_1', { untap: ['l0', 'l5'] });
    expect(s.fields.battlefield.player_1!.find(c => c.id === 'l0')!.counters?.tapped).toBe(false);
    expect(s.fields.battlefield.player_1!.find(c => c.id === 'l5')!.counters?.tapped).toBe(false);
    // Then the discard leg.
    s = submit(s, 'player_1', { discard: 'h0' });
    expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('h0');
    expect(s.fields.hand.player_1!.length).toBe(7); // 5 - pp + 3 drawn - 1 discarded... (4+3)
  });
});
