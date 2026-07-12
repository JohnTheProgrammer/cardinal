// Per-card oracle test for Voice of Victory. Oracle:
//   Mobilize 2 (Whenever this creature attacks, create two tapped and attacking
//   1/1 red Warrior creature tokens. Sacrifice them at the beginning of the next
//   end step.)
//   Your opponents can't cast spells during your turn.
// Hand-built boards skip registerPrintedAbilities, so the mobilize trigger row
// is seeded manually (mirroring the wave spot-check); the prohibitCast static is
// a def hook read live on every CAST_SPELL, so a bare battlefield presence
// exercises it.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, passUntil, declareAttackers, declareBlockers } from '../../tests/harness.js';

const mobilizeRow = (instanceId: string, voiceId: string) =>
    ({ instanceId, sourceInstanceId: voiceId, sourceTemplateId: 'voice_of_victory', kind: 'trigger', key: 'mobilize', order: 0 });

describe('Voice of Victory — mobilize 2 & the opponent cast-lock', () => {
    it('mobilize creates two tapped, attacking 1/1 Warriors on attack', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('voice', 'voice_of_victory')], player_2: [] },
        });
        s = { ...s, effects: [mobilizeRow('vm', 'voice')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['voice']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        const warriors = s.fields.battlefield.player_1!.filter(c => c.entityId === 'warrior_red_token');
        expect(warriors).toHaveLength(2);
        expect(warriors.every(w => w.counters!.tapped === true && w.counters!.attacking === true)).toBe(true);
    });

    // BATCHED (spec §4.1a): two Voices declared in ONE DECLARE_ATTACKERS batch.
    // Both mobilize firings read the same entity_seq snapshot; the firing-index
    // suffix on the token ids is what stops the four tokens colliding at
    // PLACE_ENTITY. Assert: no throw, exactly FOUR distinct Warriors.
    it('two Voices attacking in one batch mint four distinct Warriors (no id collision)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('voiceA', 'voice_of_victory'), readyCreature('voiceB', 'voice_of_victory')], player_2: [] },
        });
        s = { ...s, effects: [mobilizeRow('vmA', 'voiceA'), mobilizeRow('vmB', 'voiceB')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['voiceA', 'voiceB']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        const warriors = s.fields.battlefield.player_1!.filter(c => c.entityId === 'warrior_red_token');
        expect(warriors).toHaveLength(4);
        expect(new Set(warriors.map(w => w.id)).size).toBe(4); // all ids unique
        expect(warriors.every(w => w.counters!.tapped === true && w.counters!.attacking === true)).toBe(true);
    });

    it('the mobilize tokens are sacrificed at the next end step', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('voice', 'voice_of_victory')], player_2: [] },
        });
        s = { ...s, effects: [mobilizeRow('vm', 'voice')] } as MState;
        s = drainStack(declareAttackers(s, 'player_1', ['voice']).state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'warrior_red_token')).toHaveLength(2);
        // Cross combat with no blocks to the end step; the delayed trigger sacs them.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = declareBlockers(s, 'player_2', []).state;
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'warrior_red_token')).toHaveLength(0);
    });

    // BATCHED (spec §4.1a — the mana_drain shared-anchor bug). The delayed
    // "sacrifice at the next end step" row is anchored on the CONTROLLER (a
    // player) — sourceInstanceId = player_1. Two Voices attacking the same turn
    // create TWO demobilize rows sharing that anchor. At END_STEP_BEGAN both fire
    // in one pass; each handle now acts on THE FIRING'S OWN row (threaded via
    // `collectTriggerFirings`), not a `.find` that grabbed the first for both —
    // so ALL FOUR tokens are sacrificed.
    it('BATCHED: two Voices — all four mobilize tokens are sacrificed at end step', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('voiceA', 'voice_of_victory'), readyCreature('voiceB', 'voice_of_victory')], player_2: [] },
        });
        s = { ...s, effects: [mobilizeRow('vmA', 'voiceA'), mobilizeRow('vmB', 'voiceB')] } as MState;
        s = drainStack(declareAttackers(s, 'player_1', ['voiceA', 'voiceB']).state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'warrior_red_token')).toHaveLength(4);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = declareBlockers(s, 'player_2', []).state;
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'warrior_red_token')).toHaveLength(0);
    });

    it("locks opponents out of casting during the controller's turn, but not on their own turn", () => {
        // player_1 controls Voice. During player_1's turn player_2 may not cast.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [readyCreature('voice', 'voice_of_victory')], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass priority to player_2 in p1's turn
        const blocked = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['voice'] });
        expect(blocked.error).toMatch(/Voice of Victory/);

        // On player_2's OWN turn the lock lifts.
        let t = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [readyCreature('voice', 'voice_of_victory')], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const allowed = act(t, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['voice'] });
        expect(allowed.error).toBeUndefined();
    });

    it('the controller can still cast on their own turn (the lock is opponents-only)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('voice', 'voice_of_victory'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
    });
});
