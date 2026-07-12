// Per-card oracle test for Oko, Thief of Crowns. Oracle:
//   +2: Create a Food token.
//   +1: Target artifact or creature loses all abilities and becomes a green Elk
//       creature with base power and toughness 3/3.
//   −5: Exchange control of target artifact or creature you control and target
//       creature an opponent controls with power 3 or less.
import { MState, mtgCard, makeState, act, findEntity, calculatePower, calculateToughness, currentSubtypes, currentTypes, isCreatureNow, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, loyalty: number) =>
    ({ ...mtgCard(id, 'oko_thief_of_crowns'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const creature = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
const artifact = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;

function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}
const loyaltyOf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)?.counters?.loyalty;

describe('Oko, Thief of Crowns', () => {
    it('+2 (feast): creates a Food token and raises loyalty to 6', () => {
        let s = makeState({ battlefield: { player_1: [walker('oko', 4)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'feast' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'food_token')).toBe(true);
        expect(loyaltyOf(s, 'oko')).toBe(6);
    });

    it('+1 (elk): a vanilla 2/2 becomes a green 3/3 Elk creature; loyalty to 5', () => {
        let s = makeState({ battlefield: { player_1: [walker('oko', 4), creature('bear', 'grizzly_bears')], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'elk', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(3);
        expect(calculateToughness(s, bear)).toBe(3);
        expect(currentSubtypes(s, bear)).toContain('Elk');
        expect(currentTypes(s, bear)).toContain('creature');
        expect(loyaltyOf(s, 'oko')).toBe(5);
    });

    it('+1 (elk): "loses all abilities" — a first-striker keeps nothing and is a 3/3', () => {
        // Ocelot Pride is printed First strike + Lifelink; elk should strip them.
        let s = makeState({ battlefield: { player_1: [walker('oko', 4), creature('cat', 'ocelot_pride')], player_2: [] } });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'elk', targets: ['cat'] }).state);
        const cat = s.fields.battlefield.player_1!.find(c => c.id === 'cat')!;
        expect(hasKeyword(s, cat, 'firstStrike')).toBe(false);
        expect(hasKeyword(s, cat, 'lifelink')).toBe(false);
        expect(calculatePower(s, cat)).toBe(3); // 1/1 → 3/3
    });

    it('+1 (elk): an artifact target becomes a 3/3 creature', () => {
        let s = makeState({ battlefield: { player_1: [walker('oko', 4), artifact('petal', 'lotus_petal')], player_2: [] } });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'elk', targets: ['petal'] }).state);
        const petal = s.fields.battlefield.player_1!.find(c => c.id === 'petal')!;
        expect(isCreatureNow(s, petal)).toBe(true);
        expect(calculatePower(s, petal)).toBe(3);
    });

    it('+1 (elk): requires an artifact or creature target', () => {
        const s = makeState({ battlefield: { player_1: [walker('oko', 4)], player_2: [] } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'elk', targets: [] }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'elk', targets: ['nope'] }).error).toBeTruthy();
    });

    it('−5 (swap): exchanges control of your artifact and their small creature; Oko dies at 0 loyalty', () => {
        let s = makeState({ battlefield: {
            player_1: [walker('oko', 5), artifact('petal', 'lotus_petal')],
            player_2: [creature('frog', 'grizzly_bears')], // 2/2, power ≤ 3
        } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'swap', targets: ['petal', 'frog'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(findEntity(s, 'petal')!.playerId).toBe('player_2'); // my artifact went to them
        expect(findEntity(s, 'frog')!.playerId).toBe('player_1');  // their creature came to me
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'oko')).toBe(false); // 5 − 5 = 0 → dead
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'oko')).toBe(true);
    });

    it('−5 (swap): rejects an opposing creature with power greater than 3', () => {
        const s = makeState({ battlefield: {
            player_1: [walker('oko', 5), artifact('petal', 'lotus_petal')],
            player_2: [creature('big', 'oliphaunt')], // 6/4
        } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'swap', targets: ['petal', 'big'] }).error).toBeTruthy();
    });

    it('only one loyalty ability per turn (the once-per-turn latch)', () => {
        let s = makeState({ battlefield: { player_1: [walker('oko', 4), creature('bear', 'grizzly_bears')], player_2: [] } });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'feast' }).state);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'elk', targets: ['bear'] }).error).toBeTruthy();
    });
});
