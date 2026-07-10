// Per-card oracle test for Forensic Gadgeteer — "Whenever you cast an artifact
// spell, investigate." + "Activated abilities of artifacts you control cost {1}
// less to activate. This effect can't reduce the mana in that cost to less than
// one mana."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const caseworkRow = (src: string, order: number) =>
    ({ instanceId: `casework_${src}`, sourceInstanceId: src, sourceTemplateId: 'forensic_gadgeteer', kind: 'trigger', key: 'casework', order });
const clues = (s: MState) => (s.fields.battlefield.player_1 || []).filter(c => c.entityId === 'clue_token');
const clue = (id: string) => ({ ...mtgCard(id, 'clue_token'), counters: { controller: 'player_1', tapped: false } }) as MtgCardInstance;
const spellbomb = (id: string) => ({ ...mtgCard(id, 'aether_spellbomb'), counters: { controller: 'player_1', tapped: false } }) as MtgCardInstance;
const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;

describe('Forensic Gadgeteer', () => {
    it('investigates when you cast an ARTIFACT spell', () => {
        let s = makeState({
            floating: { player_1: '1', player_2: '' },
            hand: { player_1: [mtgCard('rock', 'chromatic_star')], player_2: [] },
            battlefield: { player_1: [readyCreature('fg', 'forensic_gadgeteer')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), caseworkRow('fg', 0)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rock' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // artifact resolves + investigate trigger resolves
        expect(clues(s)).toHaveLength(1); // one Clue token created
    });

    it('does NOT investigate on a non-artifact spell', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [readyCreature('fg', 'forensic_gadgeteer')], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), caseworkRow('fg', 0)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['foe'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(clues(s)).toHaveLength(0); // instant, not an artifact
    });

    it('BATCHED: two Gadgeteers investigate off ONE artifact-cast event → two distinct Clues', () => {
        let s = makeState({
            floating: { player_1: '1', player_2: '' },
            hand: { player_1: [mtgCard('rock', 'chromatic_star')], player_2: [] },
            battlefield: { player_1: [readyCreature('fg1', 'forensic_gadgeteer'), readyCreature('fg2', 'forensic_gadgeteer')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), caseworkRow('fg1', 0), caseworkRow('fg2', 1)] } as MState;
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'rock' }).state);
        const cl = clues(s);
        expect(cl).toHaveLength(2);                      // both fired, neither dropped
        expect(new Set(cl.map(c => c.id)).size).toBe(2); // distinct token ids (uniq guard)
    });

    it('cost reduction: an artifact ability costs {1} less — a {2} Clue is crackable for {1}', () => {
        let s = makeState({
            floating: { player_1: '1', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('fg', 'forensic_gadgeteer'), clue('cl')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cl', abilityKey: 'solve' });
        expect(r.error).toBeUndefined(); // {2} reduced to {1}, paid by the single floating mana
        s = drainStack(r.state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true); // drew the card
    });

    it('WITHOUT a Gadgeteer, the same Clue needs its full {2}', () => {
        const s = makeState({
            floating: { player_1: '1', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [clue('cl')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cl', abilityKey: 'solve' }).error).toBeTruthy();
    });

    it('FLOOR: the reduction can\'t drop a {1} artifact ability below one mana', () => {
        // Aether Spellbomb cantrip is {1}. With a Gadgeteer the floor keeps it at
        // {1} (not {0}): 0 floating cannot pay it, but {1} floating can.
        const base = (floating: string) => makeState({
            floating: { player_1: floating, player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('fg', 'forensic_gadgeteer'), spellbomb('sb')], player_2: [] },
        });
        // 0 mana → still unpayable (floor prevents reduction to {0}).
        expect(act(base(''), 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sb', abilityKey: 'cantrip' }).error).toBeTruthy();
        // {1} mana → payable (cost unchanged at {1}).
        let s = base('1');
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sb', abilityKey: 'cantrip' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });
});
