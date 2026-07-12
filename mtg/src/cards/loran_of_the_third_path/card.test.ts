// Per-card oracle test for Loran of the Third Path. Oracle:
//   Vigilance
//   When Loran enters, destroy up to one target artifact or enchantment.
//   {T}: You and target opponent each draw a card.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;

/** Cast Loran (2W) from hand and let it resolve onto the battlefield so its
 *  printed ETB trigger actually registers and fires. */
function castLoran(s: MState): MState {
    s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lo' }).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Loran resolves → ETB trigger
    return s;
}

describe('Loran of the Third Path', () => {
    it('has vigilance', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('lo', 'loran_of_the_third_path')], player_2: [] },
        });
        s = castLoran(s);
        const lo = s.fields.battlefield.player_1!.find(c => c.id === 'lo')!;
        expect(hasKeyword(s, lo, 'vigilance')).toBe(true);
    });

    // ── ETB: destroy up to one artifact or enchantment ───────────────────────
    it('ETB destroy arm: the chosen artifact is destroyed', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('lo', 'loran_of_the_third_path')], player_2: [] },
            battlefield: { player_1: [], player_2: [artifact('mv', 'mana_vault')] },
        });
        s = castLoran(s);
        const aim = s.fields.pending_choices.find(c => c.entityId?.includes('aim'));
        expect(aim).toBeDefined();
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mv' } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'mv')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'mv')).toBe(true);
    });

    it('ETB can hit an enchantment too', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('lo', 'loran_of_the_third_path')], player_2: [] },
            battlefield: { player_1: [], player_2: [artifact('gb', 'goblin_bombardment')] }, // enchantment
        });
        s = castLoran(s);
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'gb' } }).state);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'gb')).toBe(true);
    });

    it('ETB decline arm ("up to one"): passing null destroys nothing without error', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('lo', 'loran_of_the_third_path')], player_2: [] },
            battlefield: { player_1: [], player_2: [artifact('mv', 'mana_vault')] },
        });
        s = castLoran(s);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'mv')).toBe(true); // spared
    });

    it('ETB empty universe: with no artifact or enchantment, no choice is posted', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('lo', 'loran_of_the_third_path')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('b', 'grizzly_bears')] },
        });
        s = castLoran(s);
        expect(s.fields.pending_choices.some(c => c.entityId?.includes('aim'))).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'lo')).toBe(true); // still entered fine
    });

    // ── {T}: parley — you and target opponent each draw ──────────────────────
    it('parley: BOTH you and the target opponent draw a card, and Loran taps', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('lo', 'loran_of_the_third_path')], player_2: [] },
            deck: {
                player_1: [mtgCard('p1a', 'island'), mtgCard('p1b', 'island')],
                player_2: [mtgCard('p2a', 'mountain'), mtgCard('p2b', 'mountain')],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lo', abilityKey: 'parley', targets: ['player_2'] });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.hand.player_1).toHaveLength(1);
        expect(s.fields.hand.player_2).toHaveLength(1);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'lo')!.counters!.tapped).toBe(true);
    });

    it('parley requires a target player', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('lo', 'loran_of_the_third_path')], player_2: [] },
            deck: { player_1: [mtgCard('p1a', 'island')], player_2: [mtgCard('p2a', 'mountain')] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lo', abilityKey: 'parley', targets: [] }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'lo', abilityKey: 'parley', targets: ['nobody'] }).error).toBeTruthy();
    });
});
