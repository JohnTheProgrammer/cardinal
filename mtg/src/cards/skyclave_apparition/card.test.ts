// Per-card oracle test for Skyclave Apparition ({1}{W}{W} 2/2 Kor Spirit):
//   ETB — exile up to one target nonland, nontoken permanent you don't control
//         with mana value 4 or less;
//   LTB — the exiled card's owner creates an X/X blue Illusion, X = that card's
//         mana value.
// Cards enter via real casts so registerPrintedAbilities wires the triggers.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, calculatePower, calculateToughness } from '../../tests/harness.js';

const token = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), isToken: true, counters: { tapped: false, summoningSickness: false, damage: 0 } });
const onBf = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } });

/** Cast Skyclave from p1's hand, resolve it, and drain to its ETB seize choice. */
const castToSeize = (s: MState) => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky' }).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    return drainStack(t); // ETB trigger resolves off the stack, posting the seize choice
};

describe('Skyclave Apparition — ETB seize / LTB refund', () => {
    it('seizes on entry and refunds an X/X Illusion to the owner when it leaves', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: 'R' },
            hand: { player_1: [mtgCard('sky', 'skyclave_apparition')], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [], player_2: [onBf('rock', 'mind_stone')] }, // Mind Stone MV 2
        });
        s = castToSeize(s);
        const seize = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } });
        expect(seize.error).toBeUndefined();
        s = seize.state;
        expect(s.fields.exile.player_2!.some(c => c.id === 'rock')).toBe(true);

        // Kill the Apparition with Shock → the Mind Stone's owner (p2) gets a 2/2 Illusion.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['sky'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(s);
        const illusion = s.fields.battlefield.player_2!.find(c => c.entityId === 'illusion_token');
        expect(illusion).toBeDefined();
        expect(calculatePower(s, illusion!)).toBe(2);
        expect(calculateToughness(s, illusion!)).toBe(2);
    });

    it('declining the seize exiles nothing and refunds nothing on leave', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: 'R' },
            hand: { player_1: [mtgCard('sky', 'skyclave_apparition')], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [], player_2: [onBf('rock', 'mind_stone')] },
        });
        s = castToSeize(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state; // decline
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(true); // untouched
        // Kill it — no seized card, so no Illusion.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['sky'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!.some(c => c.entityId === 'illusion_token')).toBe(false);
    });

    it('seize validation: rejects a land, a token, MV>4, and a permanent you control', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' },
            hand: { player_1: [mtgCard('sky', 'skyclave_apparition')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'hired_claw')],
                player_2: [onBf('rock', 'mind_stone'), onBf('ld', 'island'), token('tok', 'hired_claw'), onBf('big', 'griselbrand')],
            },
        });
        s = castToSeize(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ld' } }).error).toMatch(/land/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'tok' } }).error).toMatch(/token/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'big' } }).error).toMatch(/mana value/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mine' } }).error).toMatch(/don't control/i);
        // The legal target resolves.
        const ok = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } });
        expect(ok.error).toBeUndefined();
        expect(ok.state.fields.exile.player_2!.some(c => c.id === 'rock')).toBe(true);
    });

    it('MV 0 exiled card refunds a 0/0 Illusion that dies to state-based actions', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: 'R' },
            hand: { player_1: [mtgCard('sky', 'skyclave_apparition')], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [], player_2: [onBf('petal', 'lotus_petal')] }, // MV 0
        });
        s = castToSeize(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'petal' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['sky'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(s);
        // A 0/0 was created but state-based actions put it in the graveyard.
        expect(s.fields.battlefield.player_2!.some(c => c.entityId === 'illusion_token')).toBe(false);
    });

    // BATCHED LTB: a Wrath of God destroys both Apparitions in ONE event — the two
    // relinquish triggers each mint an Illusion for the owner, and the token mints
    // must carry distinct ids (mintCreatureTokens uniq=index) per §4.1a.
    it('two Apparitions wrathed together each refund an Illusion (distinct mints)', () => {
        let s = makeState({
            floating: { player_1: 'WWWWWWWWCCCC', player_2: '' },
            hand: { player_1: [mtgCard('sky1', 'skyclave_apparition'), mtgCard('sky2', 'skyclave_apparition'), mtgCard('wr', 'wrath_of_god')], player_2: [] },
            battlefield: { player_1: [], player_2: [onBf('rock', 'mind_stone'), onBf('ring', 'sol_ring')] }, // MV 2 and MV 1
        });
        // Cast + seize with each Apparition in turn.
        for (const [sky, tgt] of [['sky1', 'rock'], ['sky2', 'ring']] as const) {
            let t = act(s, 'CAST_SPELL', 'player_1', { cardId: sky }).state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
            t = drainStack(t);
            const seize = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { target: tgt } });
            expect(seize.error).toBeUndefined();
            s = seize.state;
        }
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['ring', 'rock']);

        // Wrath: both Apparitions leave in one batch.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wr' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        const illusions = s.fields.battlefield.player_2!.filter(c => c.entityId === 'illusion_token');
        expect(illusions).toHaveLength(2);
        expect(new Set(illusions.map(c => c.id)).size).toBe(2); // distinct token ids, no collision
        expect(illusions.map(c => calculatePower(s, c)).sort()).toEqual([1, 2]); // X = each exiled card's MV
    });
});
