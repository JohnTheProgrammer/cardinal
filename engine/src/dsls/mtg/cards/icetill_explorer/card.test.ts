import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

const triggerRow = (sourceId: string) =>
    ({ instanceId: `delve_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'icetill_explorer',
       kind: 'trigger' as const, key: 'delve', order: 0 });
const withTrigger = (s: MState, sourceId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []), triggerRow(sourceId)] } as MState);

describe('Icetill Explorer', () => {
    it('grants an additional land drop — a second land play in a turn succeeds', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('ie', 'icetill_explorer')], player_2: [] },
            hand: { player_1: [mtgCard('l1', 'island'), mtgCard('l2', 'mountain')], player_2: [] },
        });
        const s1 = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' });
        expect(s1.error).toBeUndefined();
        const s2 = act(s1.state, 'PLAY_LAND', 'player_1', { cardId: 'l2' });
        expect(s2.error).toBeUndefined(); // second land drop allowed
        expect(s2.state.fields.battlefield.player_1!.some(c => c.id === 'l2')).toBe(true);
    });

    it('landfall: milling a card when a land you control enters', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('ie', 'icetill_explorer')], player_2: [] },
            hand: { player_1: [mtgCard('l1', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('m1', 'mountain')], player_2: [] },
        });
        s = withTrigger(s, 'ie');
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' }).state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'm1')).toBe(true); // milled
        expect(s.fields.deck.player_1).toHaveLength(0);
    });

    it('can play a land from the graveyard', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('ie', 'icetill_explorer')], player_2: [] },
            graveyard: { player_1: [mtgCard('l1', 'island')], player_2: [] },
        });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.battlefield.player_1!.some(c => c.id === 'l1')).toBe(true);
        expect(res.state.fields.graveyard.player_1!.some(c => c.id === 'l1')).toBe(false);
    });
});
