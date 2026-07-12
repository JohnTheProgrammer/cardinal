// Per-card oracle test for Master of Death:
//   When this creature enters, surveil 2.
//   At the beginning of your upkeep, if this card is in your graveyard, you may
//   pay 1 life. If you do, return it to your hand.
import { MState, mtgCard, makeState, act, drainStack, passUntil, MtgCardInstance } from '../../tests/harness.js';

const studyRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'master_of_death', key: 'study', kind: 'trigger', order: 0 });
const hauntRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'master_of_death', key: 'haunt', kind: 'trigger', order: 0 });
const inGrave = (id: string, owner: string): MtgCardInstance =>
    ({ ...mtgCard(id, 'master_of_death'), owner });

const findRise = (s: MState) => s.fields.pending_choices.find(c => c.entityId!.includes('rise'));
const answerRise = (s: MState, rise: boolean, chooser: string) =>
    act(s, 'SUBMIT_CHOICE', chooser, { answer: { rise } });

describe('Master of Death', () => {
    it('ETB surveil 2: bins the top two or keeps them on top', () => {
        let s = makeState({
            floating: { player_1: 'CUB', player_2: '' }, // 1UB
            deck: { player_1: [mtgCard('t0', 'island'), mtgCard('t1', 'mountain'), mtgCard('t2', 'plains')], player_2: [] },
            hand: { player_1: [mtgCard('mod', 'master_of_death')], player_2: [] },
        });
        // Cast for real so the surveil trigger registers & fires.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mod' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const surveil = findSurveil(s);
        expect(surveil).toBeDefined();
        // Bin the top card, keep the other on top.
        const seen = (s.fields.deck.player_1 || []).slice(0, surveil!.counters!.n as number).map(c => c.id);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { bin: [seen[0]], top: [seen[1]] } }).state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === seen[0])).toBe(true);
        expect(s.fields.deck.player_1![0]!.id).toBe(seen[1]);
    });

    it('upkeep in graveyard: pay 1 life to return it to hand', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'untap',
            health: { player_1: 20, player_2: 20 },
            deck: { player_1: [mtgCard('pd', 'island')], player_2: [] },
            graveyard: { player_1: [inGrave('mod', 'player_1')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), hauntRow('haunt_mod', 'mod')] } as MState;
        s = drainStack(passUntil(s, 'upkeep', 'player_1'));
        const rise = findRise(s);
        expect(rise).toBeDefined();
        s = drainStack(answerRise(s, true, rise!.counters!.chooser as string).state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'mod')).toBe(true); // returned
        expect(s.counters.health.player_1).toBe(19); // paid 1 life
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mod')).toBe(false);
    });

    it('upkeep in graveyard: decline keeps it in the graveyard at full life', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'untap',
            deck: { player_1: [mtgCard('pd', 'island')], player_2: [] },
            graveyard: { player_1: [inGrave('mod', 'player_1')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), hauntRow('haunt_mod', 'mod')] } as MState;
        s = drainStack(passUntil(s, 'upkeep', 'player_1'));
        const rise = findRise(s);
        expect(rise).toBeDefined();
        s = drainStack(answerRise(s, false, rise!.counters!.chooser as string).state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mod')).toBe(true); // stays
        expect(s.counters.health.player_1).toBe(20); // no life paid
    });

    it('does NOT trigger on the opponent\'s upkeep', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'untap',
            deck: { player_1: [], player_2: [mtgCard('pd', 'mountain')] },
            graveyard: { player_1: [inGrave('mod', 'player_1')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), hauntRow('haunt_mod', 'mod')] } as MState;
        s = drainStack(passUntil(s, 'upkeep', 'player_2'));
        expect(findRise(s)).toBeUndefined();
    });

    it('BATCHED: two copies in the graveyard each offer their own return at one upkeep', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'untap',
            health: { player_1: 20, player_2: 20 },
            deck: { player_1: [mtgCard('pd', 'island')], player_2: [] },
            graveyard: { player_1: [inGrave('mod1', 'player_1'), inGrave('mod2', 'player_1')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), hauntRow('haunt_mod1', 'mod1'), hauntRow('haunt_mod2', 'mod2')] } as MState;
        s = passUntil(s, 'upkeep', 'player_1');

        let offers = 0;
        s = drainStack(s, (st, pc) => {
            if (pc.entityId!.includes('rise')) {
                offers++;
                return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { rise: true } }).state;
            }
            return null;
        });
        expect(offers).toBe(2); // both copies offered independently
        expect(s.fields.hand.player_1!.filter(c => c.entityId === 'master_of_death').length).toBe(2);
        expect(s.counters.health.player_1).toBe(18); // paid 1 life each — relative adds, not stale
    });
});

function findSurveil(s: MState) {
    return s.fields.pending_choices.find(c => c.entityId === 'surveil_bin');
}
