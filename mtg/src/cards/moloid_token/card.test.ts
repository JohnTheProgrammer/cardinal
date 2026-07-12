// Per-card oracle test for the Moloid token. Minted by Mole Man, Moloid
// Master's landfall: "create a 1/1 green Minion creature token named Moloid
// with 'Whenever this token attacks, you may mill a card.'" The token's own
// attack trigger is verified here through a REAL declare-attackers dispatch
// (the token only gets registerPrintedAbilities by entering for real, which
// the mole_man landfall mint does).
import { MState, mtgCard, makeState, act, drainStack, declareAttackers, passUntil, calculatePower, calculateToughness, instanceColors, currentTypes, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

describe('Moloid token (minted by Mole Man, Moloid Master)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const landfallRow = (iid: string, src: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'mole_man', kind: 'trigger' as const, key: 'burrow', order: 0 });

    it('landfall mints a 1/1 green Minion creature token with no summoning-sickness-bypassing keywords', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('mm', 'mole_man')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'mm')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state);

        const moloid = s.fields.battlefield.player_1!.find(c => c.entityId === 'moloid_token')! as MtgCardInstance;
        expect(moloid).toBeDefined();
        expect(currentTypes(s, moloid)).toEqual(['creature']);
        expect(currentSubtypes(s, moloid)).toEqual(['Minion']);
        expect(calculatePower(s, moloid)).toBe(1);
        expect(calculateToughness(s, moloid)).toBe(1);
        expect(instanceColors(moloid)).toEqual(['G']);
        expect(moloid.name).toBe('Moloid');
    });

    it("the token's own attack trigger offers to mill a card — accepting mills the top card", () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [onField('mm', 'mole_man')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'mm')] } as MState;
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' }).state);
        const moloidId = s.fields.battlefield.player_1!.find(c => c.entityId === 'moloid_token')!.id;

        // Clear summoning sickness by hand so it can attack (the mint itself
        // doesn't give haste — only real turn-passage would, which we skip here
        // to isolate the mill choice behavior).
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === moloidId ? { ...c, counters: { ...c.counters, summoningSickness: false } } : c) } } } as MState;

        s = passUntil(s, 'combat_attackers', 'player_1');
        const declare = declareAttackers(s, 'player_1', [moloidId]);
        expect(declare.error).toBeUndefined();
        s = drainStack(declare.state);

        const grind = s.fields.pending_choices.find(c => c.entityId === 'moloid_token_grind');
        expect(grind).toBeDefined();
        const mill = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { mill: true } });
        expect(mill.error).toBeUndefined();
        s = drainStack(mill.state);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['d1']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['d2']);
    });

    it("declining the mill leaves the library untouched (it's optional — 'you MAY mill')", () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('mm', 'mole_man')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'mm')] } as MState;
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' }).state);
        const moloidId = s.fields.battlefield.player_1!.find(c => c.entityId === 'moloid_token')!.id;
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === moloidId ? { ...c, counters: { ...c.counters, summoningSickness: false } } : c) } } } as MState;

        s = passUntil(s, 'combat_attackers', 'player_1');
        s = drainStack(declareAttackers(s, 'player_1', [moloidId]).state);
        const decline = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { mill: false } });
        expect(decline.error).toBeUndefined();
        s = drainStack(decline.state);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['d1']); // untouched
        expect(s.fields.graveyard.player_1!).toHaveLength(0);
    });

    // BATCHED (project convention): two Moloids attacking in the SAME
    // declare-attackers event must each get their own independent "may mill"
    // choice — no id collision between the two postChoice calls sharing one
    // `entity_seq` snapshot (spec §4.1a), and both must resolve.
    it('two Moloids attacking together each post an independent mill choice; accepting both mills two cards', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: {
                player_1: [onField('m1', 'moloid_token'), onField('m2', 'moloid_token')],
                player_2: [],
            },
        });
        s = {
            ...s,
            effects: [
                ...(s.effects ?? []),
                { instanceId: 'delve_m1', sourceInstanceId: 'm1', sourceTemplateId: 'moloid_token', kind: 'trigger', key: 'delve', order: 0 },
                { instanceId: 'delve_m2', sourceInstanceId: 'm2', sourceTemplateId: 'moloid_token', kind: 'trigger', key: 'delve', order: 0 },
            ] as NonNullable<MState['effects']>,
        };
        const declare = declareAttackers(s, 'player_1', ['m1', 'm2']);
        expect(declare.error).toBeUndefined();
        s = drainStack(declare.state); // resolves order_triggers, stops at the first grind choice

        let milled = 0;
        for (let i = 0; i < 5 && s.fields.pending_choices[0]?.entityId === 'moloid_token_grind'; i++) {
            const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { mill: true } });
            expect(r.error).toBeUndefined();
            s = drainStack(r.state);
            milled++;
        }
        expect(milled).toBe(2); // both Moloids' choices resolved, not just one
        expect(s.fields.graveyard.player_1!).toHaveLength(2);
        expect(s.fields.deck.player_1!).toHaveLength(0);
    });
});
