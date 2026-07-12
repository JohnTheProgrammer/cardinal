// Per-card oracle test: Mother of Runes — "{T}: Target creature you control
// gains protection from the color of your choice until end of turn." Verifies
// the granted protection is REAL enforcement (blocks an illegal-target cast of
// that color), not a no-op flag, and that it's scoped to the chosen color only.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, declareAttackers, declareBlockers } from '../../tests/harness.js';

describe('Mother of Runes', () => {
    it('protection from the chosen color makes the creature an illegal target for a spell of that color', () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'R' },
            battlefield: {
                player_1: [readyCreature('mom', 'mother_of_runes'), readyCreature('bear', 'grizzly_bears')],
            },
            hand: { player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mom', abilityKey: 'shield', targets: ['bear'] });
        expect(activate.error).toBeUndefined();
        s = activate.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves -> posts hue choice
        const grant = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { color: 'R' } });
        expect(grant.error).toBeUndefined();
        s = grant.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mom')!.counters?.tapped).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority returns to the active player; pass it to p2

        // Red Lightning Bolt can no longer target the protected bear.
        const badCast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['bear'] });
        expect(badCast.error).toBeTruthy();

        // But it CAN still legally target Mother herself (untouched by the grant).
        const okCast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['mom'] });
        expect(okCast.error).toBeUndefined();
    });

    it('the granted color is scoped — protection from red does not stop a black spell', () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'B' },
            battlefield: {
                player_1: [readyCreature('mom', 'mother_of_runes'), readyCreature('bear', 'grizzly_bears')],
            },
            hand: { player_2: [mtgCard('doom', 'fatal_push')] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mom', abilityKey: 'shield', targets: ['bear'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { color: 'R' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority returns to the active player; pass it to p2

        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'doom', targets: ['bear'] });
        expect(cast.error).toBeUndefined(); // black removal still gets through
    });

    // Mother of Runes' oracle text is "Target creature you control" — NO
    // "another" (unlike Giver of Runes, which explicitly excludes itself).
    // She must be a legal target for her own ability.
    it('can target itself — the oracle text has no "another" restriction', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('mom', 'mother_of_runes')], player_2: [] } });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mom', abilityKey: 'shield', targets: ['mom'] });
        expect(res.error).toBeUndefined();
    });

    it('cannot target an opponent\'s creature — "a creature you control"', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('mom', 'mother_of_runes')], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mom', abilityKey: 'shield', targets: ['foe'] });
        expect(res.error).toBeDefined();
    });

    // The {T} ability is subject to the ordinary summoning-sickness rule
    // (CR 302.6) like any other tap ability — Mother herself must have been
    // under her controller's control since their most recent turn began.
    it('cannot activate the {T} ability the turn she enters — summoning sickness', () => {
        const s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('mom', 'mother_of_runes'), counters: { tapped: false, summoningSickness: true, damage: 0 } },
                           readyCreature('bear', 'grizzly_bears')],
                player_2: [],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mom', abilityKey: 'shield', targets: ['bear'] });
        expect(res.error).toBeDefined();
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mom')!.counters?.tapped).toBe(false); // never tapped
    });

    // CR 702.16b: protection prevents DAMAGE from a source of that color,
    // independent of and in addition to the targeting restriction — verified
    // here through COMBAT damage (no targeting involved at all), so it's a
    // genuinely separate code path from the targeting test above.
    it('protection from a color prevents COMBAT damage from a source of that color', () => {
        let s = makeState({
            phaseId: 'combat_attackers', activePlayerId: 'player_2', priority: 'player_1',
            battlefield: {
                player_1: [readyCreature('mom', 'mother_of_runes'), readyCreature('bear', 'grizzly_bears')],
                player_2: [readyCreature('grunt', 'dwarven_grunt')], // red 1/1
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mom', abilityKey: 'shield', targets: ['bear'] }).state;
        s = drainStack(s, (st, pc) => pc.entityId === 'giver_of_runes_hue'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { color: 'R' } }).state : null);

        s = declareAttackers(s, 'player_2', ['grunt']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // → declare blockers
        // Protection does NOT stop the protected creature from blocking (only
        // from BEING blocked) — bear blocking the red grunt is unaffected by
        // the known block-restriction gap tested above.
        s = declareBlockers(s, 'player_1', [{ blockerId: 'bear', attackerId: 'grunt' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // combat damage step

        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear.counters?.damage ?? 0).toBe(0); // red source's damage prevented — bear survives untouched
        // Bear's own (green, unaffected) 2 damage to the 1-toughness grunt is
        // lethal — its death (an SBA-driven move to the graveyard) is proof
        // the damage-exchange actually ran and only the red→bear half was cut.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'grunt')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'grunt')).toBe(true);
    });

    // CR 702.16e: protection from a color means the protected creature "can't be
    // blocked by [creatures of that color]". `declare_blockers`'s validateAnswer
    // (cards/declare_blockers/card.ts) now checks the attacker's protectionColors
    // against the blocker's colors, so a creature with granted protection from
    // red cannot be blocked by a red creature.
    it('protection from a color makes the creature unblockable by creatures of that color', () => {
        let s = makeState({
            phaseId: 'combat_declaration', activePlayerId: 'player_1', priority: 'player_1',
            battlefield: {
                player_1: [readyCreature('mom', 'mother_of_runes'), readyCreature('bear', 'grizzly_bears')],
                player_2: [readyCreature('grunt', 'dwarven_grunt')], // red 1/1
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mom', abilityKey: 'shield', targets: ['bear'] }).state;
        // Mother of Runes' shield ability posts the SHARED giver_of_runes
        // hue choice template (card.ts: choiceTemplateId('giver_of_runes', 'hue')).
        s = drainStack(s, (st, pc) => pc.entityId === 'giver_of_runes_hue'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { color: 'R' } }).state : null);
        s = declareAttackers(s, 'player_1', ['bear']).state;
        const block = declareBlockers(s, 'player_2', [{ blockerId: 'grunt', attackerId: 'bear' }]);
        // Correct CR 702.16e behavior: this block is ILLEGAL (bear has
        // protection from red; grunt is red).
        expect(block.error).toBeTruthy();
    });
});
