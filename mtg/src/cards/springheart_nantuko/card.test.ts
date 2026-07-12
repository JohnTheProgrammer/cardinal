// Per-card oracle test for Springheart Nantuko.
// "Bestow {1}{G}. Enchanted creature gets +1/+1. Landfall — Whenever a land you
//  control enters, you may pay {1}{G} if this permanent is attached to a
//  creature you control. If you do, create a token that's a copy of that
//  creature. If you didn't create a token this way, create a 1/1 green Insect."
// (Bestow/landfall are also batch-covered in the wave suite
//  tests/bestow-springheart-nantuko-detective.test.ts — this is the co-located
//  per-card tier; overlap is intentional, not a conflict.)
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

describe('Springheart Nantuko — bestow aura + landfall token maker', () => {
    const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
    const landfallChoices = (s: MState) => s.fields.pending_choices.filter(c => c.entityId === 'springheart_nantuko_landfall_pay');
    const insects = (s: MState) => s.fields.battlefield.player_1!.filter(c => c.entityId === 'green_insect_token');

    it('cast normally → a 1/1 unattached creature; landfall while unattached makes a 1/1 Insect', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('sh', 'springheart_nantuko'), mtgCard('forest1', 'forest')], player_2: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh' }).state);
        const sh = s.fields.battlefield.player_1!.find(c => c.id === 'sh')!;
        expect(isCreatureNow(s, sh)).toBe(true);
        expect(sh.counters?.attachedTo ?? '').toBe('');
        // Landfall with nothing enchanted → straight to a 1/1 Insect, no pay choice.
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'forest1' }).state);
        expect(landfallChoices(s)).toHaveLength(0);
        expect(insects(s)).toHaveLength(1);
    });

    it('bestow → an Aura (not a creature) that pumps its host +1/+1', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('sh', 'springheart_nantuko')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', method: 'bestow', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        const sh = s.fields.battlefield.player_1!.find(c => c.id === 'sh')!;
        expect(sh.counters?.attachedTo).toBe('bear');
        expect(isCreatureNow(s, sh)).toBe(false);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(3);
        expect(calculateToughness(s, bear)).toBe(3);
    });

    it('landfall attached, pay {1}{G} → a token copy of the enchanted creature (mana spent)', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('sh', 'springheart_nantuko'), mtgCard('forest1', 'forest')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', method: 'bestow', targets: ['bear'] }).state); // GG left
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'forest1' }).state);
        expect(landfallChoices(s)).toHaveLength(1);
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: true } });
        expect(r.error).toBeUndefined();
        s = r.state;
        const copies = s.fields.battlefield.player_1!.filter(c => c.entityId === 'grizzly_bears' && (c as MtgCardInstance).isToken);
        expect(copies).toHaveLength(1);
        expect(calculatePower(s, copies[0]!)).toBe(2);
        expect(insects(s)).toHaveLength(0);              // paid → copy, not an Insect
        expect(s.counters.floating_mana.player_1).toBe(''); // the {1}{G} was spent
    });

    it('landfall attached, decline (pay:false) → a 1/1 Insect; and pay:true is rejected when unpayable', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' }, // only enough for bestow; nothing left to pay landfall
            hand: { player_1: [mtgCard('sh', 'springheart_nantuko'), mtgCard('forest1', 'forest')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', method: 'bestow', targets: ['bear'] }).state); // no mana left
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'forest1' }).state);
        expect(landfallChoices(s)).toHaveLength(1);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: true } }).error).toMatch(/cannot pay/i);
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: false } });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(insects(s)).toHaveLength(1);
    });

    it('BATCHED: two bestowed Springhearts + one land → both landfall triggers fire (ordered), two Insects', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('shA', 'springheart_nantuko'), mtgCard('shB', 'springheart_nantuko'), mtgCard('forest1', 'forest')], player_2: [] },
            battlefield: { player_1: [readyCreature('bearA', 'grizzly_bears'), readyCreature('bearB', 'grizzly_bears')], player_2: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shA', method: 'bestow', targets: ['bearA'] }).state);
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shB', method: 'bestow', targets: ['bearB'] }).state);
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'forest1' });
        expect(r.error).toBeUndefined();
        s = r.state;
        // Two same-controller landfall triggers off ONE land entry → order choice.
        expect(s.fields.pending_choices.some(c => c.entityId === 'order_triggers')).toBe(true);
        // Drain, declining each pay choice → two 1/1 Insects (no mana spent).
        s = drainStack(s, (st, pc) => pc.entityId === 'springheart_nantuko_landfall_pay'
            ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { pay: false } }).state : null);
        expect(insects(s)).toHaveLength(2);
    });
});
