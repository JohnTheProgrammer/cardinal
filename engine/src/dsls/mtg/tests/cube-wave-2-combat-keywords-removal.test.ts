// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 2 — combat keywords & removal', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('deathtouch: any marked damage is lethal (combat, both directions)', () => {
        // 1/1 deathtouch Strix blocks a vanilla 4/4: Strix dies to real
        // lethal, the 4/4 dies to 1 deathtouch damage.
        mtgDsl.cards!.test_bear = { id: 'test_bear', name: 'Test Bear', types: ['creature'], power: 4, toughness: 4 };
        try {
            let s = makeState({
                activePlayerId: 'player_2', phaseId: 'combat_attackers', priority: 'player_2',
                battlefield: {
                    player_1: [readyCreature('strix', 'baleful_strix')],
                    player_2: [readyCreature('bear', 'test_bear')],
                },
            });
            s = declareAttackers(s, 'player_2', ['bear']).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // → blockers (defender p1 priority)
            s = declareBlockers(s, 'player_1', [{ blockerId: 'strix', attackerId: 'bear' }]).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // active player (attacker) gets priority first (CR 509.4a)
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // → damage
            expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('strix');
            expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bear'); // 1 damage + deathtouch
        } finally {
            delete mtgDsl.cards!.test_bear;
        }
    });

    it('lifelink gains through the cant_gain_life gate', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('gris', 'griselbrand')], player_2: [] },
        });
        s = declareAttackers(s, 'player_1', ['gris']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage
        expect(s.counters.health.player_2).toBe(13); // 7 combat damage
        expect(s.counters.health.player_1).toBe(27); // lifelink

        // Same attack with the gate latched: damage lands, no gain.
        let blocked = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('gris', 'griselbrand')], player_2: [] },
        });
        blocked.counters.cant_gain_life.player_1 = true;
        blocked = declareAttackers(blocked, 'player_1', ['gris']).state;
        blocked = act(blocked, 'EXCHANGE_PRIORITY', 'player_1').state;
        blocked = act(blocked, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        blocked = declareBlockers(blocked, 'player_2', []).state; // no blocks
        blocked = act(blocked, 'EXCHANGE_PRIORITY', 'player_1').state;
        blocked = act(blocked, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(blocked.counters.health.player_1).toBe(20);
    });

    it('synthetic keywords: defender cannot attack; menace demands 2+ blockers; reach blocks flyers', () => {
        mtgDsl.cards!.test_wall = { id: 'test_wall', name: 'Test Wall', types: ['creature'], power: 0, toughness: 4, defender: true, reach: true };
        mtgDsl.cards!.test_menace = { id: 'test_menace', name: 'Test Menace', types: ['creature'], power: 2, toughness: 2, menace: true };
        try {
            const s0 = makeState({ phaseId: 'combat_attackers',
                battlefield: { player_1: [readyCreature('wall', 'test_wall')], player_2: [] } });
            expect(declareAttackers(s0, 'player_1', ['wall']).error).toContain('defender');

            let s = makeState({
                activePlayerId: 'player_2', phaseId: 'combat_attackers', priority: 'player_2',
                battlefield: {
                    player_1: [readyCreature('wall', 'test_wall'), readyCreature('sailor', 'spectral_sailor')],
                    player_2: [readyCreature('men', 'test_menace'), readyCreature('spear', 'monastery_swiftspear')],
                },
            });
            s = declareAttackers(s, 'player_2', ['men', 'spear']).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            expect(declareBlockers(s, 'player_1', [{ blockerId: 'wall', attackerId: 'men' }]).error)
                .toContain('menace');
            // Two blockers on the menace attacker is legal.
            expect(declareBlockers(s, 'player_1', [
                { blockerId: 'wall', attackerId: 'men' }, { blockerId: 'sailor', attackerId: 'men' },
            ]).error).toBeUndefined();
            // Reach: the wall may block the flying Spectral Sailor... (sailor
            // is 1/1 flying — attack with it instead to check the pairing).
            const s2 = makeState({
                activePlayerId: 'player_2', phaseId: 'combat_attackers', priority: 'player_2',
                battlefield: {
                    player_1: [readyCreature('wall', 'test_wall')],
                    player_2: [readyCreature('flyer', 'spectral_sailor')],
                },
            });
            let s3 = declareAttackers(s2, 'player_2', ['flyer']).state;
            s3 = act(s3, 'EXCHANGE_PRIORITY', 'player_2').state;
            s3 = act(s3, 'EXCHANGE_PRIORITY', 'player_1').state;
            expect(declareBlockers(s3, 'player_1', [{ blockerId: 'wall', attackerId: 'flyer' }]).error)
                .toBeUndefined();
        } finally {
            delete mtgDsl.cards!.test_wall;
            delete mtgDsl.cards!.test_menace;
        }
    });

    it('indestructible: survives Wrath and lethal damage, but not 0 toughness (Deluge)', () => {
        mtgDsl.cards!.test_indestructible = { id: 'test_indestructible', name: 'Test Golem', types: ['creature'], power: 4, toughness: 4, indestructible: true };
        try {
            let s = makeState({
                floating: { player_1: 'WWWW', player_2: '' },
                hand: { player_1: [mtgCard('wrath', 'wrath_of_god')], player_2: [] },
                battlefield: { player_1: [], player_2: [readyCreature('golem', 'test_indestructible'), readyCreature('sailor', 'spectral_sailor')] },
            });
            s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wrath' }).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
            expect(s.fields.battlefield.player_2!.map(c => c.id)).toEqual(['golem']); // sailor swept, golem stands

            // Toxic Deluge X=4: -4/-4 → toughness 0 kills even indestructible.
            let d = makeState({
                health: { player_1: 20, player_2: 20 },
                floating: { player_1: 'CCB', player_2: '' },
                hand: { player_1: [mtgCard('deluge', 'toxic_deluge')], player_2: [] },
                battlefield: { player_1: [], player_2: [readyCreature('golem', 'test_indestructible')] },
            });
            d = act(d, 'CAST_SPELL', 'player_1', { cardId: 'deluge', x: 4 }).state;
            expect(d.counters.health.player_1).toBe(16); // paid X=4 life
            d = act(d, 'EXCHANGE_PRIORITY', 'player_1').state;
            d = act(d, 'EXCHANGE_PRIORITY', 'player_2').state;
            expect(d.fields.graveyard.player_2!.map(c => c.id)).toContain('golem'); // 704.5f
        } finally {
            delete mtgDsl.cards!.test_indestructible;
        }
    });

    it('Bitter Triumph: the printed cost alone is not castable — a method must pick the additional cost', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('bt', 'bitter_triumph'), mtgCard('spare', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', targets: ['sailor'] }).error)
            .toContain('requires choosing a cost');
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', targets: ['sailor'], method: 'discard', payment: { discard: ['spare'] } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('spare');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('sailor');
    });

    it('BATCHED: one draw fires Sheoldred (p1) and Orcish Bowmasters (p2) across controllers', () => {
        // p1 controls Sheoldred, p2 controls Bowmasters; p1 draws off Opt on
        // p1 main (not a draw step): Sheoldred gains p1 2, Bowmasters posts
        // its aim choice for p2 — two controllers, one CARD_DRAWN, APNAP.
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [mtgCard('pd1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('opt1', 'opt')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('sheol', 'sheoldred')],
                player_2: [readyCreature('bow', 'orcish_bowmasters')],
            },
        });
        s.effects = [
            { instanceId: 'sheol_tax', sourceInstanceId: 'sheol', sourceTemplateId: 'sheoldred', kind: 'trigger', key: 'draw_tax', order: 0 },
            { instanceId: 'bow_volley', sourceInstanceId: 'bow', sourceTemplateId: 'orcish_bowmasters', kind: 'trigger', key: 'volley', order: 0 },
        ];
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Opt resolves: scry choice first
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state;
        // Both triggers now sit on the stack (CR 603.3), APNAP-ordered with p2
        // (nonactive) on top: Bowmasters resolves FIRST and halts on its aim
        // choice — Sheoldred's own trigger (below it) hasn't resolved yet, so
        // health is still untouched here (this intermediate check moved from
        // asserting the post-Sheoldred value to this pre-Sheoldred one).
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(20);
        // Bowmasters' aim choice is pending for p2.
        const aim = s.fields.pending_choices.find(c => c.entityId === 'orcish_bowmasters_aim')!;
        expect(aim.counters!.chooser).toBe('player_2');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { target: 'player_1' } }).state;
        // Drain the rest of the stack: the volley deals its damage, then
        // Sheoldred's trigger (now on top) resolves and grants the 2 life.
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(21); // 22 − 1
        // Amass: a 0/0 Orc Army with one +1/+1 counter.
        const army = s.fields.battlefield.player_2!.find(c => c.entityId === 'orc_army_token')!;
        expect(army.counters!.plus1).toBe(1);
    });

    it("Sheoldred's Edict planeswalker mode: the sacrifice emits a planeswalker death, so Blood Artist stays silent", () => {
        // player_1 owns a Blood Artist (a CREATURE-death watcher). The
        // planeswalker mode must bin a planeswalker with permanentType
        // 'planeswalker' — the old hardcoded 'creature' would wrongly drain.
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('edict', 'sheoldreds_edict')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('ba', 'blood_artist')],
                player_2: [{ ...mtgCard('pw', 'jaya_fiery_negotiator'), counters: { loyalty: 3 } } as MtgCardInstance],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'edict', targets: [], options: ['planeswalker'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'pw' } }).state;
        s = drainStack(s); // resolve any death-triggered abilities
        // The planeswalker left the battlefield for the graveyard…
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('pw');
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        // …but Blood Artist did NOT fire on the planeswalker death: no drain
        // choice pends and nobody's life moved (a fired drain = +1/−1 life).
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.counters.health.player_1).toBe(20);
        expect(s.counters.health.player_2).toBe(20);
    });

    it('Galvanic Discharge: gain 3 energy, spend some of it as damage', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('gd', 'galvanic_discharge')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('djinn', 'tempest_djinn'), artifact('i1', 'island', {})] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gd', targets: ['djinn'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spend: 4 } }).error).toContain('3 energy');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spend: 2 } }).state;
        expect(s.counters.energy.player_1).toBe(1);
        const djinn = s.fields.battlefield.player_2!.find(c => c.id === 'djinn')!;
        expect(djinn.counters!.damage).toBe(2);
    });

    it("Birds of Paradise: summoning sickness gates a creature's {T} mana ability", () => {
        let s = makeState({
            hand: { player_1: [mtgCard('birds', 'birds_of_paradise')], player_2: [] },
            floating: { player_1: 'G', player_2: '' },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')],
                    player_2: [mtgCard('qd1', 'island'), mtgCard('qd2', 'island')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'birds' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'birds', abilityKey: 'u' }).error)
            .toContain('summoning sickness');
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1'); // through p1's untap: sickness gone
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'birds', abilityKey: 'u' }).state;
        expect(s.counters.floating_mana.player_1).toContain('U');
    });
});
