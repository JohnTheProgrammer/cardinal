// Per-card oracle test for Chandra, Torch of Defiance. Oracle:
//   +1: Exile the top card of your library. You may cast that card. If you
//       don't, Chandra deals 2 damage to each opponent.
//   +1: Add {R}{R}.
//   −3: Chandra deals 4 damage to target creature.
//   −7: You get an emblem with "Whenever you cast a spell, this emblem deals 5
//       damage to any target."
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, loyalty: number) =>
    ({ ...mtgCard(id, 'chandra_torch_of_defiance'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const bear = (id: string) =>
    ({ ...mtgCard(id, 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

/** Resolve the stack (loyalty ability), bounded + error-checked, stopping at any pending choice. */
function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe('Chandra, Torch of Defiance', () => {
    it('+1 (stoke): adds {R}{R} and raises loyalty by 1', () => {
        let s = makeState({ battlefield: { player_1: [walker('ch', 4)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'stoke' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.counters.floating_mana.player_1).toBe('RR');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ch')!.counters!.loyalty).toBe(5);
    });

    it('−3 (scorch): deals 4 to a target creature and lowers loyalty by 3', () => {
        let s = makeState({ battlefield: { player_1: [walker('ch', 4)], player_2: [bear('bear')] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'scorch', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false); // 2/2 took 4 → dead
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ch')!.counters!.loyalty).toBe(1);
    });

    it('−3 (scorch): requires a creature target — no creatures means the ability cannot be activated', () => {
        const s = makeState({ battlefield: { player_1: [walker('ch', 4)], player_2: [] } });
        // No target given, and no legal creature exists.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'scorch', targets: [] }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'scorch', targets: ['nope'] }).error).toBeTruthy();
    });

    it('+1 (spark) — cast arm: the exiled top card is cast as the ability resolves', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('top', 'shock'), mtgCard('under', 'island')], player_2: [] },
            battlefield: { player_1: [walker('ch', 4)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'spark' }).state;
        s = resolve(s); // spark resolves → the cast-window choice posts
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('top');
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: { cardId: 'top', targets: ['player_2'] } } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.stack.map(c => c.id)).toContain('top');
        s = resolve(s);
        expect(s.counters.health.player_2).toBe(18); // Shock cast from exile
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ch')!.counters!.loyalty).toBe(5);
    });

    it('+1 (spark) — decline arm: 2 damage to each opponent and the card is not castable later', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('top', 'shock'), mtgCard('under', 'island')], player_2: [] },
            battlefield: { player_1: [walker('ch', 4)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'spark' }).state;
        s = resolve(s);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.counters.health.player_2).toBe(18); // the burn
        // The impulse permission retracted — the card can't be cast now.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'top', targets: ['player_2'] }).error).toBeTruthy();
    });

    it('−7 (ignite): mints the Chandra emblem into the command zone', () => {
        let s = makeState({ battlefield: { player_1: [walker('ch', 7)], player_2: [] } });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'ignite' }).state;
        s = resolve(s);
        expect(s.fields.command.player_1!.some(c => c.entityId === 'chandra_emblem')).toBe(true);
        // 7 − 7 = 0 loyalty → Chandra dies as a state-based action.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ch')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ch')).toBe(true);
    });

    it('−7 (ignite): cannot be activated below 7 loyalty', () => {
        const s = makeState({ battlefield: { player_1: [walker('ch', 6)], player_2: [] } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'ignite' }).error).toBeTruthy();
    });

    it('only one loyalty ability per turn (the once-per-turn latch)', () => {
        let s = makeState({ battlefield: { player_1: [walker('ch', 4)], player_2: [bear('bear')] } });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'stoke' }).state;
        s = resolve(s);
        // A second loyalty activation this turn is illegal.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'scorch', targets: ['bear'] }).error).toBeTruthy();
    });
});
