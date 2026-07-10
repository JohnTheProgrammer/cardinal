// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 10b (batch 2) — hybrid mana, companions, keyed pools, temp-copies', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('hybrid pips pay with EITHER color ({1}{W/B}{W/B} Lurrus from BB, WW, or WB)', () => {
        for (const pool of ['CWW', 'CBB', 'CWB']) {
            let s = makeState({
                floating: { player_1: pool, player_2: '' },
                hand: { player_1: [mtgCard('lurrus', 'lurrus_of_the_dream_den')], player_2: [] },
            });
            const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lurrus' });
            expect(r.error).toBeUndefined();
            s = r.state;
            expect(s.counters.floating_mana.player_1).toBe('');
        }
        // And a pool that CANNOT cover the hybrid pips is refused.
        const bad = makeState({
            floating: { player_1: 'CUU', player_2: '' },
            hand: { player_1: [mtgCard('lurrus', 'lurrus_of_the_dream_den')], player_2: [] },
        });
        expect(act(bad, 'CAST_SPELL', 'player_1', { cardId: 'lurrus' }).error).toBeTruthy();
    });

    it("Lurrus: one graveyard recast of a cheap permanent per turn (method 'dreamden')", () => {
        let s = makeState({
            floating: { player_1: 'CUU', player_2: '' },
            graveyard: { player_1: [mtgCard('dead1', 'spectral_sailor'), mtgCard('dead2', 'hired_claw')], player_2: [] },
            battlefield: { player_1: [readyCreature('lurrus', 'lurrus_of_the_dream_den')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dead1', method: 'dreamden' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'dead1')).toBe(true);
        // Once per turn: the second recast is latched off.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'dead2', method: 'dreamden' }).error)
            .toMatch(/already been used/i);
    });

    it("a STOLEN creature that dies goes to its OWNER's graveyard, not the controller's (CR 400.3)", () => {
        // player_1 (active player, has priority) controls player_2's Spectral Sailor
        // (Dack Fayden / Threaten): owner stays player_2 while it sits on player_1's
        // battlefield. player_1 bolts their own stolen creature.
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [{ ...readyCreature('sailor', 'spectral_sailor'), owner: 'player_2' } as MtgCardInstance], player_2: [] },
            hand: { player_1: [mtgCard('bolt', 'burst_lightning')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['sailor'] }).state;
        s = drainStack(s); // 2 damage kills the 1/1; CREATURE_DIED routes the zone move
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);  // OWNER
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sailor')).toBe(false); // NOT controller
    });

    it("Serra Paragon: one graveyard recast of a permanent MV<=3 per turn (method 'paragon'), stamps the rider", () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            graveyard: { player_1: [mtgCard('gy1', 'spectral_sailor'), mtgCard('gy2', 'hired_claw')], player_2: [] },
            battlefield: { player_1: [readyCreature('serra', 'serra_paragon')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gy1', method: 'paragon' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const sailor = s.fields.battlefield.player_1!.find(c => c.id === 'gy1');
        expect(sailor).toBeDefined();
        // the exile-and-gain rider was granted as it entered (an exile_on_death replacement on it)
        expect((s.effects ?? []).some(e => e.key === 'exile_on_death' && (e as { targetId?: string }).targetId === 'gy1')).toBe(true);
        // once per turn: a second paragon recast is latched off
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gy2', method: 'paragon' }).error)
            .toMatch(/already been used/i);
    });

    it('Serra Paragon: rejects MV>3 permanents and non-permanents from the graveyard', () => {
        const s = makeState({
            floating: { player_1: 'WWWW', player_2: '' },
            graveyard: { player_1: [mtgCard('big', 'serra_paragon'), mtgCard('inst', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('serra', 'serra_paragon')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'big', method: 'paragon' }).error).toMatch(/mana value greater than 3/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'inst', method: 'paragon' }).error).toMatch(/not a permanent/i);
    });

    it('Serra Paragon rider: a recast permanent that dies is EXILED and its controller gains 2 life', () => {
        let s = makeState({
            floating: { player_1: 'UR', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            graveyard: { player_1: [mtgCard('gy1', 'spectral_sailor')], player_2: [] },
            battlefield: { player_1: [readyCreature('serra', 'serra_paragon')], player_2: [] },
            hand: { player_1: [mtgCard('bolt', 'burst_lightning')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gy1', method: 'paragon' }).state;
        s = drainStack(s); // sailor resolves onto the battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gy1')).toBe(true);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['gy1'] }).state; // 2 dmg kills the 1-toughness flyer
        s = drainStack(s); // burst resolves, sailor dies, the rider replaces death with exile
        expect(s.fields.exile.player_1!.some(c => c.id === 'gy1')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gy1')).toBe(false);
        expect(s.counters.health.player_1).toBe(22);
    });

    it('Serra Paragon: plays a land from the graveyard (viaParagon), sharing the latch with the spell recast', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            graveyard: { player_1: [mtgCard('land', 'island'), mtgCard('gy', 'spectral_sailor')], player_2: [] },
            battlefield: { player_1: [readyCreature('serra', 'serra_paragon')], player_2: [] },
        });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'land', viaParagon: true });
        expect(r.error).toBeUndefined();
        s = r.state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'land');
        expect(land).toBeDefined();
        // the rider is granted to the land too (inert unless it becomes a creature, but present)
        expect((s.effects ?? []).some(e => e.key === 'exile_on_death' && (e as { targetId?: string }).targetId === 'land')).toBe(true);
        // the shared latch is spent — no spell recast this turn
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gy', method: 'paragon' }).error)
            .toMatch(/already been used/i);
    });

    it('Serra Paragon rider: a recast NON-CREATURE permanent that is destroyed is EXILED (via MOVE_ENTITY), controller gains 2 life', () => {
        let s = makeState({
            floating: { player_1: 'UR', player_2: '' }, // abrade = {1}{R}; mox recast is free
            health: { player_1: 20, player_2: 20 },
            graveyard: { player_1: [mtgCard('mox', 'mox_pearl')], player_2: [] },
            battlefield: { player_1: [readyCreature('serra', 'serra_paragon')], player_2: [] },
            hand: { player_1: [mtgCard('ab', 'abrade')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mox', method: 'paragon' }).state; // MV0 artifact, free
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mox')).toBe(true);
        // the rider is a replacement on the artifact even though it is not a creature
        expect((s.effects ?? []).some(e => e.key === 'exile_on_death' && (e as { targetId?: string }).targetId === 'mox')).toBe(true);
        // Destroy it (a non-creature leaves via a raw MOVE_ENTITY→graveyard, NOT CREATURE_DIED)
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ab', targets: ['mox'], options: ['smash'], optionTargets: { smash: ['mox'] } }).state;
        s = drainStack(s);
        expect(s.fields.exile.player_1!.some(c => c.id === 'mox')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mox')).toBe(false);
        expect(s.counters.health.player_1).toBe(22);
    });

    it('Zirda: non-mana activated abilities cost {2} less, never below one mana', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            battlefield: { player_1: [
                readyCreature('zirda', 'zirda_the_dawnwaker'),
                readyCreature('claw', 'hired_claw'), // {1}{R}: +1/+1 counter
            ], player_2: [] },
        });
        // Hired Claw's pump gates on an opponent losing life this turn — satisfy
        // it so this test can isolate Zirda's cost reduction.
        s.counters.life_lost_this_turn = { player_1: 0, player_2: 1 };
        // Hired Claw's {1}{R} pump: the {1} is shaved, the floor keeps {R}.
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'pump' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe(''); // paid R, not 1R
    });

    it('Lutri copies your spell on entry (flash), with a retarget offer', () => {
        let s = makeState({
            activePlayerId: 'player_1',
            floating: { player_1: 'RCUU', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock'), mtgCard('lutri', 'lutri_the_spellchaser')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        // Holding priority, flash in Lutri while Shock is on the stack.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lutri' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Lutri resolves: echo choice
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3) before posting its choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spell: 'shk' } }).state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['player_1'] } }).state; // retarget the copy at SELF
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // copy resolves
        expect(s.counters.health.player_1).toBe(18);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // original resolves
        expect(s.counters.health.player_2).toBe(18);
    });

    it('Saheeli: noncreature casts mint Servos; −2 temp-copies an artifact (reverting at cleanup)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [
                ({ ...mtgCard('saheeli', 'saheeli_sublime_artificer'), counters: { loyalty: 5, activations_loyalty: 0 } }) as MtgCardInstance,
                onField('petal', 'lotus_petal', { tapped: false }),
                readyCreature('djinn', 'tempest_djinn'),
            ], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'sa', sourceInstanceId: 'saheeli', sourceTemplateId: 'saheeli_sublime_artificer', kind: 'trigger', key: 'artistry', order: 0 },
        ] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        // artistry now mints the Servo via a STACKED ability (Doomed Traveler
        // pattern, so two Saheelis don't collide); resolve it off the stack.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // artistry ability resolves → Servo
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'servo_token')).toHaveLength(1);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Shock resolves, stack empties

        // −2: the Petal becomes a copy of the Djinn (still an artifact).
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'saheeli', abilityKey: 'mirror_gift', targets: ['petal', 'djinn'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const petal = s.fields.battlefield.player_1!.find(c => c.id === 'petal')!;
        expect(petal.entityId).toBe('tempest_djinn');
        expect(currentTypes(s, petal)).toContain('artifact'); // "in addition"
        // Cleanup reverts it.
        s = passUntil(s, 'upkeep', 'player_2');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'petal')!.entityId).toBe('lotus_petal');
    });

    it('Shifting Woodland: delirium-gated, becomes the graveyard permanent until end of turn', () => {
        let s = makeState({
            floating: { player_1: 'CCGG', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            graveyard: { player_1: [
                mtgCard('g1', 'shock'), mtgCard('g2', 'island'), mtgCard('g3', 'lotus_petal'), mtgCard('g4', 'hired_claw'),
            ], player_2: [] },
            battlefield: { player_1: [onField('wood', 'shifting_woodland', { tapped: false })], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wood', abilityKey: 'shift', targets: ['g4'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'wood')!.entityId).toBe('hired_claw');
        s = passUntil(s, 'upkeep', 'player_2');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'wood')!.entityId).toBe('shifting_woodland');
    });

    it('Balance levels lands, hands, and creatures to the smallest board', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('bal', 'balance')], player_2: [mtgCard('h1', 'island'), mtgCard('h2', 'shock')] },
            battlefield: {
                player_1: [onField('l1', 'island', { tapped: false })],
                player_2: [onField('l2', 'island', { tapped: false }), onField('l3', 'island', { tapped: false }),
                           readyCreature('c1', 'hired_claw'), readyCreature('c2', 'spectral_sailor')],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bal' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // p2 owes: lands down to 1, creatures down to 0, hand down to 0.
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { keep: ['l2'] } }).state;   // lands
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { keep: [] } }).state;        // creatures
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { keep: [] } }).state;        // hand
        expect(s.fields.battlefield.player_2!.map(c => c.id).sort()).toEqual(['l2']);
        expect(s.fields.hand.player_2 ?? []).toHaveLength(0);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it("Bolas's Citadel: cast the top for life, play the top land, and the ten-permanent tribute", () => {
        let s = makeState({
            deck: { player_1: [mtgCard('topshock', 'shock'), mtgCard('topland', 'island'), mtgCard('deep', 'island')], player_2: [] },
            battlefield: { player_1: [onField('citadel', 'bolass_citadel', { tapped: false })], player_2: [] },
        });
        // Cast Shock (MV 1) off the top for 1 life, no mana.
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'topshock', method: 'citadel', targets: ['player_2'] });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.health.player_1).toBe(19);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18);
        // Play the (new) top card as the land drop.
        const pl = act(s, 'PLAY_LAND', 'player_1', { cardId: 'topland' });
        expect(pl.error).toBeUndefined();
        s = pl.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'topland')).toBe(true);

        // The tribute: ten nonland permanents drain each opponent 10.
        let t = makeState({
            battlefield: { player_1: [
                onField('citadel', 'bolass_citadel', { tapped: false }),
                ...Array.from({ length: 10 }, (_, i) => onField(`p${i}`, 'lotus_petal', { tapped: false })),
                onField('land', 'island', { tapped: false }),
            ], player_2: [] },
        });
        expect(act(t, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'citadel', abilityKey: 'tribute',
            payment: { sacrifice: ['p0','p1','p2','p3','p4','p5','p6','p7','p8','land'] } }).error).toMatch(/nonland/i);
        t = act(t, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'citadel', abilityKey: 'tribute',
            payment: { sacrifice: ['p0','p1','p2','p3','p4','p5','p6','p7','p8','p9'] } }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.counters.health.player_2).toBe(10);
    });

    it("Mishra's Workshop mana casts artifacts only", () => {
        let s = makeState({
            hand: { player_1: [mtgCard('jar', 'memory_jar'), mtgCard('djinn', 'tempest_djinn')], player_2: [] },
            battlefield: { player_1: [
                onField('shop', 'mishras_workshop', { tapped: false }),
                onField('shop2', 'mishras_workshop', { tapped: false }),
            ], player_2: [] },
        });
        // {5} Memory Jar: the plan taps both Workshops (CCC + CC of CCC).
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'jar' });
        expect(r.error).toBeUndefined();
        s = r.state;
        // The unspent Workshop 'C' remains artifact-restricted.
        expect(s.counters.floating_mana_artifact.player_1).toBe('C');
        // A creature spell cannot see that mana (UUU unpayable anyway, but
        // even the generic is closed: cast something generic-costed).
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'djinn' }).error).toBeTruthy();
    });

    it('reconfigure (Lion Sash): attached it is no creature and boosts per its counters; unattach re-animates', () => {
        let s = makeState({
            floating: { player_1: 'WCCCC', player_2: '' },
            graveyard: { player_1: [], player_2: [mtgCard('corpse', 'hired_claw')] },
            battlefield: { player_1: [
                readyCreature('sash', 'lion_sash'),
                readyCreature('bear', 'monastery_swiftspear'),
            ], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 's1', sourceInstanceId: 'sash', sourceTemplateId: 'lion_sash', kind: 'modifier', key: 'sash_boost', order: 0 },
            { instanceId: 's2', sourceInstanceId: 'sash', sourceTemplateId: 'lion_sash', kind: 'modifier', key: 'reconfigured', order: 1, targetId: 'sash' },
        ] } as MState;
        // Eat a corpse: +1/+1 counter (permanent card).
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sash', abilityKey: 'consume_grave', targets: ['corpse'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sash')!.counters!.plus1).toBe(1);

        // Attach: the Sash stops being a creature; the bear grows by the counters.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sash', abilityKey: 'reconfigure_attach', targets: ['bear'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const sash = s.fields.battlefield.player_1!.find(c => c.id === 'sash')!;
        expect(currentTypes(s, sash)).not.toContain('creature');
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(2); // 1 + 1 sash counter

        // Unattach: a creature again.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sash', abilityKey: 'reconfigure_unattach' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(currentTypes(s, s.fields.battlefield.player_1!.find(c => c.id === 'sash')!)).toContain('creature');
    });
});
