// Divergence pin (no-divergence policy): Grand Abolisher's lock covers
// battlefield artifact/creature/enchantment activations INCLUDING mana
// abilities, judges effective types, and per CR 109.2 never touches hand or
// graveyard activations (channel, cycling, Spirit Guide pitches).
import { MState, mtgCard, makeState, act, drainStack, readyCreature, calculatePower, calculateToughness, currentTypes, MtgCardInstance } from '../../tests/harness.js';

const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return drainStack(r.state);
};
const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Grand Abolisher — strictness pins', () => {
    it('locks opponent casts and battlefield creature abilities on your turn only', () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('sh', 'shock')], player_1: [] },
            battlefield: {
                player_1: [readyCreature('ab', 'grand_abolisher')],
                player_2: [readyCreature('sat', 'voyaging_satyr'), onField('land1', 'forest')],
            },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['ab'] }).error).toMatch(/Abolisher/);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'sat', abilityKey: 'unwind', targets: ['land1'] }).error).toMatch(/Abolisher/);
    });

    it('CR 109.2: hand activations (channel, cycling) pass — those cards are not permanents', () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'CCCRCU' },
            hand: { player_2: [mtgCard('sok', 'sokenzan_crucible_of_defiance'), mtgCard('viz', 'vizier_of_tumbling_sands')], player_1: [] },
            battlefield: { player_1: [readyCreature('ab', 'grand_abolisher')], player_2: [] },
            deck: { player_2: [mtgCard('d1', 'island')], player_1: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CHANNEL_CARD', 'player_2', { cardId: 'sok' }).error).toBeUndefined();
        expect(act(s, 'CYCLE_CARD', 'player_2', { cardId: 'viz' }).error).toBeUndefined();
    });

    it('locks artifact MANA abilities, never land mana', () => {
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('ab', 'grand_abolisher')],
                player_2: [onField('stone', 'mind_stone'), onField('isl', 'island')],
            },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'stone', abilityKey: 'tap' }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'isl', abilityKey: 'tap' }).error).toBeUndefined();
    });
});
